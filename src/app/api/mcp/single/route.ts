// Single-tool MCP endpoint: one tool, crestline_action(action, params), for
// platforms that need a skill per tool and cap the tool count (Talkdesk).
// Same keys, tenant scoping and handlers as /api/mcp. See src/lib/mcp/server.ts.
import { mcpHandler } from '@/lib/mcp/handler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const handle = mcpHandler('single')
export { handle as GET, handle as POST, handle as DELETE }
