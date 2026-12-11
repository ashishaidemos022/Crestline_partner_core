// Partner API keys for the MCP endpoint (/api/mcp).
//
// A key belongs to exactly one tenant (table tenant_api_keys, migration
// 20261213000000_tenant_api_keys.sql). Only its sha256 hash is stored; the
// tenant a request may see comes from the key's row, never from the request.
import 'server-only'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from '../supabase-server'

export const KEY_PREFIX = 'crk_'
const KEY_RE = /^crk_[A-Za-z0-9_-]{43}$/

export type ApiKeyContext = {
  keyId: string
  tenantId: string
  tenantSlug: string
  tenantName: string
  scopes: string[]
}

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex')

/** Look up a presented key. Returns null for a malformed, unknown or revoked key. */
export async function resolveApiKey(key: string): Promise<ApiKeyContext | null> {
  if (!KEY_RE.test(key)) return null

  const { data, error } = await supabaseAdmin
    .from('tenant_api_keys')
    .select('id, tenant_id, scopes, last_used_at, tenant:tenants(slug, name)')
    .eq('key_hash', hashApiKey(key))
    .is('revoked_at', null)
    .maybeSingle()
  if (error) {
    console.error('mcp key lookup failed:', error.message)
    return null
  }
  if (!data) return null
  const tenant = data.tenant as unknown as { slug: string; name: string } | null
  if (!tenant) return null

  // Record use, at most every 5 minutes per key. Awaited: an un-awaited
  // supabase-js builder never sends the request.
  const fiveMinAgo = Date.now() - 5 * 60_000
  if (!data.last_used_at || Date.parse(data.last_used_at) < fiveMinAgo) {
    const { error: uErr } = await supabaseAdmin
      .from('tenant_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', data.id)
    if (uErr) console.error('mcp key last_used_at update failed:', uErr.message)
  }

  return {
    keyId: data.id,
    tenantId: data.tenant_id,
    tenantSlug: tenant.slug,
    tenantName: tenant.name,
    scopes: data.scopes ?? [],
  }
}
