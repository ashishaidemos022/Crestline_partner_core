import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session'
import { supabaseAdmin } from '@/lib/supabase-server'
import { signSession, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/auth'
import { isUuid } from '@/lib/data/route-helpers'

/** Platform admins only: change the tenant the session works in. */
export async function POST(req: NextRequest) {
  const auth = await requireSession()
  if (!auth.ok) return auth.response

  let body: { tenant_id?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const tenantId = typeof body.tenant_id === 'string' ? body.tenant_id : ''
  if (!isUuid(tenantId)) return NextResponse.json({ error: 'Invalid tenant' }, { status: 400 })

  // Re-check the flag in the database, not just the session, so a revoked
  // platform admin can't keep switching until their session expires.
  const { data: me } = await supabaseAdmin
    .from('agents')
    .select('is_platform_admin, is_active')
    .eq('id', auth.agent.id)
    .maybeSingle<{ is_platform_admin: boolean; is_active: boolean }>()
  if (!me?.is_active || !me.is_platform_admin) {
    return NextResponse.json({ error: 'Platform admin required' }, { status: 403 })
  }

  const { data: tenant } = await supabaseAdmin
    .from('tenants')
    .select('id, name')
    .eq('id', tenantId)
    .maybeSingle<{ id: string; name: string }>()
  if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 })

  const token = await signSession({ ...auth.agent, tenant_id: tenant.id, tenant_name: tenant.name })
  const response = NextResponse.json({ ok: true, tenant })
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  })
  return response
}
