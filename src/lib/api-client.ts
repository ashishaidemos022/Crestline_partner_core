// Browser → our own /api routes. The browser never talks to Supabase.

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** GET JSON from one of our API routes. A 401 sends the user to /login. */
export async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' })
  if (res.status === 401) {
    window.location.href = '/login'
    throw new ApiError('Not authenticated', 401)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(body?.error ?? `Request failed (${res.status})`, res.status)
  return body as T
}
