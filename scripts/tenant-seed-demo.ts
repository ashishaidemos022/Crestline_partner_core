// Generate a FICTIONAL demo book for a tenant: made-up names, @example.com
// emails and phone numbers from the 555-01xx range reserved for fiction, each
// with an auto policy, vehicle, driver, billing, payment method and payment;
// about a third also get a claim. Never copies real customers between tenants.
//   npm run tenant:seed-demo <slug> [count=40]
import { loadEnvConfig } from '@next/env'
import { createClient } from '@supabase/supabase-js'
import { createSyntheticCustomer } from '../src/lib/synthetic-customer'

loadEnvConfig(process.cwd())

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}

const [, , slug, countArg] = process.argv
const count = Number(countArg ?? 40)
if (!slug || !Number.isInteger(count) || count < 1 || count > 300) {
  console.error('Usage: npm run tenant:seed-demo <slug> [count=40]   (count 1–300)')
  process.exit(1)
}

const FIRST = ['Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'Mateo', 'Sofia', 'Lucas', 'Mia', 'Ethan', 'Isabella', 'Mason',
  'Amelia', 'Elijah', 'Harper', 'Logan', 'Evelyn', 'Diego', 'Aria', 'Caleb', 'Chloe', 'Owen', 'Layla', 'Wyatt']
const LAST = ['Hartley', 'Quintero', 'Brennan', 'Okafor', 'Lindqvist', 'Moreau', 'Castellano', 'Whitaker', 'Nakamura',
  'Delacroix', 'Abernathy', 'Vasquez', 'Holloway', 'Prescott', 'Thornton', 'Ellsworth', 'Kowalski', 'Fairchild']
// 555-0100..0199 is reserved for fictional use in the North American plan.
const AREA_CODES = ['214', '469', '512', '713', '817', '210', '972', '737']
const LOSS = ['collision', 'comprehensive', 'glass', 'theft', 'weather']
const CLAIM_STATUS = ['reported', 'assigned', 'under_investigation', 'estimate_pending', 'closed']
const ADJUSTERS = ['Dana Whitfield', 'Marcus Lowell', 'Priya Ramanathan', 'Tomás Ibarra']

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const randInt = (lo: number, hi: number) => Math.floor(Math.random() * (hi - lo + 1)) + lo

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

async function freshClaimNumber(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const c = `CLM-${randInt(700000, 999999)}`
    const { data } = await db.from('claims').select('id').eq('claim_number', c).maybeSingle()
    if (!data) return c
  }
  throw new Error('Could not allocate a unique claim number')
}

async function main() {
  const { data: tenant } = await db.from('tenants').select('id, name').eq('slug', slug).maybeSingle()
  if (!tenant) {
    console.error(`✗  No tenant with slug "${slug}"`)
    process.exit(1)
  }

  const { data: used } = await db.from('customers').select('phone').eq('tenant_id', tenant.id)
  const usedPhones = new Set((used ?? []).map((r) => r.phone as string))

  console.log(`Seeding ${count} fictional customers into ${tenant.name}…`)
  let made = 0
  let claims = 0
  for (let i = 0; i < count; i++) {
    let phone = ''
    for (let tries = 0; tries < 50 && (!phone || usedPhones.has(phone)); tries++) {
      phone = `+1${pick(AREA_CODES)}55501${String(randInt(0, 99)).padStart(2, '0')}`
    }
    if (usedPhones.has(phone)) {
      console.error('✗  Ran out of fictional phone numbers for this tenant')
      break
    }
    usedPhones.add(phone)

    const first = pick(FIRST)
    const last = pick(LAST)
    const email = `${first}.${last}.${randInt(100, 999)}@example.com`.toLowerCase()

    const res = await createSyntheticCustomer(
      { db, tenantId: tenant.id },
      { first_name: first, last_name: last, email, phone },
      { source: 'demo_seed' },
    )
    if (!res.ok) {
      console.error(`  ✗  ${first} ${last}: ${res.error}`)
      continue
    }
    made++

    if (Math.random() < 0.35) {
      const s = res.summary
      const { error } = await db.from('claims').insert({
        tenant_id: tenant.id,
        customer_id: s.customer.cid,
        policy_id: s.policy.id,
        vehicle_id: s.vehicle.id,
        claim_number: await freshClaimNumber(),
        loss_type: pick(LOSS),
        loss_date: `2026-${String(randInt(1, 11)).padStart(2, '0')}-${String(randInt(1, 28)).padStart(2, '0')}`,
        loss_description: 'Demo claim (fictional).',
        loss_location: `${s.customer.city}, TX`,
        status: pick(CLAIM_STATUS),
        adjuster_name: pick(ADJUSTERS),
      })
      if (error) console.error(`  ✗  claim for ${first} ${last}: ${error.message}`)
      else claims++
    }
  }
  console.log(`✓  ${made} customers and ${claims} claims created in ${tenant.name}`)
}

main().catch((e) => {
  console.error('✗ ', e instanceof Error ? e.message : e)
  process.exit(1)
})
