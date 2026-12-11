// Write tools for /api/mcp. Registered only for keys with the 'write' scope
// (npm run mcp:key-create ... --write, or npm run mcp:key-scopes).
//
// TENANT + OWNERSHIP: every tool takes the customer id (cid) and checks that
// the customer is in the key's tenant before touching anything. Vehicle tools
// also require the vehicle to sit on one of THAT customer's active auto
// policies. Every statement filters by tenant_id as well, so a write can
// never reach another tenant even if a check above were wrong.
//
// Same behaviour as the Talkdesk Auth / Policy / Vehicle / Drivers / Claims
// agents: vehicles and drivers are soft-deleted (status 'inactive'), only
// active auto policies change, a new vehicle is garaged at the mailing
// address unless one is given, the policyholder can't be removed as a
// driver, and new claims get a CLM-###### number and the default adjuster.
import 'server-only'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { supabaseAdmin } from '../supabase-server'
import type { ApiKeyContext } from './api-keys'
import { check, fail, ok, safely, type ToolCollector } from './tool-helpers'

const address = {
  street: z.string().trim().min(1).max(200).describe('Street and number, incl. apartment/unit'),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().max(50).optional().describe('State / region code, e.g. TX (omit where not used)'),
  zip: z.string().trim().min(1).max(20).describe('ZIP / postal code'),
  country: z.string().trim().length(2).toUpperCase().optional().describe('ISO country code, e.g. US, PT'),
}
const addressSchema = z.object(address)
type Address = z.infer<typeof addressSchema>

const thisYear = new Date().getFullYear()
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/
const vin = z
  .string()
  .trim()
  .toUpperCase()
  .regex(VIN_RE, 'VIN must be 17 letters/digits, without I, O or Q')
const usage = z.enum(['commute', 'pleasure', 'business'])
const ownership = z.enum(['owned', 'leased', 'financed'])
const isoDate = z.iso.date().describe('YYYY-MM-DD')
const AUTH_EVENT_TYPES = [
  'otp_sent', 'otp_verified', 'otp_failed', 'otp_expired', 'auth_success', 'auth_failed',
  'step_up_sent', 'step_up_verified', 'step_up_failed', 'lockout',
] as const
const LOSS_TYPES = [
  'collision', 'comprehensive', 'glass', 'theft', 'vandalism', 'weather', 'water_damage', 'other',
] as const
/** Hardcoded adjuster, as in the Talkdesk Claims agent. */
const ADJUSTER = {
  adjuster_name: 'Sarah Mitchell',
  adjuster_phone: '+18005551234',
  adjuster_email: 'sarah.mitchell@crestline-ins.com',
}

/** Drop undefined fields so a partial address/update only sets what was given. */
const defined = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

const now = () => new Date().toISOString()

function audit(key: ApiKeyContext, tool: string, details: Record<string, unknown>) {
  console.info(JSON.stringify({ mcp_write: tool, key_id: key.keyId, tenant: key.tenantSlug, ...details }))
}

export function registerWriteTools(server: ToolCollector, key: ApiKeyContext) {
  const tenantId = key.tenantId

  async function customer(cid: string) {
    return check<{ cid: string; mailing_address: Address | null }>(
      await supabaseAdmin
        .from('customers')
        .select('cid, mailing_address')
        .eq('tenant_id', tenantId)
        .eq('cid', cid)
        .maybeSingle(),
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
          .eq('status', 'active'),
      ) ?? []
    )
  }

  /** The vehicle, if it is active and on one of the customer's active auto policies. */
  async function ownedVehicle(cid: string, vehicleId: string) {
    const policies = await activeAutoPolicies(cid)
    if (policies.length === 0) return { policies, vehicle: null }
    const vehicle = check<{ id: string; policy_id: string; year: number; make: string; model: string }>(
      await supabaseAdmin
        .from('vehicles')
        .select('id, policy_id, year, make, model')
        .eq('tenant_id', tenantId)
        .eq('id', vehicleId)
        .eq('status', 'active')
        .in(
          'policy_id',
          policies.map((p) => p.id),
        )
        .maybeSingle(),
    )
    return { policies, vehicle }
  }

  server.registerTool(
    'update_mailing_address',
    {
      title: 'Update mailing address',
      description:
        "Replace a customer's mailing address. Confirm the full new address with the customer before calling. " +
        'Does not change vehicle garaging addresses (use update_vehicle for those).',
      inputSchema: { cid: z.guid(), ...address },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ cid, ...addr }) =>
      safely('update_mailing_address', async () => {
        const c = await customer(cid)
        if (!c) return fail('Customer not found.')
        const mailing_address = defined(addr)
        const updated = check<{ cid: string; mailing_address: Address }>(
          await supabaseAdmin
            .from('customers')
            .update({ mailing_address, updated_at: now() })
            .eq('tenant_id', tenantId)
            .eq('cid', cid)
            .select('cid, mailing_address')
            .maybeSingle(),
        )
        if (!updated) return fail('Customer not found.')
        audit(key, 'update_mailing_address', { cid })
        return ok({ updated: true, previous_address: c.mailing_address, mailing_address: updated.mailing_address })
      }),
  )

  server.registerTool(
    'add_vehicle',
    {
      title: 'Add vehicle',
      description:
        "Add a vehicle to the customer's active auto policy. If the customer has more than one active auto policy, " +
        "pass policy_number. Garaging address defaults to the customer's mailing address. " +
        'Read the details back to the customer and get a yes before calling.',
      inputSchema: {
        cid: z.guid(),
        year: z.number().int().min(1900).max(thisYear + 1),
        make: z.string().trim().min(1).max(50),
        model: z.string().trim().min(1).max(50),
        trim: z.string().trim().max(50).optional(),
        vin: vin.optional(),
        usage: usage.optional(),
        annual_mileage: z.number().int().min(0).max(200_000).optional(),
        ownership: ownership.optional(),
        lienholder_name: z.string().trim().max(100).optional(),
        garaging_address: addressSchema.optional(),
        policy_number: z.string().trim().max(50).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ cid, policy_number, garaging_address, ...v }) =>
      safely('add_vehicle', async () => {
        const c = await customer(cid)
        if (!c) return fail('Customer not found.')
        const policies = await activeAutoPolicies(cid)
        if (policies.length === 0) return fail('The customer has no active auto policy.')

        let policy = policies[0]
        if (policy_number) {
          const match = policies.find((p) => p.policy_number.toLowerCase() === policy_number.toLowerCase())
          if (!match) return fail(`No active auto policy ${policy_number} for this customer.`)
          policy = match
        } else if (policies.length > 1) {
          return fail(
            `The customer has ${policies.length} active auto policies (${policies.map((p) => p.policy_number).join(', ')}); pass policy_number.`,
          )
        }
        if (v.lienholder_name && v.ownership === 'owned') return fail('An owned vehicle has no lienholder.')

        const garage = garaging_address ? defined(garaging_address) : (c.mailing_address ?? {})
        const vehicle = check<Record<string, unknown>>(
          await supabaseAdmin
            .from('vehicles')
            .insert({ tenant_id: tenantId, policy_id: policy.id, ...defined(v), garaging_address: garage })
            .select('*')
            .single(),
        )
        audit(key, 'add_vehicle', { cid, policy: policy.policy_number, vehicle_id: vehicle?.id })
        return ok({ added: true, policy_number: policy.policy_number, vehicle })
      }),
  )

  server.registerTool(
    'update_vehicle',
    {
      title: 'Update vehicle',
      description:
        'Change details of one active vehicle on the customer\'s active auto policy: VIN, trim, usage, annual mileage, ' +
        'ownership / lienholder, or garaging address. Only the fields given change. Get the vehicle_id from get_customer. ' +
        'Year, make and model cannot change: remove the vehicle and add the new one instead.',
      inputSchema: {
        cid: z.guid(),
        vehicle_id: z.guid(),
        vin: vin.optional(),
        trim: z.string().trim().max(50).optional(),
        usage: usage.optional(),
        annual_mileage: z.number().int().min(0).max(200_000).optional(),
        ownership: ownership.optional(),
        lienholder_name: z.string().trim().max(100).nullable().optional().describe('null removes the lienholder'),
        garaging_address: addressSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ cid, vehicle_id, garaging_address, ...fields }) =>
      safely('update_vehicle', async () => {
        const changes: Record<string, unknown> = defined(fields)
        if (garaging_address) changes.garaging_address = defined(garaging_address)
        if (changes.ownership === 'owned') changes.lienholder_name = null
        if (Object.keys(changes).length === 0) return fail('Nothing to change.')

        const c = await customer(cid)
        if (!c) return fail('Customer not found.')
        const { policies, vehicle } = await ownedVehicle(cid, vehicle_id)
        if (policies.length === 0) return fail('The customer has no active auto policy.')
        if (!vehicle) return fail("Vehicle not found among the customer's active vehicles.")

        const updated = check<Record<string, unknown>>(
          await supabaseAdmin
            .from('vehicles')
            .update({ ...changes, updated_at: now() })
            .eq('tenant_id', tenantId)
            .eq('id', vehicle.id)
            .eq('policy_id', vehicle.policy_id)
            .eq('status', 'active')
            .select('*')
            .maybeSingle(),
        )
        if (!updated) return fail("Vehicle not found among the customer's active vehicles.")
        audit(key, 'update_vehicle', { cid, vehicle_id, fields: Object.keys(changes) })
        return ok({ updated: true, vehicle: updated })
      }),
  )

  server.registerTool(
    'remove_vehicle',
    {
      title: 'Remove vehicle',
      description:
        "Remove one vehicle from the customer's active auto policy (it is marked inactive, not deleted). " +
        'The last vehicle on a policy cannot be removed; that needs a human agent. ' +
        'Read the vehicle back to the customer and get a yes before calling.',
      inputSchema: { cid: z.guid(), vehicle_id: z.guid() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ cid, vehicle_id }) =>
      safely('remove_vehicle', async () => {
        const c = await customer(cid)
        if (!c) return fail('Customer not found.')
        const { policies, vehicle } = await ownedVehicle(cid, vehicle_id)
        if (policies.length === 0) return fail('The customer has no active auto policy.')
        if (!vehicle) return fail("Vehicle not found among the customer's active vehicles.")

        const { count, error } = await supabaseAdmin
          .from('vehicles')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('policy_id', vehicle.policy_id)
          .eq('status', 'active')
        if (error) throw new Error(error.message)
        if ((count ?? 0) <= 1) return fail('This is the only vehicle on the policy; a human agent must handle that.')

        const removed = check<{ id: string }>(
          await supabaseAdmin
            .from('vehicles')
            .update({ status: 'inactive', updated_at: now() })
            .eq('tenant_id', tenantId)
            .eq('id', vehicle.id)
            .eq('policy_id', vehicle.policy_id)
            .eq('status', 'active')
            .select('id')
            .maybeSingle(),
        )
        if (!removed) return fail("Vehicle not found among the customer's active vehicles.")

        // Drivers that had this as their primary vehicle no longer have one.
        const unassigned = check<{ id: string }[]>(
          await supabaseAdmin
            .from('drivers')
            .update({ primary_vehicle_id: null, updated_at: now() })
            .eq('tenant_id', tenantId)
            .eq('policy_id', vehicle.policy_id)
            .eq('primary_vehicle_id', vehicle.id)
            .select('id'),
        )
        audit(key, 'remove_vehicle', { cid, vehicle_id })
        return ok({
          removed: true,
          vehicle: { id: vehicle.id, year: vehicle.year, make: vehicle.make, model: vehicle.model },
          drivers_unassigned: unassigned?.length ?? 0,
        })
      }),
  )
  /** The one active auto policy to use, or an error message. */
  function pickPolicy(policies: { id: string; policy_number: string }[], policyNumber?: string) {
    if (policies.length === 0) return { error: 'The customer has no active auto policy.' }
    if (policyNumber) {
      const match = policies.find((p) => p.policy_number.toLowerCase() === policyNumber.toLowerCase())
      return match ? { policy: match } : { error: `No active auto policy ${policyNumber} for this customer.` }
    }
    if (policies.length > 1)
      return {
        error: `The customer has ${policies.length} active auto policies (${policies.map((p) => p.policy_number).join(', ')}); pass policy_number.`,
      }
    return { policy: policies[0] }
  }

  // ---------------------------------------------------------------- auth

  server.registerTool(
    'log_auth_event',
    {
      title: 'Log authentication event',
      description:
        'Record an identity-verification event (shown in the workbench Activity log). ' +
        'Use auth_failed with no cid when no account matches the caller; auth_success after a correct code; ' +
        'lockout after too many wrong codes.',
      inputSchema: {
        event_type: z.enum(AUTH_EVENT_TYPES),
        result: z.enum(['success', 'failure']),
        cid: z.guid().optional().describe('Omit only when no customer matched'),
        delivery_method: z.enum(['sms', 'email']).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ event_type, result, cid, delivery_method }) =>
      safely('log_auth_event', async () => {
        if (cid && !(await customer(cid))) return fail('Customer not found.')
        const row = check<{ id: string; created_at: string }>(
          await supabaseAdmin
            .from('auth_events')
            .insert({ tenant_id: tenantId, customer_id: cid ?? null, event_type, result, delivery_method: delivery_method ?? null })
            .select('id, created_at')
            .single(),
        )
        audit(key, 'log_auth_event', { cid: cid ?? null, event_type, result })
        return ok({ logged: true, id: row?.id, event_type, result })
      }),
  )

  // ---------------------------------------------------------------- drivers

  server.registerTool(
    'add_driver',
    {
      title: 'Add driver',
      description:
        "Add a driver to the customer's active auto policy (pass policy_number if they have more than one). " +
        'Relationship: spouse, child, parent or other (parent is stored as other). Date of birth YYYY-MM-DD; ' +
        'the driver must be at least 14 (by birth year). Read the details back to the customer and get a yes before calling.',
      inputSchema: {
        cid: z.guid(),
        first_name: z.string().trim().min(1).max(50),
        last_name: z.string().trim().min(1).max(50),
        date_of_birth: isoDate,
        relationship: z.enum(['spouse', 'child', 'parent', 'other']),
        license_number: z.string().trim().max(30).optional(),
        license_state: z.string().trim().max(20).optional(),
        primary_vehicle_id: z.guid().optional().describe('An active vehicle on the same policy'),
        policy_number: z.string().trim().max(50).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ cid, policy_number, relationship, primary_vehicle_id, date_of_birth, ...d }) =>
      safely('add_driver', async () => {
        const year = Number(date_of_birth.slice(0, 4))
        if (year < 1900 || year > thisYear - 14) return fail(`Date of birth must be between 1900 and ${thisYear - 14}.`)
        if (!(await customer(cid))) return fail('Customer not found.')
        const picked = pickPolicy(await activeAutoPolicies(cid), policy_number)
        if (!picked.policy) return fail(picked.error!)
        const policy = picked.policy

        if (primary_vehicle_id) {
          const { vehicle } = await ownedVehicle(cid, primary_vehicle_id)
          if (!vehicle || vehicle.policy_id !== policy.id)
            return fail(`Vehicle ${primary_vehicle_id} is not an active vehicle on policy ${policy.policy_number}.`)
        }

        const driver = check<Record<string, unknown>>(
          await supabaseAdmin
            .from('drivers')
            .insert({
              tenant_id: tenantId,
              policy_id: policy.id,
              ...defined(d),
              date_of_birth,
              relationship: relationship === 'parent' ? 'other' : relationship,
              is_primary_named_insured: false,
              primary_vehicle_id: primary_vehicle_id ?? null,
            })
            .select('*')
            .single(),
        )
        audit(key, 'add_driver', { cid, policy: policy.policy_number, driver_id: driver?.id })
        return ok({ added: true, policy_number: policy.policy_number, driver })
      }),
  )

  server.registerTool(
    'remove_driver',
    {
      title: 'Remove driver',
      description:
        "Remove a driver from the customer's active auto policy (marked inactive, not deleted). The policyholder " +
        "('self' / primary named insured) cannot be removed. Get driver_id from get_customer. " +
        'Read the driver back to the customer and get a yes before calling.',
      inputSchema: { cid: z.guid(), driver_id: z.guid() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ cid, driver_id }) =>
      safely('remove_driver', async () => {
        if (!(await customer(cid))) return fail('Customer not found.')
        const policies = await activeAutoPolicies(cid)
        if (policies.length === 0) return fail('The customer has no active auto policy.')

        const driver = check<{ id: string; first_name: string; last_name: string; relationship: string; is_primary_named_insured: boolean }>(
          await supabaseAdmin
            .from('drivers')
            .select('id, first_name, last_name, relationship, is_primary_named_insured')
            .eq('tenant_id', tenantId)
            .eq('id', driver_id)
            .eq('status', 'active')
            .in(
              'policy_id',
              policies.map((p) => p.id),
            )
            .maybeSingle(),
        )
        if (!driver) return fail("Driver not found among the customer's active drivers.")
        if (driver.relationship === 'self' || driver.is_primary_named_insured)
          return fail('The policyholder cannot be removed as a driver; a human agent must handle that.')

        const removed = check<{ id: string }>(
          await supabaseAdmin
            .from('drivers')
            .update({ status: 'inactive', updated_at: now() })
            .eq('tenant_id', tenantId)
            .eq('id', driver.id)
            .eq('status', 'active')
            .eq('is_primary_named_insured', false)
            .neq('relationship', 'self')
            .select('id')
            .maybeSingle(),
        )
        if (!removed) return fail("Driver not found among the customer's active drivers.")
        audit(key, 'remove_driver', { cid, driver_id })
        return ok({ removed: true, driver: { id: driver.id, first_name: driver.first_name, last_name: driver.last_name } })
      }),
  )

  // ---------------------------------------------------------------- claims

  server.registerTool(
    'file_claim',
    {
      title: 'File claim (auto FNOL)',
      description:
        "File a new auto claim (first notice of loss) for a vehicle on the customer's active auto policy. " +
        'vehicle_id may be omitted only when the customer has exactly one active vehicle. ' +
        `loss_date YYYY-MM-DD, not in the future and within 5 years. Assigned adjuster: ${ADJUSTER.adjuster_name}. ` +
        'Home / umbrella claims are not supported (hand those to a human agent). ' +
        'Read the details back to the customer and get a yes before calling. Returns the claim number.',
      inputSchema: {
        cid: z.guid(),
        vehicle_id: z.guid().optional(),
        loss_type: z.enum(LOSS_TYPES),
        loss_date: isoDate,
        loss_description: z.string().trim().min(1).max(2000),
        loss_location: z.string().trim().min(1).max(200),
        police_report_number: z.string().trim().max(50).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ cid, vehicle_id, loss_date, police_report_number, ...loss }) =>
      safely('file_claim', async () => {
        const today = new Date().toISOString().slice(0, 10)
        const fiveYearsAgo = new Date()
        fiveYearsAgo.setUTCFullYear(fiveYearsAgo.getUTCFullYear() - 5)
        if (loss_date > today) return fail('loss_date cannot be in the future.')
        if (loss_date <= fiveYearsAgo.toISOString().slice(0, 10)) return fail('loss_date must be within the last 5 years.')

        if (!(await customer(cid))) return fail('Customer not found.')
        const policies = await activeAutoPolicies(cid)
        if (policies.length === 0) return fail('The customer has no active auto policy.')

        let vehicle: { id: string; policy_id: string; year: number; make: string; model: string } | null = null
        if (vehicle_id) {
          vehicle = (await ownedVehicle(cid, vehicle_id)).vehicle
          if (!vehicle) return fail("Vehicle not found among the customer's active vehicles.")
        } else {
          const vehicles =
            check<{ id: string; policy_id: string; year: number; make: string; model: string }[]>(
              await supabaseAdmin
                .from('vehicles')
                .select('id, policy_id, year, make, model')
                .eq('tenant_id', tenantId)
                .eq('status', 'active')
                .in(
                  'policy_id',
                  policies.map((p) => p.id),
                ),
            ) ?? []
          if (vehicles.length === 0) return fail('The customer has no active vehicles; a claim cannot be filed here.')
          if (vehicles.length > 1)
            return fail(
              `The customer has ${vehicles.length} active vehicles; pass vehicle_id (${vehicles
                .map((v) => `${v.id} = ${v.year} ${v.make} ${v.model}`)
                .join('; ')}).`,
            )
          vehicle = vehicles[0]
        }

        // CLM-###### like the Talkdesk Claims agent; retry if the random number is taken.
        for (let attempt = 0; attempt < 5; attempt++) {
          const claim_number = 'CLM-' + String(randomInt(0, 1_000_000)).padStart(6, '0')
          const res = await supabaseAdmin
            .from('claims')
            .insert({
              tenant_id: tenantId,
              customer_id: cid,
              policy_id: vehicle.policy_id,
              vehicle_id: vehicle.id,
              claim_number,
              ...loss,
              loss_date,
              police_report_number: police_report_number || null,
              status: 'reported',
              ...ADJUSTER,
            })
            .select('id, claim_number, status, loss_type, loss_date, adjuster_name, adjuster_phone, adjuster_email')
            .single()
          if (res.error?.code === '23505' && res.error.message.includes('claim_number')) continue
          const claim = check<Record<string, unknown>>(res)
          audit(key, 'file_claim', { cid, claim_number, vehicle_id: vehicle.id })
          return ok({
            filed: true,
            claim,
            vehicle: { id: vehicle.id, year: vehicle.year, make: vehicle.make, model: vehicle.model },
          })
        }
        throw new Error('Could not allocate a unique claim number')
      }),
  )
}
