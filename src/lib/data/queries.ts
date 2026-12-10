// All reads of customer data. Server-only: called from /api/data/* route
// handlers after requireSession().
//
// TENANT ISOLATION: every function takes the session's tenantId and filters
// the root table by it. Embedded child rows (policies → vehicles, etc.) are
// guaranteed to be in the same tenant by the composite foreign keys
// (migration 20261211000000_multi_tenant.sql), so filtering the root is
// sufficient; child queries keyed by a customer also filter by tenant.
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

export async function getBookOverview(tenantId: string) {
  const [policies, claims, billing, customers] = await Promise.all([
    supabaseAdmin.from('policies').select('*').eq('tenant_id', tenantId),
    supabaseAdmin
      .from('claims')
      .select('*, customer:customers(cid, first_name, last_name)')
      .eq('tenant_id', tenantId)
      .order('loss_date', { ascending: false }),
    supabaseAdmin
      .from('billing_accounts')
      .select('*, customer:customers(cid, first_name, last_name, mailing_address)')
      .eq('tenant_id', tenantId)
      .order('due_date'),
    supabaseAdmin.from('customers').select(CUSTOMER_COLS).eq('tenant_id', tenantId),
  ])
  return {
    policies: rows(policies) ?? [],
    claims: rows(claims) ?? [],
    billing: rows(billing) ?? [],
    customers: rows(customers) ?? [],
  }
}

export async function listCustomers(tenantId: string) {
  const res = await supabaseAdmin
    .from('customers')
    .select(`
      ${CUSTOMER_COLS},
      policies(id, type, status),
      claims(id, status),
      billing_accounts(id, status, balance)
    `)
    .eq('tenant_id', tenantId)
  return rows(res) ?? []
}

export async function getCustomer(tenantId: string, cid: string) {
  const res = await supabaseAdmin
    .from('customers')
    .select(CUSTOMER_COLS)
    .eq('cid', cid)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return rows(res)
}

export async function getCustomer360(tenantId: string, cid: string) {
  // Ownership check first: nothing else is read unless the customer is in this tenant.
  const customer = await getCustomer(tenantId, cid)
  if (!customer) return null

  const [p, cl, b, pm, ae] = await Promise.all([
    supabaseAdmin
      .from('policies')
      .select('*, vehicles(*), drivers(*)')
      .eq('customer_id', cid)
      .eq('tenant_id', tenantId)
      // Vehicles/drivers are soft-deleted by the AI Agent (status -> 'inactive'),
      // never hard-deleted. Filter the embedded rows so removed ones don't render.
      // Parent policy rows are preserved even when no active children match.
      .eq('vehicles.status', 'active')
      .eq('drivers.status', 'active'),
    supabaseAdmin
      .from('claims')
      .select('*')
      .eq('customer_id', cid)
      .eq('tenant_id', tenantId)
      .order('loss_date', { ascending: false }),
    supabaseAdmin
      .from('billing_accounts')
      .select('*, payments(*)')
      .eq('customer_id', cid)
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    supabaseAdmin
      .from('payment_methods')
      .select('*')
      .eq('customer_id', cid)
      .eq('tenant_id', tenantId)
      .order('is_default', { ascending: false }),
    supabaseAdmin
      .from('auth_events')
      .select('*')
      .eq('customer_id', cid)
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50),
  ])

  const email = (customer as { email?: string | null }).email
  const quotes = email
    ? rows(
        await supabaseAdmin.from('quotes').select('*').eq('tenant_id', tenantId).eq('contact_email', email),
      ) ?? []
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

export async function listPolicies(tenantId: string) {
  const res = await supabaseAdmin
    .from('policies')
    .select('*, customer:customers(cid, first_name, last_name, mailing_address)')
    .eq('tenant_id', tenantId)
    .order('expiration_date')
  return rows(res) ?? []
}

export async function listClaims(tenantId: string) {
  const res = await supabaseAdmin
    .from('claims')
    .select(`
      *,
      customer:customers(cid, first_name, last_name),
      policy:policies(id, policy_number, type),
      vehicle:vehicles(id, year, make, model, trim, vin)
    `)
    .eq('tenant_id', tenantId)
    .order('loss_date', { ascending: false })
  return rows(res) ?? []
}

export async function listBillingAccounts(tenantId: string) {
  const res = await supabaseAdmin
    .from('billing_accounts')
    .select('*, customer:customers(cid, first_name, last_name, mailing_address), payments(*)')
    .eq('tenant_id', tenantId)
    .order('due_date')
  return rows(res) ?? []
}

export async function listQuotes(tenantId: string) {
  const res = await supabaseAdmin
    .from('quotes')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
  return rows(res) ?? []
}

export async function listAuthEvents(tenantId: string) {
  const res = await supabaseAdmin
    .from('auth_events')
    .select('*, customer:customers(cid, first_name, last_name)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(500)
  return rows(res) ?? []
}
