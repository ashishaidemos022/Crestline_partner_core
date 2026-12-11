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
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { supabaseAdmin } from '../supabase-server'
import { getCustomer360 } from '../data/queries'
import type { ApiKeyContext } from './api-keys'
import { check, fail, notFound, ok, safely } from './tool-helpers'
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

export function buildMcpServer(key: ApiKeyContext): McpServer {
  const tenantId = key.tenantId
  const canWrite = key.scopes.includes('write')
  const server = new McpServer(
    { name: 'crestline-insurance', version: '1.0.0' },
    {
      instructions:
        `Crestline Insurance customer data for ${key.tenantName}. ` +
        'Start with find_customer to get a customer id (cid), then get_customer for policies, claims and billing. ' +
        (canWrite
          ? 'Write tools change real records: confirm every change with the customer first, and pass the cid from find_customer.'
          : 'This key is read-only.'),
    },
  )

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
      description: 'One policy by policy number, with its active vehicles and drivers and the policyholder.',
      inputSchema: { policy_number: z.string().min(1).max(50) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ policy_number }) =>
      safely('get_policy', async () => {
        const policy = check(
          await supabaseAdmin
            .from('policies')
            .select(`*, vehicles(*), drivers(*), customer:customers(${CUSTOMER_COLS})`)
            .eq('tenant_id', tenantId)
            .ilike('policy_number', literal(policy_number.trim()))
            .eq('vehicles.status', 'active')
            .eq('drivers.status', 'active')
            .maybeSingle(),
        )
        return policy ? ok(policy) : notFound('Policy')
      }),
  )

  server.registerTool(
    'get_claim',
    {
      title: 'Get claim',
      description: 'One claim by claim number: status, loss details, adjuster, policy and vehicle.',
      inputSchema: { claim_number: z.string().min(1).max(50) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ claim_number }) =>
      safely('get_claim', async () => {
        const claim = check(
          await supabaseAdmin
            .from('claims')
            .select(`
              *,
              customer:customers(${CUSTOMER_COLS}),
              policy:policies(id, policy_number, type, status),
              vehicle:vehicles(id, year, make, model, trim, vin)
            `)
            .eq('tenant_id', tenantId)
            .ilike('claim_number', literal(claim_number.trim()))
            .maybeSingle(),
        )
        return claim ? ok(claim) : notFound('Claim')
      }),
  )

  if (canWrite) registerWriteTools(server, key)

  return server
}
