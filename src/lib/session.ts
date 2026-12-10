import 'server-only'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { verifySession, SESSION_COOKIE } from './auth'
import type { SessionAgent } from './agent-types'

/** For API route handlers: the signed-in agent, or a 401/403 response to return. */
export async function requireSession(): Promise<
  { ok: true; agent: SessionAgent } | { ok: false; response: NextResponse }
> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) }
  }
  const agent = await verifySession(token)
  if (!agent) {
    return { ok: false, response: NextResponse.json({ error: 'Session expired' }, { status: 401 }) }
  }
  if (agent.must_change_password) {
    return { ok: false, response: NextResponse.json({ error: 'Password change required' }, { status: 403 }) }
  }
  return { ok: true, agent }
}
