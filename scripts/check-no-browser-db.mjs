#!/usr/bin/env node
// Build guard: the browser must never talk to the database.
// Fails (exit 1) if any file under src/:
//   - is a Client Component ('use client') and imports @supabase/* or the
//     server-only Supabase client, or
//   - references a NEXT_PUBLIC_SUPABASE_* env var (those get inlined into
//     browser bundles), or
//   - imports @supabase/* (other than `import type`) anywhere other than
//     src/lib/supabase-server.ts.
// Runs automatically before `next build` (npm "prebuild"), so a violation
// also fails the Vercel deploy.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SRC = join(ROOT, 'src')
const ALLOWED_SUPABASE_IMPORTER = 'src/lib/supabase-server.ts'

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) yield p
  }
}

const problems = []
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file)
  const src = readFileSync(file, 'utf8')
  const isClient = /^\s*['"]use client['"]/m.test(src.slice(0, 200))
  // `import type` is erased at compile time, so it can't reach the browser.
  const code = src.replace(/^\s*import\s+type\b[^\n]*$/gm, '')
  const importsSupabase = /from\s+['"]@supabase\//.test(code) || /require\(['"]@supabase\//.test(code)
  const importsServerClient = /from\s+['"][^'"]*supabase-server['"]/.test(src)

  if (/NEXT_PUBLIC_SUPABASE_/.test(src.replace(/\/\/.*$/gm, ''))) {
    if (rel !== ALLOWED_SUPABASE_IMPORTER) problems.push(`${rel}: references a NEXT_PUBLIC_SUPABASE_* variable`)
  }
  if (importsSupabase && rel !== ALLOWED_SUPABASE_IMPORTER) {
    problems.push(`${rel}: imports @supabase/* — only ${ALLOWED_SUPABASE_IMPORTER} may`)
  }
  if (isClient && importsServerClient) {
    problems.push(`${rel}: Client Component imports the server Supabase client`)
  }
}

if (problems.length) {
  console.error('\n✗ Browser → database access is not allowed. Go through an /api route instead.\n')
  for (const p of problems) console.error('  - ' + p)
  console.error('')
  process.exit(1)
}
console.log('✓ no browser → database access')
