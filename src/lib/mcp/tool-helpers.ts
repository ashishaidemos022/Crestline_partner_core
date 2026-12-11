import 'server-only'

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
