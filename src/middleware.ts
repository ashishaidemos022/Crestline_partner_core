import { NextRequest, NextResponse } from 'next/server'
import { verifySession, SESSION_COOKIE } from '@/lib/auth'

export async function middleware(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value

  if (!token) return deny(req, 'Not authenticated')

  const agent = await verifySession(token)
  if (!agent) return deny(req, 'Session expired')

  if (agent.must_change_password && req.nextUrl.pathname !== '/change-password') {
    if (isApi(req)) {
      return NextResponse.json({ error: 'Password change required' }, { status: 403 })
    }
    return NextResponse.redirect(new URL('/change-password', req.url))
  }

  return NextResponse.next()
}

const isApi = (req: NextRequest) => req.nextUrl.pathname.startsWith('/api/')

// Pages redirect to the login screen; API calls get a JSON 401 the client can
// act on (instead of a redirect to an HTML page).
function deny(req: NextRequest, error: string) {
  if (isApi(req)) return NextResponse.json({ error }, { status: 401 })
  return NextResponse.redirect(new URL('/login', req.url))
}

export const config = {
  matcher: [
    // api/mcp has no session cookie: it authenticates with a partner API key (src/app/api/mcp/route.ts).
    '/((?!login|api/auth|api/mcp|_next/static|_next/image|favicon.ico|fonts|.*\\.(?:svg|png|jpg|jpeg|gif|ico|webp|css|js)).*)',
  ],
}
