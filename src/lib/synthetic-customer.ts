// Generates a customer with an auto policy, vehicle, driver, billing account,
// payment method and first payment. Takes the database client as an argument
// (the API routes pass the server client; CLI scripts pass their own) and the
// tenant every row is created in. No server-only imports, so scripts can use it.
import type { SupabaseClient } from '@supabase/supabase-js'

export type GeneratorContext = {
  db: SupabaseClient
  tenantId: string
}

export type CreateCustomerInput = {
  first_name: string
  last_name: string
  email: string
  phone: string
}

export type CreatedCustomerSummary = {
  customer: { cid: string; first_name: string; last_name: string; email: string; phone: string; city: string }
  policy: { id: string; policy_number: string; premium_amount: number }
  vehicle: { id: string; year: number; make: string; model: string; ownership: string }
  driver: { id: string; date_of_birth: string; license_number: string }
  billing: { id: string; status: string; payment_frequency: string; balance: number }
  payment_method: { id: string; brand: string | null; type: string; last_four: string }
  payment: { id: string; confirmation_number: string; amount: number; status: string }
}

const CITIES: Array<{ city: string; zip: string; streetPool: string[] }> = [
  { city: 'Plano',         zip: '75024', streetPool: ['Legacy Park Dr', 'Independence Pkwy', 'Preston Rd'] },
  { city: 'Frisco',        zip: '75034', streetPool: ['Lebanon Rd', 'Main St', 'Stonebrook Pkwy'] },
  { city: 'Austin',        zip: '78704', streetPool: ['Barton Springs Rd', 'South Lamar Blvd', 'Travis Heights Blvd'] },
  { city: 'Dallas',        zip: '75201', streetPool: ['Ross Ave', 'Elm St', 'McKinney Ave'] },
  { city: 'Houston',       zip: '77019', streetPool: ['Westheimer Rd', 'Kirby Dr', 'Memorial Dr'] },
  { city: 'San Antonio',   zip: '78205', streetPool: ['Houston St', 'Broadway St', 'Commerce St'] },
  { city: 'Fort Worth',    zip: '76132', streetPool: ['Hulen Bend Blvd', 'Camp Bowie Blvd', 'White Settlement Rd'] },
  { city: 'El Paso',       zip: '79912', streetPool: ['Mesa St', 'Resler Dr', 'Sunland Park Dr'] },
]

const VEHICLE_POOL: Array<{ make: string; models: Array<{ model: string; trims: string[] }> }> = [
  { make: 'Ford',          models: [{ model: 'F-150',     trims: ['XLT', 'Lariat'] }, { model: 'Escape', trims: ['SE', 'Titanium'] }] },
  { make: 'Toyota',        models: [{ model: 'Camry',     trims: ['LE', 'XLE', 'XSE'] }, { model: 'RAV4',  trims: ['LE', 'XLE'] }] },
  { make: 'Tesla',         models: [{ model: 'Model 3',   trims: ['Long Range', 'Performance'] }, { model: 'Model Y', trims: ['Long Range'] }] },
  { make: 'Mazda',         models: [{ model: 'CX-5',      trims: ['Touring', 'Grand Touring'] }] },
  { make: 'Hyundai',       models: [{ model: 'Tucson',    trims: ['SEL', 'Limited'] }, { model: 'Elantra', trims: ['SEL', 'Limited'] }] },
  { make: 'Honda',         models: [{ model: 'Civic',     trims: ['EX', 'Touring'] }, { model: 'CR-V',    trims: ['EX', 'EX-L'] }] },
  { make: 'BMW',           models: [{ model: '330i',      trims: ['xDrive', 'M Sport'] }, { model: 'X3',   trims: ['xDrive30i'] }] },
  { make: 'Mercedes-Benz', models: [{ model: 'C 300',     trims: ['4MATIC'] }, { model: 'GLC 300',       trims: ['4MATIC'] }] },
  { make: 'Audi',          models: [{ model: 'Q5',        trims: ['Premium Plus 45 TFSI'] }, { model: 'A4', trims: ['Premium', 'Premium Plus'] }] },
  { make: 'Volvo',         models: [{ model: 'XC60',      trims: ['T6 Inscription', 'T5 Momentum'] }] },
  { make: 'Subaru',        models: [{ model: 'Outback',   trims: ['Premium', 'Limited'] }] },
  { make: 'Volkswagen',    models: [{ model: 'Atlas',     trims: ['SE', 'SEL'] }, { model: 'Tiguan',     trims: ['SE', 'SEL'] }] },
]

const BRANDS = ['Visa', 'Mastercard', 'Amex']
const PAYMENT_TYPES: Array<'credit_card' | 'debit_card' | 'bank_account'> = ['credit_card', 'debit_card', 'bank_account']
const OWNERSHIPS: Array<'owned' | 'financed' | 'leased'> = ['owned', 'financed', 'leased']

const PHONE_E164 = /^\+[1-9]\d{7,14}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function randInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function randomLicense() {
  return String(randInt(10_000_000, 99_999_999))
}

function randomLastFour() {
  return String(randInt(1000, 9999))
}

function randomDOB(): string {
  const year = randInt(1970, 1991)
  const month = randInt(1, 12)
  const maxDay = new Date(year, month, 0).getDate()
  const day = randInt(1, maxDay)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function randomStreetNumber() {
  return randInt(100, 9999)
}

function randomPremium() {
  return randInt(1500, 3200)
}

function randomMileage() {
  return randInt(8000, 14000) * (Math.random() < 0.5 ? 1 : 1)
}

function randomVIN() {
  const chars = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789'
  let s = ''
  for (let i = 0; i < 17; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}

function randomVehicleYear() {
  return randInt(2019, 2024)
}

function randomBilling(premium: number) {
  // 80% current, 12% payment_pending, 8% past_due — adds realism without dominating
  const r = Math.random()
  const status: 'current' | 'payment_pending' | 'past_due' = r < 0.8 ? 'current' : r < 0.92 ? 'payment_pending' : 'past_due'
  const frequency: 'monthly' | 'quarterly' | 'semi_annual' = pick(['monthly', 'monthly', 'monthly', 'quarterly', 'semi_annual'])
  const divisor = frequency === 'monthly' ? 12 : frequency === 'quarterly' ? 4 : 2
  const balance = Math.round((premium / divisor) * 100) / 100
  const autopay = status === 'current' ? Math.random() < 0.85 : Math.random() < 0.4
  return { status, frequency, balance, autopay, paperless: Math.random() < 0.7 }
}

function randomPaymentMethod() {
  const type = pick(PAYMENT_TYPES)
  const brand = type === 'bank_account' ? null : pick(BRANDS)
  return { type, brand, last_four: randomLastFour() }
}

function validate(input: CreateCustomerInput): string | null {
  if (!input.first_name?.trim()) return 'First name is required'
  if (!input.last_name?.trim()) return 'Last name is required'
  if (!EMAIL_RE.test(input.email)) return 'Invalid email address'
  if (!PHONE_E164.test(input.phone)) return 'Phone must be in E.164 format (e.g. +14155551234)'
  return null
}

async function nextPaymentConfirmation(db: SupabaseClient): Promise<string> {
  const { data } = await db
    .from('payments')
    .select('confirmation_number')
    .like('confirmation_number', 'PAY-20260415-%')
    .order('confirmation_number', { ascending: false })
    .limit(1)
  const latest = data?.[0]?.confirmation_number as string | undefined
  const n = latest ? Number(latest.split('-').pop()) + 1 : 1
  return `PAY-20260415-${String(n).padStart(3, '0')}`
}

async function freshPolicyNumber(db: SupabaseClient): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const candidate = `AUTO-2026-${randInt(1000, 9999)}`
    const { data } = await db
      .from('policies')
      .select('id')
      .eq('policy_number', candidate)
      .maybeSingle()
    if (!data) return candidate
  }
  throw new Error('Could not allocate a unique policy number after 6 tries')
}

async function emailAlreadyUsed(ctx: GeneratorContext, email: string, excludeCid?: string): Promise<boolean> {
  // Email is unique per tenant (application-level; there is no DB index).
  let q = ctx.db.from('customers').select('cid').eq('tenant_id', ctx.tenantId).ilike('email', email).limit(1)
  if (excludeCid) q = q.neq('cid', excludeCid)
  const { data } = await q
  return Boolean(data && data.length > 0)
}

export async function checkEmailAvailable(
  ctx: GeneratorContext,
  email: string,
  excludeCid?: string,
): Promise<string | null> {
  if (await emailAlreadyUsed(ctx, email, excludeCid)) return 'Email already in use by another customer'
  return null
}

export async function createSyntheticCustomer(
  ctx: GeneratorContext,
  input: CreateCustomerInput,
  opts: { source?: string } = {},
): Promise<
  { ok: true; summary: CreatedCustomerSummary } | { ok: false; error: string; status: number }
> {
  const validationError = validate(input)
  if (validationError) return { ok: false, error: validationError, status: 400 }

  const first_name = input.first_name.trim()
  const last_name = input.last_name.trim()
  const email = input.email.trim()
  const phone = input.phone.trim()

  const { db, tenantId } = ctx
  const emailError = await checkEmailAvailable(ctx, email)
  if (emailError) return { ok: false, error: emailError, status: 409 }

  const cityRow = pick(CITIES)
  const street = `${randomStreetNumber()} ${pick(cityRow.streetPool)}`
  const address = { street, city: cityRow.city, state: 'TX', zip: cityRow.zip, country: 'US' }

  const { data: customerRow, error: customerErr } = await db
    .from('customers')
    .insert({
      first_name,
      last_name,
      email,
      phone,
      mailing_address: address,
      demo_otp: '123456',
      source: opts.source ?? 'synthetic',
      tenant_id: tenantId,
    })
    .select('cid')
    .single()

  if (customerErr || !customerRow) {
    const message = customerErr?.message ?? 'Failed to create customer'
    const isDupPhone = message.toLowerCase().includes('phone') && message.toLowerCase().includes('unique')
    return { ok: false, error: isDupPhone ? 'Phone number already in use' : message, status: 409 }
  }

  const cid = customerRow.cid as string

  try {
    const policy_number = await freshPolicyNumber(db)
    const premium_amount = randomPremium()

    const { data: policyRow, error: policyErr } = await db
      .from('policies')
      .insert({
        tenant_id: tenantId,
        customer_id: cid,
        policy_number,
        type: 'auto',
        status: 'active',
        effective_date: '2026-01-01',
        expiration_date: '2027-01-01',
        premium_amount,
      })
      .select('id')
      .single()
    if (policyErr || !policyRow) throw new Error(policyErr?.message ?? 'Policy insert failed')

    const make = pick(VEHICLE_POOL)
    const model = pick(make.models)
    const trim = pick(model.trims)
    const ownership = pick(OWNERSHIPS)
    const year = randomVehicleYear()
    const vin = randomVIN()

    const { data: vehicleRow, error: vehicleErr } = await db
      .from('vehicles')
      .insert({
        tenant_id: tenantId,
        policy_id: policyRow.id,
        vin,
        year,
        make: make.make,
        model: model.model,
        trim,
        usage: 'commute',
        annual_mileage: randomMileage(),
        ownership,
        garaging_address: address,
      })
      .select('id')
      .single()
    if (vehicleErr || !vehicleRow) throw new Error(vehicleErr?.message ?? 'Vehicle insert failed')

    const dob = randomDOB()
    const license_number = randomLicense()

    const { data: driverRow, error: driverErr } = await db
      .from('drivers')
      .insert({
        tenant_id: tenantId,
        policy_id: policyRow.id,
        first_name,
        last_name,
        date_of_birth: dob,
        license_number,
        license_state: 'TX',
        relationship: 'self',
        is_primary_named_insured: true,
        primary_vehicle_id: vehicleRow.id,
      })
      .select('id')
      .single()
    if (driverErr || !driverRow) throw new Error(driverErr?.message ?? 'Driver insert failed')

    const billing = randomBilling(premium_amount)
    const { data: billingRow, error: billingErr } = await db
      .from('billing_accounts')
      .insert({
        tenant_id: tenantId,
        customer_id: cid,
        balance: billing.balance,
        due_date: '2026-05-15',
        status: billing.status,
        payment_frequency: billing.frequency,
        autopay_enabled: billing.autopay,
        paperless_enabled: billing.paperless,
        billing_email: email,
      })
      .select('id')
      .single()
    if (billingErr || !billingRow) throw new Error(billingErr?.message ?? 'Billing insert failed')

    const pm = randomPaymentMethod()
    const { data: pmRow, error: pmErr } = await db
      .from('payment_methods')
      .insert({
        tenant_id: tenantId,
        customer_id: cid,
        type: pm.type,
        last_four: pm.last_four,
        brand: pm.brand,
        is_default: true,
      })
      .select('id')
      .single()
    if (pmErr || !pmRow) throw new Error(pmErr?.message ?? 'Payment method insert failed')

    const confirmation_number = await nextPaymentConfirmation(db)
    const paymentStatus = billing.status === 'past_due' ? 'failed' : 'completed'

    const { data: paymentRow, error: paymentErr } = await db
      .from('payments')
      .insert({
        tenant_id: tenantId,
        billing_account_id: billingRow.id,
        payment_method_id: pmRow.id,
        amount: billing.balance,
        status: paymentStatus,
        confirmation_number,
        created_at: '2026-04-15T14:00:00+00:00',
      })
      .select('id')
      .single()
    if (paymentErr || !paymentRow) throw new Error(paymentErr?.message ?? 'Payment insert failed')

    return {
      ok: true,
      summary: {
        customer: { cid, first_name, last_name, email, phone, city: cityRow.city },
        policy: { id: policyRow.id, policy_number, premium_amount },
        vehicle: { id: vehicleRow.id, year, make: make.make, model: model.model, ownership },
        driver: { id: driverRow.id, date_of_birth: dob, license_number },
        billing: { id: billingRow.id, status: billing.status, payment_frequency: billing.frequency, balance: billing.balance },
        payment_method: { id: pmRow.id, brand: pm.brand, type: pm.type, last_four: pm.last_four },
        payment: { id: paymentRow.id, confirmation_number, amount: billing.balance, status: paymentStatus },
      },
    }
  } catch (e) {
    // Roll back by deleting the customer; CASCADE cleans up everything that was inserted.
    await db.from('customers').delete().eq('cid', cid)
    const msg = e instanceof Error ? e.message : 'Synthetic insert failed'
    return { ok: false, error: msg, status: 500 }
  }
}

export function validatePatchInput(patch: Partial<CreateCustomerInput>): string | null {
  if (patch.email !== undefined && !EMAIL_RE.test(patch.email)) return 'Invalid email address'
  if (patch.phone !== undefined && !PHONE_E164.test(patch.phone)) return 'Phone must be in E.164 format (e.g. +14155551234)'
  if (patch.first_name !== undefined && !patch.first_name.trim()) return 'First name cannot be empty'
  if (patch.last_name !== undefined && !patch.last_name.trim()) return 'Last name cannot be empty'
  return null
}
