// MCP endpoint for partners' own AI agents (Streamable HTTP, stateless).
//
//   URL:    https://<deployment>/api/mcp
//   Header: Authorization: Bearer crk_...   (one key per tenant; npm run mcp:key-create)
//
// The key decides the tenant. Tools run server-side with the app's Supabase
// key and read only that tenant's rows (src/lib/mcp/tools.ts). The partner
// never gets a Supabase key. This route is outside the session middleware
// (no cookie); the API key is its only way in.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { resolveApiKey } from '@/lib/mcp/api-keys'
import { buildMcpServer } from '@/lib/mcp/tools'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function unauthorized() {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Missing, invalid or revoked API key' }, id: null }),
    {
      status: 401,
      headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="crestline-mcp"' },
    },
  )
}

async function handle(req: Request): Promise<Response> {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '')
  const key = match ? await resolveApiKey(match[1]) : null
  if (!key) return unauthorized()

  // A fresh server per request, bound to this key's tenant. Stateless: no
  // session ids, plain JSON responses (no SSE stream).
  const server = buildMcpServer(key)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(req)
  } finally {
    await server.close()
  }
}

export { handle as GET, handle as POST, handle as DELETE }
