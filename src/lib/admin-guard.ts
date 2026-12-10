import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { verifySession, SESSION_COOKIE } from './auth'
import type { SessionAgent } from './agent-types'
import { supabaseAdmin } from './supabase-server'

export async function requireAdmin(): Promise<
  { ok: true; agent: SessionAgent } | { ok: false; response: NextResponse }
> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE)?.value
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) }
  }
  const agent = await verifySession(token)
  if (!agent) {
    return { ok: false, response: NextResponse.json({ error: 'Session expired' }, { status: 401 }) }
  }
  if (agent.role !== 'admin') {
    return { ok: false, response: NextResponse.json({ error: 'Admin role required' }, { status: 403 }) }
  }
  return { ok: true, agent }
}

// ---------------------------------------------------------------------------
// Tenant checks for admin routes. Anything addressed by id must belong to the
// admin's current tenant; a miss is a 404 (don't reveal other tenants' ids).
// ---------------------------------------------------------------------------
type TargetAgent = { id: string; tenant_id: string; is_platform_admin: boolean; role: string }

export async function loadAgentInTenant(
  admin: SessionAgent,
  id: string,
): Promise<{ ok: true; target: TargetAgent } | { ok: false; response: NextResponse }> {
  const { data } = await supabaseAdmin
    .from('agents')
    .select('id, tenant_id, is_platform_admin, role')
    .eq('id', id)
    .eq('tenant_id', admin.tenant_id)
    .maybeSingle<TargetAgent>()
  if (!data) {
    return { ok: false, response: NextResponse.json({ error: 'Agent not found' }, { status: 404 }) }
  }
  if (data.is_platform_admin && !admin.is_platform_admin) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Only a platform admin can change a platform admin' }, { status: 403 }),
    }
  }
  return { ok: true, target: data }
}

export async function customerInTenant(admin: SessionAgent, cid: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from('customers')
    .select('cid')
    .eq('cid', cid)
    .eq('tenant_id', admin.tenant_id)
    .maybeSingle()
  return Boolean(data)
}
