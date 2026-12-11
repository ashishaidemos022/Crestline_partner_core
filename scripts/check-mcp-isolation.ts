// Cross-tenant isolation test for the MCP endpoint (/api/mcp). Run against a
// dev server (npm run dev) or a deployment, on a database with the
// tenant_api_keys migration and at least two tenants with customers:
//   npm run check:mcp-isolation [base-url=http://localhost:3000] [--single]
//
// --single runs everything through /api/mcp/single, the one-tool endpoint
// (crestline_action with action + params); the action list stands in for the
// tool list.
//
// It creates temporary API keys (deleted at the end) and checks:
//   * no key, a malformed, unknown or revoked key all get 401;
//   * a read key lists only the read tools and cannot call a write tool;
//     a write key lists read + write tools (never a SQL tool);
//   * with tenant A's key, A's own customer / policy / claim are found;
//   * with tenant A's key, tenant B's customers, policies, claims and
//     vehicles are not found by any read tool, and every write tool fails on
//     them (also when mixing A's own cid with B's vehicle id);
//   * B's sampled customers and vehicles are byte-for-byte unchanged after all
//     probes;
//   * the write tools work on a FICTIONAL customer (email @example.com): it
//     logs an auth event, changes the address, adds a vehicle, files a claim
//     on it, updates and removes the vehicle, adds and removes a driver, and
//     checks the refusals (future loss date, removing the policyholder); then
//     puts everything back (address + updated_at restored; the test auth
//     event, claim, vehicle and driver rows deleted).
// Skips the positive write test if no tenant has a fictional customer with an
// active auto policy.
import { loadEnvConfig } from '@next/env'
import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes } from 'node:crypto'

loadEnvConfig(process.cwd())

const argv = process.argv.slice(2)
const SINGLE = argv.includes('--single')
const BASE = (argv.find((a) => !a.startsWith('--')) ?? 'http://localhost:3000').replace(/\/$/, '')
const ENDPOINT = `${BASE}/api/mcp${SINGLE ? '/single' : ''}`
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const READ_TOOLS = [
  'find_customer', 'get_claim', 'get_customer', 'get_policy',
  'list_claims', 'list_drivers', 'list_policies', 'list_vehicles',
]
const WRITE_TOOLS = [
  'add_driver', 'add_vehicle', 'file_claim', 'log_auth_event',
  'remove_driver', 'remove_vehicle', 'update_mailing_address', 'update_vehicle',
]
const SAMPLE = 5
const TEST_CLAIM = {
  loss_type: 'glass',
  loss_date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
  loss_description: 'MCP isolation test',
  loss_location: 'Testville',
}
const TEST_ADDRESS = { street: '1 MCP Isolation Test St', city: 'Testville', state: 'TX', zip: '00000', country: 'US' }

type Tenant = { id: string; slug: string }
type Sample = {
  customers: { cid: string; phone: string; email: string | null }[]
  policies: string[]
  claims: string[]
  vehicles: { id: string; cid: string }[]
  drivers: { id: string; cid: string }[] // removable (non-policyholder) drivers
}

let failures = 0
const fail = (msg: string) => {
  failures++
  console.error(`  ✗  ${msg}`)
}
const tempKeyIds: string[] = []

async function mintTempKey(t: Tenant, scopes = ['read', 'write']) {
  const key = 'crk_' + randomBytes(32).toString('base64url')
  const { data, error } = await db
    .from('tenant_api_keys')
    .insert({
      tenant_id: t.id,
      label: 'check:mcp-isolation (temporary)',
      key_prefix: key.slice(0, 12),
      key_hash: createHash('sha256').update(key).digest('hex'),
      created_by: 'check-mcp-isolation',
      scopes,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(`temp key: ${error?.message}`)
  tempKeyIds.push(data.id)
  return { id: data.id as string, key }
}

let rpcId = 0
async function rpc(key: string | null, method: string, params: unknown = {}) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }
  if (key !== null) headers.authorization = `Bearer ${key}`
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  })
  let body: any = null
  try {
    body = await res.json()
  } catch {}
  return { status: res.status, body }
}

/** Call a tool. isError is true for a tool error AND for a protocol error (e.g. unknown tool). */
async function tool(key: string, name: string, args: Record<string, unknown>) {
  const r = await rpc(
    key,
    'tools/call',
    SINGLE
      ? { name: 'crestline_action', arguments: { action: name, params: JSON.stringify(args) } }
      : { name, arguments: args },
  )
  if (r.status !== 200) throw new Error(`${name}: HTTP ${r.status} ${JSON.stringify(r.body)}`)
  if (r.body?.error) return { isError: true, text: String(r.body.error.message ?? ''), json: null }
  const result = r.body?.result
  const text: string = result?.content?.[0]?.text ?? ''
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { isError: !!result?.isError, text, json }
}

/** Tool names; in --single mode, the dispatcher's action names (and it must be the only tool). */
async function toolNames(key: string) {
  const list = await rpc(key, 'tools/list')
  const tools = (list.body?.result?.tools ?? []) as { name: string; inputSchema?: any }[]
  if (!SINGLE) return tools.map((x) => x.name).sort()
  if (tools.length !== 1 || tools[0].name !== 'crestline_action') fail(`single: tools/list = ${tools.map((t) => t.name).join(', ')}`)
  return ((tools[0]?.inputSchema?.properties?.action?.enum ?? []) as string[]).slice().sort()
}

async function sample(t: Tenant): Promise<Sample> {
  const [c, p, cl, v, d] = await Promise.all([
    db.from('customers').select('cid, phone, email').eq('tenant_id', t.id).limit(SAMPLE),
    db.from('policies').select('policy_number').eq('tenant_id', t.id).limit(SAMPLE),
    db.from('claims').select('claim_number').eq('tenant_id', t.id).limit(SAMPLE),
    db
      .from('vehicles')
      .select('id, policy:policies!inner(customer_id, type, status)')
      .eq('tenant_id', t.id)
      .eq('status', 'active')
      .eq('policy.type', 'auto')
      .eq('policy.status', 'active')
      .limit(SAMPLE),
    db
      .from('drivers')
      .select('id, policy:policies!inner(customer_id, type, status)')
      .eq('tenant_id', t.id)
      .eq('status', 'active')
      .neq('relationship', 'self')
      .eq('is_primary_named_insured', false)
      .eq('policy.type', 'auto')
      .eq('policy.status', 'active')
      .limit(SAMPLE),
  ])
  for (const r of [c, p, cl, v, d]) if (r.error) throw new Error(r.error.message)
  const owner = (r: { policy: unknown }) => (r.policy as { customer_id: string }).customer_id
  return {
    customers: c.data ?? [],
    policies: (p.data ?? []).map((r) => r.policy_number),
    claims: (cl.data ?? []).map((r) => r.claim_number),
    vehicles: (v.data ?? []).map((r) => ({ id: r.id as string, cid: owner(r) })),
    drivers: (d.data ?? []).map((r) => ({ id: r.id as string, cid: owner(r) })),
  }
}

/** Full rows of a sample's customers, vehicles and drivers, plus the tenant's
 *  claim / auth-event / driver / vehicle counts, to prove probes changed nothing. */
async function snapshot(tenantId: string, s: Sample) {
  const cids = [...new Set([...s.customers, ...s.vehicles, ...s.drivers].map((x) => x.cid))]
  const count = async (table: string) => {
    const { count: n, error } = await db.from(table).select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId)
    if (error) throw new Error(`${table}: ${error.message}`)
    return n
  }
  const [c, v, d, ...counts] = await Promise.all([
    db.from('customers').select('*').in('cid', cids).order('cid'),
    db
      .from('vehicles')
      .select('*')
      .in(
        'id',
        s.vehicles.map((x) => x.id),
      )
      .order('id'),
    db
      .from('drivers')
      .select('*')
      .in(
        'id',
        s.drivers.map((x) => x.id),
      )
      .order('id'),
    count('claims'),
    count('auth_events'),
    count('drivers'),
    count('vehicles'),
  ])
  if (c.error || v.error || d.error) throw new Error((c.error ?? v.error ?? d.error)!.message)
  return JSON.stringify([c.data, v.data, d.data, counts])
}

/** Phones / emails that also exist in tenant A can legitimately match A's own customer. */
async function existsInTenant(tenantId: string, col: 'phone' | 'email', value: string) {
  const { count } = await db
    .from('customers')
    .select('cid', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .ilike(col, value.replace(/[\\%_]/g, (ch) => '\\' + ch))
  return (count ?? 0) > 0
}

async function checkOwn(t: Tenant, key: string, s: Sample) {
  if (s.customers[0]) {
    const r = await tool(key, 'get_customer', { cid: s.customers[0].cid })
    if (r.isError) fail(`${t.slug}: own customer ${s.customers[0].cid} not found`)
    const f = await tool(key, 'find_customer', { phone: s.customers[0].phone })
    if (f.isError || !f.text.includes(s.customers[0].cid)) fail(`${t.slug}: own phone lookup failed`)
  }
  if (s.policies[0] && (await tool(key, 'get_policy', { policy_number: s.policies[0] })).isError)
    fail(`${t.slug}: own policy ${s.policies[0]} not found`)
  if (s.claims[0] && (await tool(key, 'get_claim', { claim_number: s.claims[0] })).isError)
    fail(`${t.slug}: own claim ${s.claims[0]} not found`)
  if (s.customers[0]) {
    for (const name of ['list_policies', 'list_vehicles', 'list_drivers', 'list_claims'])
      if ((await tool(key, name, { cid: s.customers[0].cid })).isError) fail(`${t.slug}: ${name} on own customer failed`)
  }
  // Same tenant, other customer: get_claim / get_policy with cid must not return someone else's record.
  if (s.claims[0]) {
    const { data: cl } = await db.from('claims').select('customer_id').eq('claim_number', s.claims[0]).single()
    const other = s.customers.find((c) => c.cid !== cl?.customer_id)
    if (cl && other) {
      if ((await tool(key, 'get_claim', { claim_number: s.claims[0], cid: cl.customer_id })).isError)
        fail(`${t.slug}: get_claim with the owner's cid failed`)
      if (!(await tool(key, 'get_claim', { claim_number: s.claims[0], cid: other.cid })).isError)
        fail(`${t.slug}: get_claim returned claim ${s.claims[0]} for a different customer`)
    }
  }
  if (s.policies[0]) {
    const { data: po } = await db.from('policies').select('customer_id').eq('policy_number', s.policies[0]).single()
    const other = s.customers.find((c) => c.cid !== po?.customer_id)
    if (po && other && !(await tool(key, 'get_policy', { policy_number: s.policies[0], cid: other.cid })).isError)
      fail(`${t.slug}: get_policy returned policy ${s.policies[0]} for a different customer`)
  }
}

async function checkPair(a: Tenant, aKey: string, sa: Sample, b: Tenant, sb: Sample) {
  let probes = 0
  const leak = (what: string, text: string) => fail(`${a.slug} key reaches ${b.slug} ${what}: ${text.slice(0, 120)}`)
  const expectError = async (what: string, name: string, args: Record<string, unknown>) => {
    probes++
    const r = await tool(aKey, name, args)
    if (!r.isError) leak(what, r.text)
  }

  for (const c of sb.customers) {
    await expectError(`customer ${c.cid}`, 'get_customer', { cid: c.cid })
    for (const name of ['list_policies', 'list_vehicles', 'list_drivers', 'list_claims'])
      await expectError(`${name} for ${c.cid}`, name, { cid: c.cid })
    if (!(await existsInTenant(a.id, 'phone', c.phone)))
      await expectError(`phone ${c.phone}`, 'find_customer', { phone: c.phone })
    if (c.email && !(await existsInTenant(a.id, 'email', c.email)))
      await expectError(`email ${c.email}`, 'find_customer', { email: c.email })
    // Writes against B's customer
    await expectError(`address of ${c.cid}`, 'update_mailing_address', { cid: c.cid, ...TEST_ADDRESS })
    await expectError(`add_vehicle for ${c.cid}`, 'add_vehicle', { cid: c.cid, year: 2020, make: 'Test', model: 'Probe' })
    await expectError(`auth event for ${c.cid}`, 'log_auth_event', { cid: c.cid, event_type: 'auth_failed', result: 'failure' })
    await expectError(`add_driver for ${c.cid}`, 'add_driver', {
      cid: c.cid,
      first_name: 'Test',
      last_name: 'Probe',
      date_of_birth: '1990-01-01',
      relationship: 'other',
    })
    await expectError(`file_claim for ${c.cid}`, 'file_claim', { cid: c.cid, ...TEST_CLAIM })
  }
  for (const pn of sb.policies) {
    await expectError(`policy ${pn}`, 'get_policy', { policy_number: pn })
    await expectError(`policy owner ${pn}`, 'find_customer', { policy_number: pn })
  }
  for (const cn of sb.claims) await expectError(`claim ${cn}`, 'get_claim', { claim_number: cn })

  const ownCid = sa.customers[0]?.cid
  for (const v of sb.vehicles) {
    await expectError(`vehicle ${v.id} (update)`, 'update_vehicle', { cid: v.cid, vehicle_id: v.id, annual_mileage: 1 })
    await expectError(`vehicle ${v.id} (remove)`, 'remove_vehicle', { cid: v.cid, vehicle_id: v.id })
    if (ownCid) {
      // A's own customer + B's vehicle id
      await expectError(`vehicle ${v.id} via own cid (update)`, 'update_vehicle', {
        cid: ownCid,
        vehicle_id: v.id,
        annual_mileage: 1,
      })
      await expectError(`vehicle ${v.id} via own cid (remove)`, 'remove_vehicle', { cid: ownCid, vehicle_id: v.id })
      await expectError(`vehicle ${v.id} via own cid (claim)`, 'file_claim', { cid: ownCid, vehicle_id: v.id, ...TEST_CLAIM })
    }
    await expectError(`vehicle ${v.id} (claim)`, 'file_claim', { cid: v.cid, vehicle_id: v.id, ...TEST_CLAIM })
  }
  for (const d of sb.drivers) {
    await expectError(`driver ${d.id} (remove)`, 'remove_driver', { cid: d.cid, driver_id: d.id })
    if (ownCid) await expectError(`driver ${d.id} via own cid (remove)`, 'remove_driver', { cid: ownCid, driver_id: d.id })
  }
  console.log(`  ${a.slug} → ${b.slug}: ${probes} probes`)
}

/** Exercise every write tool on one fictional customer, then restore it. */
async function positiveWrites(tenants: Tenant[], keys: Map<string, string>) {
  for (const t of tenants) {
    const { data } = await db
      .from('customers')
      .select('cid, mailing_address, updated_at, policies!inner(id, type, status)')
      .eq('tenant_id', t.id)
      .ilike('email', '%@example.com')
      .eq('policies.type', 'auto')
      .eq('policies.status', 'active')
      .limit(1)
    const c = data?.[0]
    if (!c) continue
    const key = keys.get(t.id)!
    const policies = c.policies as unknown as { id: string }[]
    const label = `${t.slug} fictional customer ${c.cid}`
    console.log(`\nWrite tools on ${label}`)
    let vehicleId: string | null = null
    let driverId: string | null = null
    let claimId: string | null = null
    let authEventId: string | null = null
    try {
      const ev = await tool(key, 'log_auth_event', { cid: c.cid, event_type: 'auth_success', result: 'success', delivery_method: 'sms' })
      authEventId = ev.json?.id ?? null
      if (ev.isError || !authEventId) fail(`log_auth_event: ${ev.text.slice(0, 160)}`)

      const addr = await tool(key, 'update_mailing_address', { cid: c.cid, ...TEST_ADDRESS })
      if (addr.isError || addr.json?.mailing_address?.street !== TEST_ADDRESS.street)
        fail(`update_mailing_address: ${addr.text.slice(0, 160)}`)

      const add = await tool(key, 'add_vehicle', {
        cid: c.cid,
        year: 2024,
        make: 'Testmake',
        model: 'Isolation',
        vin: '1HGCM82633A004352',
        ...(policies.length > 1 ? { policy_number: undefined } : {}),
      })
      vehicleId = add.json?.vehicle?.id ?? null
      if (add.isError && policies.length > 1) {
        console.log('  (customer has several auto policies; add_vehicle correctly asked for policy_number)')
      } else if (add.isError || !vehicleId) {
        fail(`add_vehicle: ${add.text.slice(0, 160)}`)
      } else if (add.json.vehicle.garaging_address?.street !== TEST_ADDRESS.street) {
        fail('add_vehicle: garaging address did not default to the mailing address')
      }

      if (vehicleId) {
        const claim = await tool(key, 'file_claim', { cid: c.cid, vehicle_id: vehicleId, ...TEST_CLAIM })
        claimId = claim.json?.claim?.id ?? null
        if (claim.isError || !/^CLM-\d{6}$/.test(claim.json?.claim?.claim_number ?? ''))
          fail(`file_claim: ${claim.text.slice(0, 160)}`)
        const future = await tool(key, 'file_claim', {
          cid: c.cid,
          vehicle_id: vehicleId,
          ...TEST_CLAIM,
          loss_date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
        })
        if (!future.isError) fail('file_claim: a future loss_date should be refused')

        const upd = await tool(key, 'update_vehicle', { cid: c.cid, vehicle_id: vehicleId, annual_mileage: 4321, usage: 'pleasure' })
        if (upd.isError || upd.json?.vehicle?.annual_mileage !== 4321) fail(`update_vehicle: ${upd.text.slice(0, 160)}`)

        const rem = await tool(key, 'remove_vehicle', { cid: c.cid, vehicle_id: vehicleId })
        if (rem.isError || !rem.json?.removed) fail(`remove_vehicle: ${rem.text.slice(0, 160)}`)
        const again = await tool(key, 'remove_vehicle', { cid: c.cid, vehicle_id: vehicleId })
        if (!again.isError) fail('remove_vehicle: removing an inactive vehicle should fail')
      }
      const drv = await tool(key, 'add_driver', {
        cid: c.cid,
        first_name: 'Testdriver',
        last_name: 'Isolation',
        date_of_birth: '1990-05-15',
        relationship: 'parent',
      })
      driverId = drv.json?.driver?.id ?? null
      if (drv.isError && policies.length > 1) {
        console.log('  (customer has several auto policies; add_driver correctly asked for policy_number)')
      } else if (drv.isError || !driverId) {
        fail(`add_driver: ${drv.text.slice(0, 160)}`)
      } else if (drv.json.driver.relationship !== 'other') {
        fail(`add_driver: parent should be stored as other, got ${drv.json.driver.relationship}`)
      }
      if (driverId) {
        const rd = await tool(key, 'remove_driver', { cid: c.cid, driver_id: driverId })
        if (rd.isError || !rd.json?.removed) fail(`remove_driver: ${rd.text.slice(0, 160)}`)
      }
      const { data: self } = await db
        .from('drivers')
        .select('id')
        .eq('relationship', 'self')
        .eq('status', 'active')
        .in(
          'policy_id',
          policies.map((p) => p.id),
        )
        .limit(1)
      if (self?.[0]) {
        const rs = await tool(key, 'remove_driver', { cid: c.cid, driver_id: self[0].id })
        if (!rs.isError) fail('remove_driver: removing the policyholder should be refused')
      }
      console.log(
        '  log_auth_event, update_mailing_address, add_vehicle, file_claim, update_vehicle, remove_vehicle, add_driver, remove_driver exercised',
      )
    } finally {
      if (claimId) await db.from('claims').delete().eq('id', claimId)
      if (vehicleId) await db.from('vehicles').delete().eq('id', vehicleId)
      if (driverId) await db.from('drivers').delete().eq('id', driverId)
      if (authEventId) await db.from('auth_events').delete().eq('id', authEventId)
      const { error } = await db
        .from('customers')
        .update({ mailing_address: c.mailing_address, updated_at: c.updated_at })
        .eq('cid', c.cid)
      if (error) fail(`RESTORE FAILED for ${label}: ${error.message}`)
      else console.log('  restored (address + updated_at; test auth event, claim, vehicle and driver deleted)')
    }
    return
  }
  console.log('\n(skipped positive write test: no fictional @example.com customer with an active auto policy)')
}

async function main() {
  console.log(`MCP isolation check against ${ENDPOINT}\n`)

  const { data: tenants, error } = await db.from('tenants').select('id, slug').order('slug')
  if (error) throw new Error(error.message)

  const keys = new Map<string, string>()
  const samples = new Map<string, Sample>()
  for (const t of tenants ?? []) {
    keys.set(t.id, (await mintTempKey(t)).key)
    samples.set(t.id, await sample(t))
  }
  const withData = (tenants ?? []).filter((t) => samples.get(t.id)!.customers.length > 0)
  if (withData.length < 2) throw new Error('Need at least two tenants with customers')

  // Authentication
  console.log('Authentication')
  if ((await rpc(null, 'tools/list')).status !== 401) fail('no key: expected 401')
  if ((await rpc('crk_not-a-real-key', 'tools/list')).status !== 401) fail('malformed key: expected 401')
  const unknown = 'crk_' + randomBytes(32).toString('base64url')
  if ((await rpc(unknown, 'tools/list')).status !== 401) fail('unknown key: expected 401')
  const revoked = await mintTempKey(withData[0])
  await db.from('tenant_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', revoked.id)
  if ((await rpc(revoked.key, 'tools/list')).status !== 401) fail('revoked key: expected 401')

  // Tool lists per scope
  const writeKey = keys.get(withData[0].id)!
  const init = await rpc(writeKey, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'check-mcp-isolation', version: '1' },
  })
  if (init.status !== 200 || !init.body?.result?.serverInfo) fail(`initialize failed: ${JSON.stringify(init.body)}`)
  const writeNames = await toolNames(writeKey)
  const expectedWrite = [...READ_TOOLS, ...WRITE_TOOLS].sort()
  if (JSON.stringify(writeNames) !== JSON.stringify(expectedWrite)) fail(`write key tools/list: ${writeNames.join(', ')}`)

  const readOnly = await mintTempKey(withData[0], ['read'])
  const readNames = await toolNames(readOnly.key)
  if (JSON.stringify(readNames) !== JSON.stringify(READ_TOOLS)) fail(`read key tools/list: ${readNames.join(', ')}`)
  const ownCid = samples.get(withData[0].id)!.customers[0].cid
  const blocked = await tool(readOnly.key, 'update_mailing_address', { cid: ownCid, ...TEST_ADDRESS })
  if (!blocked.isError) fail('read key could call update_mailing_address')
  console.log(`  read key:  ${readNames.join(', ')}`)
  console.log(`  write key: ${writeNames.join(', ')}\n`)

  // Isolation: reads and writes against other tenants
  console.log('Tenant isolation')
  const before = new Map<string, string>()
  for (const t of withData) before.set(t.id, await snapshot(t.id, samples.get(t.id)!))
  for (const a of withData) await checkOwn(a, keys.get(a.id)!, samples.get(a.id)!)
  for (const a of tenants ?? [])
    for (const b of withData)
      if (a.id !== b.id) await checkPair(a, keys.get(a.id)!, samples.get(a.id)!, b, samples.get(b.id)!)
  for (const t of withData)
    if ((await snapshot(t.id, samples.get(t.id)!)) !== before.get(t.id)) fail(`${t.slug}: sampled rows CHANGED during cross-tenant probes`)

  await positiveWrites(withData, keys)
}

main()
  .catch((e) => {
    failures++
    console.error('✗ ', e instanceof Error ? e.message : e)
  })
  .finally(async () => {
    if (tempKeyIds.length) await db.from('tenant_api_keys').delete().in('id', tempKeyIds)
    console.log(failures ? `\n✗  ${failures} failure(s)` : '\n✓  MCP isolation check passed')
    process.exit(failures ? 1 : 0)
  })
