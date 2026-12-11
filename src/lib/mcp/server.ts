// Builds the per-request MCP server for one API key, in one of two shapes:
//
//   'tools'  (/api/mcp)         one MCP tool per operation: find_customer,
//                               get_customer, ... For clients that handle many
//                               tools well (Claude, most agent frameworks).
//   'single' (/api/mcp/single)  ONE tool, crestline_action(action, params),
//                               like Supabase's execute_sql(query). For
//                               platforms that need a separate skill per tool
//                               and cap the number of tools (Talkdesk). The
//                               model names the operation in `action` and
//                               passes its parameters as a JSON string; the
//                               server validates them against that operation's
//                               schema and runs the same code as 'tools' mode.
//
// Both shapes run the exact same tool handlers, with the same tenant filter
// and the same read/write scope: a read-only key's action list has no write
// actions.
import 'server-only'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { ApiKeyContext } from './api-keys'
import { collectTools } from './tools'
import { fail, type ToolDef } from './tool-helpers'

export type McpMode = 'tools' | 'single'
export const DISPATCH_TOOL = 'crestline_action'

export function buildMcpServer(key: ApiKeyContext, mode: McpMode): McpServer {
  const defs = collectTools(key)
  const canWrite = defs.some((d) => d.write)
  const server = new McpServer(
    { name: 'crestline-insurance', version: '1.1.0' },
    {
      instructions:
        `Crestline Insurance customer data for ${key.tenantName}. ` +
        (mode === 'single'
          ? `Use the ${DISPATCH_TOOL} tool for everything: start with action find_customer to get a customer id (cid), ` +
            'then get_customer for policies, claims and billing. '
          : 'Start with find_customer to get a customer id (cid), then get_customer for policies, claims and billing. ') +
        (canWrite
          ? 'Write actions change real records: confirm every change with the customer first, and pass the cid from find_customer.'
          : 'This key is read-only.'),
    },
  )

  if (mode === 'tools') {
    for (const d of defs) {
      server.registerTool(
        d.name,
        { title: d.title, description: d.description, inputSchema: d.inputSchema, annotations: d.annotations },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        d.handler as any,
      )
    }
  } else {
    registerDispatcher(server, defs, canWrite)
  }
  return server
}

/** "cid, street, city, state?, zip, country?" for a tool's input shape. */
function paramList(shape: z.ZodRawShape): string {
  return Object.entries(shape)
    .map(([name, schema]) => {
      const s = schema as z.ZodType
      const optional = s.safeParse(undefined).success
      let inner = s
      while (inner instanceof z.ZodOptional || inner instanceof z.ZodNullable) inner = inner.unwrap() as z.ZodType
      const nested = inner instanceof z.ZodObject ? ` {${paramList(inner.shape)}}` : ''
      const choices = inner instanceof z.ZodEnum ? ` (${(inner.options as string[]).join('|')})` : ''
      return `${name}${optional ? '?' : ''}${choices}${nested}`
    })
    .join(', ')
}

function registerDispatcher(server: McpServer, defs: ToolDef[], canWrite: boolean) {
  const byName = new Map(defs.map((d) => [d.name, d]))
  const names = defs.map((d) => d.name) as [string, ...string[]]

  const catalogue = defs
    .map((d) => `- ${d.name}${d.write ? ' (WRITE)' : ''}: ${d.description}\n  params: {${paramList(d.inputSchema)}}`)
    .join('\n')

  server.registerTool(
    DISPATCH_TOOL,
    {
      title: 'Crestline action',
      description:
        'Run one Crestline Insurance action for this partner. Set `action` to an action name and `params` to a JSON ' +
        'object (as a string) with that action\'s parameters; "?" marks optional ones. ' +
        'Example: action="find_customer", params="{\\"phone\\":\\"+15125550101\\"}".\n\nActions:\n' +
        catalogue,
      inputSchema: {
        action: z.enum(names).describe('Which action to run'),
        params: z
          .preprocess(
            (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v),
            z.string().max(10_000),
          )
          .optional()
          .describe('JSON object with the action\'s parameters, e.g. {"cid":"..."}'),
      },
      annotations: { readOnlyHint: !canWrite, destructiveHint: canWrite, openWorldHint: false },
    },
    async ({ action, params }) => {
      const def = byName.get(action)
      if (!def) return fail(`Unknown action "${action}". Actions: ${names.join(', ')}`)

      let raw: unknown = {}
      if (params && params.trim()) {
        try {
          raw = JSON.parse(params)
        } catch {
          return fail(`params must be a JSON object. ${action} takes {${paramList(def.inputSchema)}}`)
        }
      }
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return fail(`params must be a JSON object. ${action} takes {${paramList(def.inputSchema)}}`)

      // Talkdesk agents call the customer id `customer_id` (their context variable).
      const p = { ...(raw as Record<string, unknown>) }
      if ('cid' in def.inputSchema && p.cid === undefined && p.customer_id !== undefined) {
        p.cid = p.customer_id
        delete p.customer_id
      }

      const parsed = z.object(def.inputSchema).strict().safeParse(p)
      if (!parsed.success)
        return fail(
          `Invalid params for ${action}: ${z.prettifyError(parsed.error)}\n${action} takes {${paramList(def.inputSchema)}}`,
        )
      return def.handler(parsed.data)
    },
  )
}
