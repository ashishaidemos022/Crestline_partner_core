// Cross-tenant isolation test. Run against a dev server (npm run dev) on a
// database where the multi-tenant migration is applied and at least two
// tenants have customers:
//   npm run check:tenant-isolation [base-url=http://localhost:3000]
//
// For every pair of tenants it signs a short-lived session for tenant A
// (using JWT_SECRET from .env.local, so it never needs a real password) and
// checks that:
//   * every list endpoint returns only tenant A rows;
//   * tenant B's customers are 404 on Customer 360, summary, admin edit/delete;
//   * tenant B's agents are 404 on admin edit / reset-password / delete;
//   * a non-platform-admin cannot switch tenant.
// The admin write probes use ids from the other tenant, so a pass changes nothing.
import { loadEnvConfig } from '@next/env'
import { createClient } from '@supabase/supabase-js'
import { SignJWT } from 'jose'

loadEnvConfig(process.cwd())

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const JWT_SECRET = process.env.JWT_SECRET
if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !JWT_SECRET) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or JWT_SECRET in .env.local')
  process.exit(1)
}
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

type Tenant = { id: string; name: string }
let failures = 0
const fail = (msg: string) => {
  failures++
  console.error(`  ✗  ${msg}`)
}

async function tokenFor(t: Tenant, role: 'csr' | 'admin') {
  return new SignJWT({
    id: '00000000-0000-4000-8000-000000000000',
    email: `isolation-test@${t.id}.invalid`,
    full_name: 'Isolation Test',
    role,
    must_change_password: false,
    tenant_id: t.id,
    tenant_name: t.name,
    home_tenant_id: t.id,
    is_platform_admin: false,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(JWT_SECRET))
}

async function call(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    redirect: 'manual',
    headers: { ...(init.headers ?? {}), cookie: `crestline_session=${token}`, 'content-type': 'application/json' },
  })
  let body: unknown = null
  try {
    body = await res.json()
  } catch {}
  return { status: res.status, body }
}

// All ids of a table in one tenant. Pages through, because Supabase returns
// at most 1000 rows per request.
async function ids(table: string, col: string, tenantId: string) {
  const out = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(col).eq('tenant_id', tenantId).range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    for (const r of (data ?? []) as unknown as Record<string, string>[]) out.add(r[col])
    if (!data || data.length < 1000) return out
  }
}

async function checkPair(a: Tenant, b: Tenant) {
  console.log(`\n${a.name} → must not see ${b.name}`)
  const csr = await tokenFor(a, 'csr')
  const admin = await tokenFor(a, 'admin')

  const lists: [string, string, string, string][] = [
    ['/api/data/customers', 'customers', 'cid', 'cid'],
    ['/api/data/policies', 'policies', 'id', 'id'],
    ['/api/data/claims', 'claims', 'id', 'id'],
    ['/api/data/billing', 'billing_accounts', 'id', 'id'],
    ['/api/data/quotes', 'quotes', 'id', 'id'],
    ['/api/data/activity', 'auth_events', 'id', 'id'],
  ]
  for (const [path, table, col, key] of lists) {
    const own = await ids(table, col, a.id)
    const r = await call(csr, path)
    if (r.status !== 200 || !Array.isArray(r.body)) {
      fail(`${path} → ${r.status}`)
      continue
    }
    // A row leaks if it isn't one of tenant A's ids, or carries another tenant_id.
    const leaked = (r.body as Record<string, string>[]).filter(
      (row) => !own.has(row[key]) || (row.tenant_id !== undefined && row.tenant_id !== a.id),
    )
    if (leaked.length) fail(`${path} returned ${leaked.length} row(s) from another tenant`)
    else console.log(`  ✓  ${path} (${r.body.length} rows, all ${a.name})`)
  }

  const ov = await call(csr, '/api/data/overview')
  if (ov.status !== 200) fail(`/api/data/overview → ${ov.status}`)
  else console.log('  ✓  /api/data/overview')

  const { data: otherCust } = await db.from('customers').select('cid').eq('tenant_id', b.id).limit(1).maybeSingle()
  if (otherCust) {
    const cid = otherCust.cid as string
    for (const [label, token, path, init] of [
      ['Customer 360', csr, `/api/data/customers/${cid}`, {}],
      ['summary', csr, `/api/data/customers/${cid}/summary`, {}],
      ['admin edit', admin, `/api/admin/customers/${cid}`, { method: 'PATCH', body: JSON.stringify({ first_name: 'X' }) }],
      ['admin delete', admin, `/api/admin/customers/${cid}`, { method: 'DELETE' }],
    ] as const) {
      const r = await call(token, path, init)
      if (r.status !== 404) fail(`${label} of ${b.name} customer → ${r.status} (expected 404)`)
      else console.log(`  ✓  ${label} of ${b.name} customer → 404`)
    }
  }

  const { data: otherAgent } = await db.from('agents').select('id').eq('tenant_id', b.id).limit(1).maybeSingle()
  if (otherAgent) {
    const id = otherAgent.id as string
    for (const [label, path, init] of [
      ['admin edit', `/api/admin/agents/${id}`, { method: 'PATCH', body: JSON.stringify({ full_name: 'X' }) }],
      ['reset password', `/api/admin/agents/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ password: 'Isolation123!' }) }],
      ['admin delete', `/api/admin/agents/${id}`, { method: 'DELETE' }],
    ] as const) {
      const r = await call(admin, path, init)
      if (r.status !== 404) fail(`${label} of ${b.name} agent → ${r.status} (expected 404)`)
      else console.log(`  ✓  ${label} of ${b.name} agent → 404`)
    }
  }

  const agents = await call(admin, '/api/admin/agents')
  const ownAgents = await ids('agents', 'id', a.id)
  const list = (agents.body as { agents?: { id: string }[] })?.agents ?? []
  if (list.some((x) => !ownAgents.has(x.id))) fail('/api/admin/agents lists agents from another tenant')
  else console.log(`  ✓  /api/admin/agents (${list.length}, all ${a.name})`)

  const sw = await call(admin, '/api/tenants/switch', { method: 'POST', body: JSON.stringify({ tenant_id: b.id }) })
  if (sw.status !== 403) fail(`tenant switch by non-platform admin → ${sw.status} (expected 403)`)
  else console.log('  ✓  tenant switch refused for non-platform admin')
}

async function main() {
  const { data: tenants, error } = await db.from('tenants').select('id, name').order('name')
  if (error) throw new Error(error.message)
  if (!tenants || tenants.length < 2) throw new Error('Need at least two tenants')
  for (const a of tenants) for (const b of tenants) if (a.id !== b.id) await checkPair(a, b)
  console.log(failures ? `\n✗  ${failures} isolation failure(s)` : '\n✓  tenants are isolated')
  process.exit(failures ? 1 : 0)
}

main().catch((e) => {
  console.error('✗ ', e instanceof Error ? e.message : e)
  process.exit(1)
})
