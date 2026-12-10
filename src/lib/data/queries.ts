// All reads of customer data. Server-only: called from /api/data/* route
// handlers after requireSession(). Each function returns the same shape the
// screens used to get from their direct Supabase queries.
//
// Multi-tenant (next step): every function here will take the session's
// tenant and filter by it, so this is the single place to change.
import 'server-only'
import { supabaseAdmin } from '../supabase-server'

/** Raised when Supabase returns an error; route handlers turn it into a 500. */
export class DataError extends Error {}

function rows<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new DataError(res.error.message)
  return res.data as T
}

/** Columns the workbench shows. demo_otp is deliberately excluded. */
const CUSTOMER_COLS = 'cid, phone, email, first_name, last_name, mailing_address, source, created_at, updated_at'

export async function getBookOverview() {
  const [policies, claims, billing, customers] = await Promise.all([
    supabaseAdmin.from('policies').select('*'),
    supabaseAdmin
      .from('claims')
      .select('*, customer:customers(cid, first_name, last_name)')
      .order('loss_date', { ascending: false }),
    supabaseAdmin
      .from('billing_accounts')
      .select('*, customer:customers(cid, first_name, last_name, mailing_address)')
      .order('due_date'),
    supabaseAdmin.from('customers').select(CUSTOMER_COLS),
  ])
  return {
    policies: rows(policies) ?? [],
    claims: rows(claims) ?? [],
    billing: rows(billing) ?? [],
    customers: rows(customers) ?? [],
  }
}

export async function listCustomers() {
  const res = await supabaseAdmin.from('customers').select(`
    ${CUSTOMER_COLS},
    policies(id, type, status),
    claims(id, status),
    billing_accounts(id, status, balance)
  `)
  return rows(res) ?? []
}

export async function getCustomer(cid: string) {
  const res = await supabaseAdmin.from('customers').select(CUSTOMER_COLS).eq('cid', cid).maybeSingle()
  return rows(res)
}

export async function getCustomer360(cid: string) {
  const [c, p, cl, b, pm, ae] = await Promise.all([
    supabaseAdmin.from('customers').select(CUSTOMER_COLS).eq('cid', cid).maybeSingle(),
    supabaseAdmin
      .from('policies')
      .select('*, vehicles(*), drivers(*)')
      .eq('customer_id', cid)
      // Vehicles/drivers are soft-deleted by the AI Agent (status -> 'inactive'),
      // never hard-deleted. Filter the embedded rows so removed ones don't render.
      // Parent policy rows are preserved even when no active children match.
      .eq('vehicles.status', 'active')
      .eq('drivers.status', 'active'),
    supabaseAdmin.from('claims').select('*').eq('customer_id', cid).order('loss_date', { ascending: false }),
    supabaseAdmin.from('billing_accounts').select('*, payments(*)').eq('customer_id', cid).maybeSingle(),
    supabaseAdmin
      .from('payment_methods')
      .select('*')
      .eq('customer_id', cid)
      .order('is_default', { ascending: false }),
    supabaseAdmin
      .from('auth_events')
      .select('*')
      .eq('customer_id', cid)
      .order('created_at', { ascending: false })
      .limit(50),
  ])

  const customer = rows(c) as { email?: string | null } | null
  if (!customer) return null

  const quotes = customer.email
    ? rows(await supabaseAdmin.from('quotes').select('*').eq('contact_email', customer.email)) ?? []
    : []

  const billingAccount = rows(b) as { payments?: { created_at?: string | null }[] } | null
  if (billingAccount?.payments) {
    billingAccount.payments = [...billingAccount.payments].sort((a, z) =>
      (z.created_at ?? '').localeCompare(a.created_at ?? ''),
    )
  }

  return {
    customer,
    policies: rows(p) ?? [],
    claims: rows(cl) ?? [],
    billingAccount,
    paymentMethods: rows(pm) ?? [],
    authEvents: rows(ae) ?? [],
    quotes,
  }
}

export async function listPolicies() {
  const res = await supabaseAdmin
    .from('policies')
    .select('*, customer:customers(cid, first_name, last_name, mailing_address)')
    .order('expiration_date')
  return rows(res) ?? []
}

export async function listClaims() {
  const res = await supabaseAdmin
    .from('claims')
    .select(`
      *,
      customer:customers(cid, first_name, last_name),
      policy:policies(id, policy_number, type),
      vehicle:vehicles(id, year, make, model, trim, vin)
    `)
    .order('loss_date', { ascending: false })
  return rows(res) ?? []
}

export async function listBillingAccounts() {
  const res = await supabaseAdmin
    .from('billing_accounts')
    .select('*, customer:customers(cid, first_name, last_name, mailing_address), payments(*)')
    .order('due_date')
  return rows(res) ?? []
}

export async function listQuotes() {
  const res = await supabaseAdmin.from('quotes').select('*').order('created_at', { ascending: false })
  return rows(res) ?? []
}

export async function listAuthEvents() {
  const res = await supabaseAdmin
    .from('auth_events')
    .select('*, customer:customers(cid, first_name, last_name)')
    .order('created_at', { ascending: false })
    .limit(500)
  return rows(res) ?? []
}
