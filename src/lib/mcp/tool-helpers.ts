import 'server-only'
import type { z } from 'zod'

export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }

export const ok = (data: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })
export const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })
export const notFound = (what: string) => fail(`${what} not found.`)

/** Run a tool body; never pass database error text to the caller. */
export async function safely(name: string, body: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await body()
  } catch (e) {
    console.error(`mcp tool ${name} failed:`, e)
    return fail('Internal error. Try again later.')
  }
}

/** Unwrap a supabase-js result, throwing on error. */
export function check<T>(res: { data: unknown; error: { message: string } | null }): T | null {
  if (res.error) throw new Error(res.error.message)
  return (res.data as T) ?? null
}

export type ToolAnnotations = {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export type ToolDef = {
  name: string
  title: string
  description: string
  inputSchema: z.ZodRawShape
  annotations: ToolAnnotations
  handler: (args: any) => Promise<ToolResult> // eslint-disable-line @typescript-eslint/no-explicit-any
  write: boolean
}

/** Collects tool definitions with the same call shape as McpServer.registerTool,
 *  so they can be exposed as separate MCP tools or behind one dispatcher. */
export class ToolCollector {
  readonly defs: ToolDef[] = []
  registerTool<S extends z.ZodRawShape>(
    name: string,
    config: { title: string; description: string; inputSchema: S; annotations: ToolAnnotations },
    handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>,
  ) {
    this.defs.push({ name, ...config, handler, write: config.annotations.readOnlyHint === false })
  }
}
