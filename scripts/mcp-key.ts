// Manage partner API keys for the MCP endpoint (/api/mcp).
//
//   npm run mcp:key-create -- <tenant-slug> "<label>" [--write]   # prints the key ONCE
//   (the -- is needed for --write; without it npm takes --write as its own flag)
//   npm run mcp:key-list [tenant-slug]
//   npm run mcp:key-scopes <key-id | key-prefix> read|read,write
//   npm run mcp:key-revoke <key-id | key-prefix>
//
// A key reaches one tenant's customer data only. 'read' = lookup tools;
// 'write' adds update_mailing_address / add_vehicle / update_vehicle /
// remove_vehicle. Only its
// sha256 hash is stored, so a lost key cannot be shown again: revoke it and
// create a new one.
import { loadEnvConfig } from '@next/env'
import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes } from 'node:crypto'
import { userInfo } from 'node:os'

loadEnvConfig(process.cwd())

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const [, , command, ...args] = process.argv

function usage(message?: string): never {
  if (message) console.error(`✗  ${message}\n`)
  console.error('Usage:')
  console.error('  npm run mcp:key-create -- <tenant-slug> "<label>" [--write]')
  console.error('  npm run mcp:key-list [tenant-slug]')
  console.error('  npm run mcp:key-scopes <key-id | key-prefix> read|read,write')
  console.error('  npm run mcp:key-revoke <key-id | key-prefix>')
  process.exit(1)
}

async function tenantBySlug(slug: string) {
  const { data, error } = await db.from('tenants').select('id, slug, name').eq('slug', slug).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) usage(`No tenant "${slug}". Existing tenants: npm run mcp:key-list`)
  return data
}

async function create(slug?: string, label?: string, flag?: string) {
  if (!slug || !label) usage()
  if (flag && flag !== '--write') usage(`Unknown option ${flag}`)
  const scopes = flag === '--write' ? ['read', 'write'] : ['read']
  if (label.length > 100) usage('Label must be at most 100 characters')
  const tenant = await tenantBySlug(slug)

  const key = 'crk_' + randomBytes(32).toString('base64url') // 43 chars after the prefix
  const { data, error } = await db
    .from('tenant_api_keys')
    .insert({
      tenant_id: tenant.id,
      label,
      key_prefix: key.slice(0, 12),
      key_hash: createHash('sha256').update(key).digest('hex'),
      created_by: userInfo().username,
      scopes,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(error?.message ?? 'Insert failed')

  console.log(`✓  Key created for ${tenant.name} (${tenant.slug}): ${data.id}`)
  console.log(`   Label: ${label}`)
  console.log(`   Access: ${scopes.join(', ')}`)
  console.log('\n   Give the partner these two values. The key is shown only now.\n')
  console.log('   MCP URL:  https://<your deployment>/api/mcp')
  console.log(`   Header:   Authorization: Bearer ${key}\n`)
}

async function list(slug?: string) {
  let q = db
    .from('tenant_api_keys')
    .select('id, label, key_prefix, scopes, created_at, created_by, last_used_at, revoked_at, tenant:tenants(slug)')
    .order('created_at')
  if (slug) q = q.eq('tenant_id', (await tenantBySlug(slug)).id)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  if (!data?.length) return console.log('No keys.')
  const day = (s: string | null) => (s ? s.slice(0, 16).replace('T', ' ') : '-')
  console.table(
    data.map((k) => ({
      id: k.id,
      tenant: (k.tenant as unknown as { slug: string } | null)?.slug,
      label: k.label,
      prefix: k.key_prefix + '…',
      scopes: (k.scopes ?? []).join(','),
      created: day(k.created_at),
      last_used: day(k.last_used_at),
      status: k.revoked_at ? `revoked ${day(k.revoked_at)}` : 'active',
    })),
  )
}

async function findKey(ref: string) {
  const byId = /^[0-9a-f-]{36}$/i.test(ref)
  const { data, error } = await db
    .from('tenant_api_keys')
    .select('id, label, key_prefix, revoked_at, tenant:tenants(slug)')
    .eq(byId ? 'id' : 'key_prefix', byId ? ref : ref.replace(/…$/, '').slice(0, 12))
  if (error) throw new Error(error.message)
  if (!data?.length) usage(`No key matches "${ref}"`)
  if (data.length > 1) usage(`"${ref}" matches ${data.length} keys; use the key id`)
  return data[0]
}

async function revoke(ref?: string) {
  if (!ref) usage()
  const k = await findKey(ref)
  if (k.revoked_at) return console.log(`Key ${k.id} was already revoked at ${k.revoked_at}.`)

  const { error: uErr } = await db.from('tenant_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', k.id)
  if (uErr) throw new Error(uErr.message)
  const tenant = (k.tenant as unknown as { slug: string } | null)?.slug
  console.log(`✓  Revoked ${k.key_prefix}… (${k.label}, tenant ${tenant}). It stops working on the next request.`)
}

async function scopes(ref?: string, value?: string) {
  if (!ref || !value) usage()
  const wanted = [...new Set(value.split(',').map((x) => x.trim()))]
  if (!wanted.includes('read') || wanted.some((x) => x !== 'read' && x !== 'write'))
    usage('Scopes must be "read" or "read,write"')
  const k = await findKey(ref)
  if (k.revoked_at) usage(`Key ${k.id} is revoked`)
  const { error } = await db.from('tenant_api_keys').update({ scopes: wanted }).eq('id', k.id)
  if (error) throw new Error(error.message)
  const tenant = (k.tenant as unknown as { slug: string } | null)?.slug
  console.log(`✓  ${k.key_prefix}… (${k.label}, tenant ${tenant}) now has: ${wanted.join(', ')}. Applies from the next request.`)
}

const commands: Record<string, (...a: string[]) => Promise<void>> = { create, list, revoke, scopes }
const run = commands[command ?? '']
if (!run) usage()
run(...args).catch((e) => {
  console.error('✗ ', e instanceof Error ? e.message : e)
  process.exit(1)
})
