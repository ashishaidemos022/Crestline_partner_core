import type { Locale } from './config'
import type { Paths } from './types'
import * as common from './messages/common'
import * as nav from './messages/nav'
import * as profile from './messages/profile'
import * as auth from './messages/auth'
import * as admin from './messages/admin'
import * as overview from './messages/overview'
import * as customers from './messages/customers'
import * as shared from './messages/shared'
import * as customer360 from './messages/customer360'
import * as policies from './messages/policies'
import * as claims from './messages/claims'
import * as billing from './messages/billing'
import * as quotes from './messages/quotes'
import * as activity from './messages/activity'

const namespaces = {
  common,
  nav,
  profile,
  auth,
  admin,
  overview,
  customers,
  shared,
  customer360,
  policies,
  claims,
  billing,
  quotes,
  activity,
}

type NS = typeof namespaces
type Dict = { [K in keyof NS]: NS[K]['en'] }

function build(locale: Locale): Dict {
  const out = {} as Record<string, unknown>
  for (const [name, mod] of Object.entries(namespaces)) out[name] = mod[locale]
  return out as Dict
}

const dictionaries: Record<Locale, Dict> = { en: build('en'), es: build('es') }

/** Every valid translation key, e.g. 'nav.customers'. */
export type TKey = Paths<Dict>
export type TVars = Record<string, string | number>
export type TFn = (key: TKey, vars?: TVars) => string

function lookup(dict: unknown, key: string): string | undefined {
  let node: unknown = dict
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in node) node = (node as Record<string, unknown>)[part]
    else return undefined
  }
  return typeof node === 'string' ? node : undefined
}

/** Look up a key in the locale, falling back to English, then the key itself.
 *  `{name}` placeholders are replaced from vars. */
export function translate(locale: Locale, key: TKey, vars?: TVars): string {
  const raw = lookup(dictionaries[locale], key) ?? lookup(dictionaries.en, key) ?? key
  if (!vars) return raw
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m))
}

/** For runtime strings (e.g. DB enum values) that may or may not have a key:
 *  returns the translation if `key` exists, otherwise `fallback`. */
export function translateMaybe(locale: Locale, key: string, fallback: string): string {
  return lookup(dictionaries[locale], key) ?? lookup(dictionaries.en, key) ?? fallback
}
