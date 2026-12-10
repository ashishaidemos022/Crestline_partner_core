// Server-only: importing this from a Client Component fails the build.
// The browser never talks to Supabase; it calls our /api routes, which
// check the session and then use this client.
import 'server-only'
import { createClient } from '@supabase/supabase-js'

// SUPABASE_URL is preferred; NEXT_PUBLIC_SUPABASE_URL is still read so
// existing deployments keep working until their env vars are renamed.
const SUPABASE_URL = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL)!
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

export const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
