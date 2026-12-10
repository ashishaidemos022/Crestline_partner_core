import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-server'
import { verifyPassword } from '@/lib/auth-server'
import { signSession, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/auth'
import type { AgentRole } from '@/lib/agent-types'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, toLocale } from '@/i18n/config'

type AgentRow = {
  id: string
  email: string
  full_name: string
  role: AgentRole
  is_active: boolean
  must_change_password: boolean
  password_hash: string
  preferred_language?: string | null
  tenant_id?: string | null
  is_platform_admin?: boolean | null
}

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json()

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password required' }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from('agents')
      // '*' rather than a column list so login keeps working on a database
      // that has not yet had the preferred_language migration applied.
      .select('*')
      .eq('email', String(email).toLowerCase())
      .eq('is_active', true)
      .maybeSingle<AgentRow>()

    if (error || !data) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 })
    }

    const valid = await verifyPassword(password, data.password_hash)
    if (!valid) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 })
    }

    // supabase-js queries only run when awaited; a bare `void` never sent this.
    const { error: loginAtErr } = await supabaseAdmin
      .from('agents')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', data.id)
    if (loginAtErr) console.error('login: could not record last_login_at', loginAtErr.message)

    if (!data.tenant_id) {
      console.error('login: agent has no tenant_id (multi-tenant migration not applied?)', data.id)
      return NextResponse.json({ error: 'Account is not set up for sign-in' }, { status: 500 })
    }
    const { data: tenant } = await supabaseAdmin
      .from('tenants')
      .select('name')
      .eq('id', data.tenant_id)
      .maybeSingle<{ name: string }>()

    const token = await signSession({
      id: data.id,
      email: data.email,
      full_name: data.full_name,
      role: data.role,
      must_change_password: data.must_change_password,
      tenant_id: data.tenant_id,
      tenant_name: tenant?.name ?? '',
      home_tenant_id: data.tenant_id,
      is_platform_admin: data.is_platform_admin === true,
    })

    const locale = toLocale(data.preferred_language)
    const response = NextResponse.json({
      ok: true,
      must_change_password: data.must_change_password,
      preferred_language: locale,
    })
    response.cookies.set(LOCALE_COOKIE, locale, {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    })
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_SECONDS,
    })
    return response
  } catch (e) {
    console.error('login error:', e)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
