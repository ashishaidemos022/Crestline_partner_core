// The tools a partner's AI agent can call through /api/mcp.
//
// TENANT ISOLATION: buildMcpServer() is created per request for one API key,
// and every tool closes over that key's tenantId. No tool takes a tenant as
// input, and there is no raw-SQL tool. Each query filters its root table by
// tenant_id; embedded child rows share the tenant through the composite
// foreign keys (migration 20261211000000_multi_tenant.sql).
//
// Read tools are always registered. Write tools (write-tools.ts) are added
// only when the key has the 'write' scope.
import 'server-only'
import { z } from 'zod'
import { supabaseAdmin } from '../supabase-server'
import { getCustomer360 } from '../data/queries'
import type { ApiKeyContext } from './api-keys'
import { check, fail, notFound, ok, safely, ToolCollector, type ToolDef } from './tool-helpers'
import { registerWriteTools } from './write-tools'

const MAX_MATCHES = 10
const CUSTOMER_COLS = 'cid, first_name, last_name, email, phone'

/** Escape LIKE wildcards so user input matches literally. */
const literal = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c)

/** "+1 (512) 555-0101" → "+15125550101". */
const normalizePhone = (s: string) => {
  const digits = s.replace(/\D/g, '')
  return digits ? '+' + digits : ''
}

/** Every tool this key may use: read tools always, write tools with the 'write' scope. */
export function collectTools(key: ApiKeyContext): ToolDef[] {
  const tenantId = key.tenantId
  const server = new ToolCollector()

  server.registerTool(
    'find_customer',
    {
      title: 'Find customer',
      description:
        'Find customers by phone (E.164, e.g. +15125550101), email, last name, or policy number. ' +
        `Give at least one. Returns up to ${MAX_MATCHES} matches with their customer id (cid).`,
      inputSchema: {
        phone: z.string().max(32).optional(),
        email: z.string().max(254).optional(),
        last_name: z.string().max(100).optional(),
        policy_number: z.string().max(50).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ phone, email, last_name, policy_number }) =>
      safely('find_customer', async () => {
        if (!phone && !email && !last_name && !policy_number) {
          return fail('Give a phone, email, last name or policy number.')
        }

        let q = supabaseAdmin.from('customers').select(CUSTOMER_COLS).eq('tenant_id', tenantId)
        if (phone) {
          const p = normalizePhone(phone)
          if (!p) return notFound('Customer')
          q = q.eq('phone', p)
        }
        if (email) q = q.ilike('email', literal(email.trim()))
        if (last_name) q = q.ilike('last_name', literal(last_name.trim()))
        if (policy_number) {
          const policy = check<{ customer_id: string }>(
            await supabaseAdmin
              .from('policies')
              .select('customer_id')
              .eq('tenant_id', tenantId)
              .ilike('policy_number', literal(policy_number.trim()))
              .maybeSingle(),
          )
          if (!policy) return notFound('Customer')
          q = q.eq('cid', policy.customer_id)
        }

        const matches = check<Record<string, unknown>[]>(await q.order('last_name').limit(MAX_MATCHES)) ?? []
        if (matches.length === 0) return notFound('Customer')
        return ok({ matches })
      }),
  )

  server.registerTool(
    'get_customer',
    {
      title: 'Get customer',
      description:
        'Everything about one customer: contact details, mailing address, policies (with active vehicles and drivers), ' +
        'claims, billing account and payments, payment methods (last four digits only) and quotes.',
      inputSchema: { cid: z.guid() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ cid }) =>
      safely('get_customer', async () => {
        const c360 = await getCustomer360(tenantId, cid)
        if (!c360) return notFound('Customer')
        // Verification history is for agents in the workbench, not for the AI.
        const { authEvents: _omit, ...rest } = c360
        return ok(rest)
      }),
  )

  server.registerTool(
    'get_policy',
    {
      title: 'Get policy',
      description:
        'One policy by policy number, with its active vehicles and drivers and the policyholder. ' +
        'Pass cid to only find it if it belongs to that customer.',
      inputSchema: { policy_number: z.string().min(1).max(50), cid: z.guid().optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ policy_number, cid }) =>
      safely('get_policy', async () => {
        let q = supabaseAdmin
          .from('policies')
          .select(`*, vehicles(*), drivers(*), customer:customers(${CUSTOMER_COLS})`)
          .eq('tenant_id', tenantId)
          .ilike('policy_number', literal(policy_number.trim()))
          .eq('vehicles.status', 'active')
          .eq('drivers.status', 'active')
        if (cid) q = q.eq('customer_id', cid)
        const policy = check(await q.maybeSingle())
        return policy ? ok(policy) : notFound('Policy')
      }),
  )

  server.registerTool(
    'get_claim',
    {
      title: 'Get claim',
      description:
        'One claim by claim number: status, loss details, adjuster, policy and vehicle. ' +
        'Pass cid to only find it if it belongs to that customer (always do this for a customer conversation).',
      inputSchema: { claim_number: z.string().min(1).max(50), cid: z.guid().optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ claim_number, cid }) =>
      safely('get_claim', async () => {
        let q = supabaseAdmin
          .from('claims')
          .select(`
            *,
            customer:customers(${CUSTOMER_COLS}),
            policy:policies(id, policy_number, type, status),
            vehicle:vehicles(id, year, make, model, trim, vin)
          `)
          .eq('tenant_id', tenantId)
          .ilike('claim_number', literal(claim_number.replace(/\s+/g, '').trim()))
        if (cid) q = q.eq('customer_id', cid)
        const claim = check(await q.maybeSingle())
        return claim ? ok(claim) : notFound('Claim')
      }),
  )

  // ------------------------------------------------------------------
  // Narrow per-customer reads. They mirror the Talkdesk agents' SELECTs so
  // an agent sees only what its step needs (get_customer returns
  // everything, including billing and payment methods).

  async function customerExists(cid: string) {
    return !!check<{ cid: string }>(
      await supabaseAdmin.from('customers').select('cid').eq('tenant_id', tenantId).eq('cid', cid).maybeSingle(),
    )
  }

  async function activeAutoPolicies(cid: string) {
    return (
      check<{ id: string; policy_number: string }[]>(
        await supabaseAdmin
          .from('policies')
          .select('id, policy_number')
          .eq('tenant_id', tenantId)
          .eq('customer_id', cid)
          .eq('type', 'auto')
          .eq('status', 'active')
          .order('effective_date', { ascending: false }),
      ) ?? []
    )
  }

  server.registerTool(
    'list_policies',
    {
      title: 'List policies',
      description:
        "The customer's policies (all types and statuses): policy_number, type, status, effective_date, " +
        'expiration_date, ordered by type then newest first.',
      inputSchema: { cid: z.guid() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ cid }) =>
      safely('list_policies', async () => {
        if (!(await customerExists(cid))) return notFound('Customer')
        const policies =
          check<Record<string, unknown>[]>(
            await supabaseAdmin
              .from('policies')
              .select('policy_number, type, status, effective_date, expiration_date')
              .eq('tenant_id', tenantId)
              .eq('customer_id', cid)
              .order('type')
              .order('effective_date', { ascending: false }),
          ) ?? []
        return ok({ count: policies.length, policies })
      }),
  )

  server.registerTool(
    'list_vehicles',
    {
      title: 'List vehicles',
      description:
        "The customer's ACTIVE vehicles on their active auto policies (id, year, make, model, trim, vin, " +
        'garaging_address, policy_number), newest first, plus the active auto policy numbers and the ' +
        "customer's mailing_address. auto_policies is empty when there is no active auto policy.",
      inputSchema: { cid: z.guid() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ cid }) =>
      safely('list_vehicles', async () => {
        const c = check<{ mailing_address: unknown }>(
          await supabaseAdmin
            .from('customers')
            .select('mailing_address')
            .eq('tenant_id', tenantId)
            .eq('cid', cid)
            .maybeSingle(),
        )
        if (!c) return notFound('Customer')
        const policies = await activeAutoPolicies(cid)
        const byId = new Map(policies.map((p) => [p.id, p.policy_number]))
        const vehicles = policies.length
          ? (check<{ policy_id: string }[]>(
              await supabaseAdmin
                .from('vehicles')
                .select('id, policy_id, year, make, model, trim, vin, garaging_address')
                .eq('tenant_id', tenantId)
                .eq('status', 'active')
                .in('policy_id', [...byId.keys()])
                .order('year', { ascending: false })
                .order('make')
                .order('model'),
            ) ?? [])
          : []
        return ok({
          auto_policies: policies.map((p) => p.policy_number),
          mailing_address: c.mailing_address,
          count: vehicles.length,
          vehicles: vehicles.map(({ policy_id, ...v }) => ({ ...v, policy_number: byId.get(policy_id) })),
        })
      }),
  )

  server.registerTool(
    'list_drivers',
    {
      title: 'List drivers',
      description:
        "The customer's ACTIVE drivers on their active auto policies (id, first_name, last_name, relationship, " +
        'date_of_birth, license_state, policy_number, removable). removable is false for the policyholder. ' +
        'Pass removable_only: true to list only drivers that remove_driver accepts.',
      inputSchema: { cid: z.guid(), removable_only: z.boolean().optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ cid, removable_only }) =>
      safely('list_drivers', async () => {
        if (!(await customerExists(cid))) return notFound('Customer')
        const policies = await activeAutoPolicies(cid)
        const byId = new Map(policies.map((p) => [p.id, p.policy_number]))
        const rows = policies.length
          ? (check<{ policy_id: string; relationship: string; is_primary_named_insured: boolean }[]>(
              await supabaseAdmin
                .from('drivers')
                .select('id, policy_id, first_name, last_name, relationship, is_primary_named_insured, date_of_birth, license_state')
                .eq('tenant_id', tenantId)
                .eq('status', 'active')
                .in('policy_id', [...byId.keys()])
                .order('last_name')
                .order('first_name'),
            ) ?? [])
          : []
        const drivers = rows
          .map(({ policy_id, is_primary_named_insured, ...d }) => ({
            ...d,
            policy_number: byId.get(policy_id),
            removable: !is_primary_named_insured && d.relationship !== 'self',
          }))
          .filter((d) => !removable_only || d.removable)
        return ok({ auto_policies: policies.map((p) => p.policy_number), count: drivers.length, drivers })
      }),
  )

  server.registerTool(
    'list_claims',
    {
      title: 'List claims',
      description:
        "The customer's claims, newest loss first (claim_number, loss_type, loss_date, loss_description, " +
        'loss_location, status, adjuster_name, adjuster_phone, adjuster_email, police_report_number). Default 10, max 25.',
      inputSchema: { cid: z.guid(), limit: z.number().int().min(1).max(25).optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ cid, limit }) =>
      safely('list_claims', async () => {
        if (!(await customerExists(cid))) return notFound('Customer')
        const claims =
          check<Record<string, unknown>[]>(
            await supabaseAdmin
              .from('claims')
              .select(
                'id, claim_number, loss_type, loss_date, loss_description, loss_location, status, adjuster_name, adjuster_phone, adjuster_email, police_report_number',
              )
              .eq('tenant_id', tenantId)
              .eq('customer_id', cid)
              .order('loss_date', { ascending: false })
              .limit(limit ?? 10),
          ) ?? []
        return ok({ count: claims.length, claims })
      }),
  )

  if (key.scopes.includes('write')) registerWriteTools(server, key)

  return server.defs
}
