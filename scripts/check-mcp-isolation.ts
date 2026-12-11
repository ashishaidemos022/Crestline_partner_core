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
//     changes the address and adds / updates / removes a vehicle, then puts
//     everything back (address + updated_at restored, test vehicle deleted).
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

const READ_TOOLS = ['find_customer', 'get_claim', 'get_customer', 'get_policy']
const WRITE_TOOLS = ['add_vehicle', 'remove_vehicle', 'update_mailing_address', 'update_vehicle']
const SAMPLE = 5
const TEST_ADDRESS = { street: '1 MCP Isolation Test St', city: 'Testville', state: 'TX', zip: '00000', country: 'US' }

type Tenant = { id: string; slug: string }
type Sample = {
  customers: { cid: string; phone: string; email: string | null }[]
  policies: string[]
  claims: string[]
  vehicles: { id: string; cid: string }[]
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
  const [c, p, cl, v] = await Promise.all([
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
  ])
  for (const r of [c, p, cl, v]) if (r.error) throw new Error(r.error.message)
  return {
    customers: c.data ?? [],
    policies: (p.data ?? []).map((r) => r.policy_number),
    claims: (cl.data ?? []).map((r) => r.claim_number),
    vehicles: (v.data ?? []).map((r) => ({
      id: r.id as string,
      cid: (r.policy as unknown as { customer_id: string }).customer_id,
    })),
  }
}

/** Full rows of a sample's customers and vehicles, to prove probes changed nothing. */
async function snapshot(s: Sample) {
  const cids = [...new Set([...s.customers.map((c) => c.cid), ...s.vehicles.map((v) => v.cid)])]
  const [c, v] = await Promise.all([
    db.from('customers').select('*').in('cid', cids).order('cid'),
    db
      .from('vehicles')
      .select('*')
      .in(
        'id',
        s.vehicles.map((x) => x.id),
      )
      .order('id'),
  ])
  if (c.error || v.error) throw new Error((c.error ?? v.error)!.message)
  return JSON.stringify([c.data, v.data])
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
    if (!(await existsInTenant(a.id, 'phone', c.phone)))
      await expectError(`phone ${c.phone}`, 'find_customer', { phone: c.phone })
    if (c.email && !(await existsInTenant(a.id, 'email', c.email)))
      await expectError(`email ${c.email}`, 'find_customer', { email: c.email })
    // Writes against B's customer
    await expectError(`address of ${c.cid}`, 'update_mailing_address', { cid: c.cid, ...TEST_ADDRESS })
    await expectError(`add_vehicle for ${c.cid}`, 'add_vehicle', { cid: c.cid, year: 2020, make: 'Test', model: 'Probe' })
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
    }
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
    try {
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
        const upd = await tool(key, 'update_vehicle', { cid: c.cid, vehicle_id: vehicleId, annual_mileage: 4321, usage: 'pleasure' })
        if (upd.isError || upd.json?.vehicle?.annual_mileage !== 4321) fail(`update_vehicle: ${upd.text.slice(0, 160)}`)

        const rem = await tool(key, 'remove_vehicle', { cid: c.cid, vehicle_id: vehicleId })
        if (rem.isError || !rem.json?.removed) fail(`remove_vehicle: ${rem.text.slice(0, 160)}`)
        const again = await tool(key, 'remove_vehicle', { cid: c.cid, vehicle_id: vehicleId })
        if (!again.isError) fail('remove_vehicle: removing an inactive vehicle should fail')
      }
      console.log('  update_mailing_address, add_vehicle, update_vehicle, remove_vehicle exercised')
    } finally {
      if (vehicleId) await db.from('vehicles').delete().eq('id', vehicleId)
      const { error } = await db
        .from('customers')
        .update({ mailing_address: c.mailing_address, updated_at: c.updated_at })
        .eq('cid', c.cid)
      if (error) fail(`RESTORE FAILED for ${label}: ${error.message}`)
      else console.log('  restored (address + updated_at, test vehicle deleted)')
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
  for (const t of withData) before.set(t.id, await snapshot(samples.get(t.id)!))
  for (const a of withData) await checkOwn(a, keys.get(a.id)!, samples.get(a.id)!)
  for (const a of tenants ?? [])
    for (const b of withData)
      if (a.id !== b.id) await checkPair(a, keys.get(a.id)!, samples.get(a.id)!, b, samples.get(b.id)!)
  for (const t of withData)
    if ((await snapshot(samples.get(t.id)!)) !== before.get(t.id)) fail(`${t.slug}: sampled rows CHANGED during cross-tenant probes`)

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
