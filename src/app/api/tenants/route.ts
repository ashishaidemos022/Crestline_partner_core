import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/session'
import { supabaseAdmin } from '@/lib/supabase-server'

export const dynamic = 'force-dynamic'

/** Tenants the signed-in agent may work in: all of them for a platform admin,
 *  otherwise just their own. */
export async function GET() {
  const auth = await requireSession()
  if (!auth.ok) return auth.response

  let q = supabaseAdmin.from('tenants').select('id, slug, name').order('name')
  if (!auth.agent.is_platform_admin) q = q.eq('id', auth.agent.home_tenant_id)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: 'Database error' }, { status: 500 })

  return NextResponse.json({ tenants: data ?? [], current: auth.agent.tenant_id })
}
