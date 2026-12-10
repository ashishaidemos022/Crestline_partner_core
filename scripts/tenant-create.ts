// Create a tenant (partner) and its first admin.
//   npm run tenant:create <slug> "<Tenant Name>" <admin-email> "<Admin Name>" <temp-password>
// The admin must change the password at first login, and is a normal
// (tenant) admin — never a platform admin.
import { loadEnvConfig } from '@next/env'
import { createClient } from '@supabase/supabase-js'
import bcrypt from 'bcryptjs'

loadEnvConfig(process.cwd())

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}

const [, , slug, name, adminEmail, adminName, password] = process.argv

function usage(message?: string): never {
  if (message) console.error(`✗  ${message}\n`)
  console.error('Usage: npm run tenant:create <slug> "<Tenant Name>" <admin-email> "<Admin Name>" <temp-password>')
  console.error('\nExample:')
  console.error('  npm run tenant:create accenture "Accenture" admin@accenture.example "Accenture Admin" \'TempPass123!\'')
  process.exit(1)
}

if (!slug || !name || !adminEmail || !adminName || !password) usage()
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) usage('slug must be lowercase letters, digits and dashes')
if (!adminEmail.includes('@')) usage(`Invalid email: ${adminEmail}`)
if (password.length < 8) usage('Password must be at least 8 characters')

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function main() {
  const { data: existing } = await db.from('tenants').select('id').eq('slug', slug).maybeSingle()
  if (existing) usage(`Tenant "${slug}" already exists`)

  const email = adminEmail.toLowerCase()
  const { data: agentExists } = await db.from('agents').select('id').ilike('email', email).maybeSingle()
  if (agentExists) usage(`An agent with email ${email} already exists`)

  const { data: tenant, error: tErr } = await db
    .from('tenants')
    .insert({ slug, name, is_default: false })
    .select('id, slug, name')
    .single()
  if (tErr || !tenant) throw new Error(tErr?.message ?? 'Tenant insert failed')

  const password_hash = await bcrypt.hash(password, 10)
  const { error: aErr } = await db.from('agents').insert({
    email,
    full_name: adminName,
    role: 'admin',
    password_hash,
    must_change_password: true,
    tenant_id: tenant.id,
    is_platform_admin: false,
  })
  if (aErr) {
    await db.from('tenants').delete().eq('id', tenant.id)
    throw new Error(`Admin insert failed (tenant rolled back): ${aErr.message}`)
  }

  console.log(`✓  Tenant ${tenant.name} (${tenant.slug}) created: ${tenant.id}`)
  console.log(`✓  Admin ${email} created — must change password at first login`)
  console.log(`\nNext: npm run tenant:seed-demo ${slug} 40   # fictional demo book`)
}

main().catch((e) => {
  console.error('✗ ', e instanceof Error ? e.message : e)
  process.exit(1)
})
