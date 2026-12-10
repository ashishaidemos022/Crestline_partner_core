import 'server-only'
import { NextResponse } from 'next/server'
import { requireSession } from '../session'
import { DataError } from './queries'
import type { SessionAgent } from '../agent-types'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: string) => UUID_RE.test(v)

/** Wrap a read: require a signed-in agent, run it, return JSON (404 if it
 *  returns null). Never cached. */
export async function readRoute<T>(load: (agent: SessionAgent) => Promise<T>): Promise<NextResponse> {
  const auth = await requireSession()
  if (!auth.ok) return auth.response
  try {
    const data = await load(auth.agent)
    if (data === null) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('data route error:', e)
    const message = e instanceof DataError ? 'Database error' : 'Internal error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
