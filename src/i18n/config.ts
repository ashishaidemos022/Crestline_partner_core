export const LOCALES = ['en', 'es'] as const
export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en'

/** Non-HttpOnly cookie holding the UI language. Not a secret; the agent's
 *  saved preference lives in agents.preferred_language and is copied into
 *  this cookie at login and whenever the profile is saved. */
export const LOCALE_COOKIE = 'crestline_lang'
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60

/** Each language's name in its own language (used in pickers). */
export const LOCALE_NATIVE_NAMES: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
}

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as readonly string[]).includes(v)
}

export function toLocale(v: unknown): Locale {
  return isLocale(v) ? v : DEFAULT_LOCALE
}
