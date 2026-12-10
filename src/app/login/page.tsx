'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Lock, Mail, ArrowRight } from 'lucide-react'
import { useI18n } from '@/i18n/I18nProvider'
import type { TKey } from '@/i18n/dictionaries'
import { LOCALES, LOCALE_NATIVE_NAMES, isLocale } from '@/i18n/config'

const SERVER_ERRORS: Record<string, TKey> = {
  'Invalid credentials': 'auth.serverErrors.invalidCredentials',
  'Email and password required': 'auth.serverErrors.emailPasswordRequired',
  'Internal error': 'auth.serverErrors.internal',
}

export default function LoginPage() {
  const router = useRouter()
  const { t, locale, setLocale } = useI18n()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      })
      if (res.ok) {
        const body = await res.json().catch(() => ({}))
        if (isLocale(body.preferred_language)) setLocale(body.preferred_language)
        router.push('/')
        router.refresh()
      } else {
        const body = await res.json().catch(() => ({}))
        const key = body.error ? SERVER_ERRORS[body.error] : undefined
        setError(key ? t(key) : (body.error ?? t('auth.login.failed')))
        setLoading(false)
      }
    } catch {
      setError(t('common.errors.network'))
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 420,
          padding: 36,
          position: 'relative',
        }}
      >
        <div
          role="group"
          aria-label={t('auth.login.languageLabel')}
          style={{ position: 'absolute', top: 14, right: 14, display: 'flex', gap: 4 }}
        >
          {LOCALES.map((l) => {
            const selected = locale === l
            return (
              <button
                key={l}
                type="button"
                lang={l}
                aria-pressed={selected}
                onClick={() => setLocale(l)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-2)'}`,
                  background: selected ? 'rgba(182, 84, 51, 0.10)' : 'transparent',
                  color: selected ? 'var(--accent-deep)' : 'var(--text-dim)',
                  fontSize: 11,
                  fontWeight: selected ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                {LOCALE_NATIVE_NAMES[l]}
              </button>
            )
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 28 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #b65433, #8f381f)',
              display: 'grid',
              placeItems: 'center',
              fontFamily: 'var(--font-display)',
              color: '#fff',
              fontSize: 26,
              fontWeight: 500,
              boxShadow: '0 10px 22px rgba(182, 84, 51, 0.32)',
            }}
          >
            C
          </div>
          <div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 28,
                letterSpacing: '-0.01em',
                lineHeight: 1,
                color: 'var(--ink)',
              }}
            >
              Crestline
            </div>
            <div
              style={{
                fontSize: 11,
                color: 'var(--accent-deep)',
                letterSpacing: '0.18em',
                textTransform: 'uppercase',
                fontWeight: 700,
                marginTop: 4,
              }}
            >
              {t('auth.login.tagline')}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field
            icon={<Mail size={14} />}
            label={t('auth.login.email')}
            type="email"
            value={email}
            onChange={setEmail}
            autoFocus
            required
          />
          <Field
            icon={<Lock size={14} />}
            label={t('auth.login.password')}
            type="password"
            value={password}
            onChange={setPassword}
            required
          />

          {error && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'rgba(165, 63, 43, 0.10)',
                border: '1px solid rgba(165, 63, 43, 0.35)',
                color: '#8f381f',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !email || !password}
            style={{
              marginTop: 6,
              padding: '12px 16px',
              borderRadius: 10,
              border: 0,
              background: loading
                ? 'var(--surface-2)'
                : 'linear-gradient(135deg, var(--accent), #cf7746)',
              color: loading ? 'var(--text-dim)' : '#fff',
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              cursor: loading ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: loading ? 'none' : '0 10px 24px rgba(182, 84, 51, 0.28)',
              transition: 'all 150ms',
            }}
          >
            {loading ? t('auth.login.signingIn') : (
              <>
                {t('auth.login.signIn')} <ArrowRight size={14} />
              </>
            )}
          </button>
        </form>

        <div
          style={{
            marginTop: 24,
            paddingTop: 16,
            borderTop: '1px solid var(--border)',
            fontSize: 11,
            color: 'var(--text-muted)',
            letterSpacing: '0.04em',
            textAlign: 'center',
          }}
        >
          {t('auth.login.footer')}
        </div>
      </div>
    </div>
  )
}

function Field({
  icon,
  label,
  type,
  value,
  onChange,
  autoFocus,
  required,
}: {
  icon: React.ReactNode
  label: string
  type: string
  value: string
  onChange: (v: string) => void
  autoFocus?: boolean
  required?: boolean
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span
        style={{
          fontSize: 10,
          letterSpacing: '0.14em',
          color: 'var(--text-dim)',
          textTransform: 'uppercase',
          fontWeight: 700,
        }}
      >
        {label}
      </span>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          background: 'var(--surface-2)',
          border: '1px solid var(--border-2)',
          borderRadius: 10,
          padding: '10px 14px',
          color: 'var(--text-dim)',
        }}
      >
        {icon}
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoFocus={autoFocus}
          required={required}
          autoComplete={type === 'password' ? 'current-password' : 'email'}
          style={{
            flex: 1,
            background: 'transparent',
            border: 0,
            outline: 'none',
            color: 'var(--text)',
            fontSize: 14,
            fontFamily: 'var(--font-body)',
          }}
        />
      </div>
    </label>
  )
}
