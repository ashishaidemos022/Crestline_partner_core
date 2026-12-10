import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase-server'
import { verifySession, signSession, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/auth'
import type { AgentProfile, AgentRole } from '@/lib/agent-types'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, isLocale, toLocale } from '@/i18n/config'

type Row = {
  id: string
  email: string
  full_name: string
  role: AgentRole
  is_active: boolean
  preferred_language?: string | null
}

const toProfile = (r: Row): AgentProfile => ({
  id: r.id,
  email: r.email,
  full_name: r.full_name,
  role: r.role,
  preferred_language: toLocale(r.preferred_language),
})

async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  return token ? await verifySession(token) : null
}

export async function GET() {
  const session = await currentSession()
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { data, error } = await supabaseAdmin
    .from('agents')
    .select('*')
    .eq('id', session.id)
    .maybeSingle<Row>()

  if (error || !data || !data.is_active) {
    return NextResponse.json({ error: 'Account unavailable' }, { status: 404 })
  }
  return NextResponse.json({ profile: toProfile(data) })
}

/** Any signed-in agent may update their own name and language. Email, role
 *  and active status stay admin-only (/api/admin/agents/[id]). */
export async function PATCH(req: NextRequest) {
  const session = await currentSession()
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  let body: { full_name?: unknown; preferred_language?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const patch: Record<string, string> = {}
  if (body.full_name !== undefined) {
    const name = typeof body.full_name === 'string' ? body.full_name.trim() : ''
    if (!name) return NextResponse.json({ error: 'full_name cannot be empty' }, { status: 400 })
    if (name.length > 120) return NextResponse.json({ error: 'full_name is too long' }, { status: 400 })
    patch.full_name = name
  }
  if (body.preferred_language !== undefined) {
    if (!isLocale(body.preferred_language)) {
      return NextResponse.json({ error: "preferred_language must be 'en' or 'es'" }, { status: 400 })
    }
    patch.preferred_language = body.preferred_language
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'No editable fields provided' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('agents')
    .update(patch)
    .eq('id', session.id)
    .eq('is_active', true)
    .select('*')
    .maybeSingle<Row>()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Account unavailable' }, { status: 404 })

  const profile = toProfile(data)
  const response = NextResponse.json({ ok: true, profile })

  response.cookies.set(LOCALE_COOKIE, profile.preferred_language, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
  })

  // The session JWT carries full_name (shown in the top bar); re-sign it so
  // a rename shows up without signing out.
  if (patch.full_name && patch.full_name !== session.full_name) {
    const token = await signSession({ ...session, full_name: profile.full_name })
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_SECONDS,
    })
  }
  return response
}
