// MCP endpoint for partners' own AI agents (Streamable HTTP, stateless).
//
//   URL:    https://<deployment>/api/mcp          one MCP tool per operation
//           https://<deployment>/api/mcp/single   one dispatcher tool (Talkdesk); see src/lib/mcp/server.ts
//   Header: Authorization: Bearer crk_...   (one key per tenant; npm run mcp:key-create)
//
// The key decides the tenant. Tools run server-side with the app's Supabase
// key and read only that tenant's rows (src/lib/mcp/tools.ts). The partner
// never gets a Supabase key. This route is outside the session middleware
// (no cookie); the API key is its only way in.
import { mcpHandler } from '@/lib/mcp/handler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const handle = mcpHandler('tools')
export { handle as GET, handle as POST, handle as DELETE }
