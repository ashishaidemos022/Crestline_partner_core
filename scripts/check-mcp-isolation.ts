// Cross-tenant isolation test for the MCP endpoint (/api/mcp). Run against a
// dev server (npm run dev) on a database with the tenant_api_keys migration
// and at least two tenants with customers:
//   npm run check:mcp-isolation [base-url=http://localhost:3000]
//
// It creates a temporary API key per tenant (deleted at the end) and checks:
//   * no key, a malformed key and a revoked key all get 401;
//   * tools/list shows only the expected read-only tools (no SQL tool);
//   * with tenant A's key, A's own customer / policy / claim are found;
//   * with tenant A's key, tenant B's customers, policies and claims are not
//     found by any tool (by id, phone, email, policy number, claim number).
// It only reads customer data; the only writes are its own temporary keys.
import { loadEnvConfig } from '@next/env'
import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes } from 'node:crypto'

loadEnvConfig(process.cwd())

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const EXPECTED_TOOLS = ['find_customer', 'get_claim', 'get_customer', 'get_policy']
const SAMPLE = 5

type Tenant = { id: string; slug: string }
type Sample = {
  customers: { cid: string; phone: string; email: string | null }[]
  policies: string[]
  claims: string[]
}

let failures = 0
const fail = (msg: string) => {
  failures++
  console.error(`  ✗  ${msg}`)
}
const tempKeyIds: string[] = []

async function mintTempKey(t: Tenant) {
  const key = 'crk_' + randomBytes(32).toString('base64url')
  const { data, error } = await db
    .from('tenant_api_keys')
    .insert({
      tenant_id: t.id,
      label: 'check:mcp-isolation (temporary)',
      key_prefix: key.slice(0, 12),
      key_hash: createHash('sha256').update(key).digest('hex'),
      created_by: 'check-mcp-isolation',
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
  const res = await fetch(`${BASE}/api/mcp`, {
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

async function tool(key: string, name: string, args: Record<string, unknown>) {
  const r = await rpc(key, 'tools/call', { name, arguments: args })
  if (r.status !== 200) throw new Error(`${name}: HTTP ${r.status} ${JSON.stringify(r.body)}`)
  const result = r.body?.result
  const text: string = result?.content?.[0]?.text ?? ''
  return { isError: !!result?.isError, text }
}

async function sample(t: Tenant): Promise<Sample> {
  const [c, p, cl] = await Promise.all([
    db.from('customers').select('cid, phone, email').eq('tenant_id', t.id).limit(SAMPLE),
    db.from('policies').select('policy_number').eq('tenant_id', t.id).limit(SAMPLE),
    db.from('claims').select('claim_number').eq('tenant_id', t.id).limit(SAMPLE),
  ])
  for (const r of [c, p, cl]) if (r.error) throw new Error(r.error.message)
  return {
    customers: c.data ?? [],
    policies: (p.data ?? []).map((r) => r.policy_number),
    claims: (cl.data ?? []).map((r) => r.claim_number),
  }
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

async function checkPair(a: Tenant, aKey: string, b: Tenant, sb: Sample) {
  let probes = 0
  const leak = (what: string, text: string) => fail(`${a.slug} key sees ${b.slug} ${what}: ${text.slice(0, 120)}`)

  for (const c of sb.customers) {
    probes++
    const r = await tool(aKey, 'get_customer', { cid: c.cid })
    if (!r.isError) leak(`customer ${c.cid}`, r.text)

    if (!(await existsInTenant(a.id, 'phone', c.phone))) {
      probes++
      const f = await tool(aKey, 'find_customer', { phone: c.phone })
      if (!f.isError) leak(`phone ${c.phone}`, f.text)
    }
    if (c.email && !(await existsInTenant(a.id, 'email', c.email))) {
      probes++
      const f = await tool(aKey, 'find_customer', { email: c.email })
      if (!f.isError) leak(`email ${c.email}`, f.text)
    }
  }
  for (const pn of sb.policies) {
    probes += 2
    const r = await tool(aKey, 'get_policy', { policy_number: pn })
    if (!r.isError) leak(`policy ${pn}`, r.text)
    const f = await tool(aKey, 'find_customer', { policy_number: pn })
    if (!f.isError) leak(`policy owner ${pn}`, f.text)
  }
  for (const cn of sb.claims) {
    probes++
    const r = await tool(aKey, 'get_claim', { claim_number: cn })
    if (!r.isError) leak(`claim ${cn}`, r.text)
  }
  console.log(`  ${a.slug} → ${b.slug}: ${probes} probes`)
}

async function main() {
  console.log(`MCP isolation check against ${BASE}/api/mcp\n`)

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

  // Tool list
  const anyKey = keys.get(withData[0].id)!
  const init = await rpc(anyKey, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'check-mcp-isolation', version: '1' },
  })
  if (init.status !== 200 || !init.body?.result?.serverInfo) fail(`initialize failed: ${JSON.stringify(init.body)}`)
  const list = await rpc(anyKey, 'tools/list')
  const names: string[] = (list.body?.result?.tools ?? []).map((x: { name: string }) => x.name).sort()
  if (JSON.stringify(names) !== JSON.stringify(EXPECTED_TOOLS)) fail(`tools/list: ${names.join(', ')}`)
  console.log(`  tools: ${names.join(', ')}\n`)

  // Own data is reachable; other tenants' data is not.
  console.log('Tenant isolation')
  for (const a of withData) await checkOwn(a, keys.get(a.id)!, samples.get(a.id)!)
  for (const a of tenants ?? [])
    for (const b of withData) if (a.id !== b.id) await checkPair(a, keys.get(a.id)!, b, samples.get(b.id)!)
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
