// Shared request handler for the MCP routes (see src/app/api/mcp/route.ts).
import 'server-only'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { resolveApiKey } from './api-keys'
import { buildMcpServer, type McpMode } from './server'

function unauthorized() {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Missing, invalid or revoked API key' }, id: null }),
    {
      status: 401,
      headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="crestline-mcp"' },
    },
  )
}

export function mcpHandler(mode: McpMode) {
  return (req: Request) => handle(req, mode)
}

async function handle(req: Request, mode: McpMode): Promise<Response> {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '')
  const key = match ? await resolveApiKey(match[1]) : null
  if (!key) return unauthorized()

  // A fresh server per request, bound to this key's tenant. Stateless: no
  // session ids, plain JSON responses (no SSE stream).
  const server = buildMcpServer(key, mode)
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
