'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, type Locale } from './config'
import { translate, translateMaybe, type TFn } from './dictionaries'
import { setFormatLocale } from '../lib/format'

type I18nValue = {
  locale: Locale
  /** Switch the UI language now (writes the cookie; does not save the profile). */
  setLocale: (l: Locale) => void
  t: TFn
  /** Translate a dynamic key if it exists, else return fallback. */
  tMaybe: (key: string, fallback: string) => string
}

const I18nContext = createContext<I18nValue | null>(null)

export function writeLocaleCookie(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; samesite=lax`
}

export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale)

  // If the server-rendered locale changes (e.g. router.refresh() after login
  // set the cookie from the saved profile), follow it.
  const [prevInitial, setPrevInitial] = useState<Locale>(initialLocale)
  if (initialLocale !== prevInitial) {
    setPrevInitial(initialLocale)
    setLocaleState(initialLocale)
  }

  // Set synchronously so fmtDate/fmtRel in this render already use the locale.
  setFormatLocale(locale)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const setLocale = useCallback((l: Locale) => {
    writeLocaleCookie(l)
    setLocaleState(l)
  }, [])

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
      tMaybe: (key, fallback) => translateMaybe(locale, key, fallback),
    }),
    [locale, setLocale],
  )

  // key={locale} remounts the tree on a language switch so components that
  // only use the fmt* helpers (no useT) re-render in the new language too.
  return (
    <I18nContext.Provider value={value}>
      <div key={locale} style={{ display: 'contents' }}>
        {children}
      </div>
    </I18nContext.Provider>
  )
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>')
  return ctx
}

/** Shorthand: const t = useT(); t('nav.customers') */
export function useT(): TFn {
  return useI18n().t
}
