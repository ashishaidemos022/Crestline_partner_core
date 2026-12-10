'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Save, UserRound, KeyRound, Check } from 'lucide-react'
import { useI18n } from '../i18n/I18nProvider'
import { LOCALES, LOCALE_NATIVE_NAMES, type Locale } from '../i18n/config'
import type { AgentProfile } from '../lib/agent-types'

/** Fired after a successful save so the top bar can refresh the name. */
export const PROFILE_UPDATED_EVENT = 'crestline:profile-updated'

export function Profile() {
  const { t, locale, setLocale } = useI18n()
  const [profile, setProfile] = useState<AgentProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [fullName, setFullName] = useState('')
  const [language, setLanguage] = useState<Locale>(locale)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/profile')
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.ok && body.profile) {
          setProfile(body.profile)
          setFullName(body.profile.full_name)
          setLanguage(body.profile.preferred_language)
        } else {
          setError(t('profile.loadFailed'))
        }
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setError(t('common.errors.network'))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dirty = !!profile && (fullName.trim() !== profile.full_name || language !== profile.preferred_language)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    setError(null)
    if (!fullName.trim()) {
      setError(t('profile.nameRequired'))
      return
    }
    const patch: Record<string, string> = {}
    if (fullName.trim() !== profile.full_name) patch.full_name = fullName.trim()
    if (language !== profile.preferred_language) patch.preferred_language = language

    setSaving(true)
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error ?? t('common.errors.generic'))
        setSaving(false)
        return
      }
      const saved = body.profile as AgentProfile
      setProfile(saved)
      setSaving(false)
      window.dispatchEvent(new Event(PROFILE_UPDATED_EVENT))
      if (saved.preferred_language !== locale) {
        // Remounts the app in the new language (this page included).
        setLocale(saved.preferred_language)
        return
      }
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 2400)
    } catch {
      setError(t('common.errors.network'))
      setSaving(false)
    }
  }

  if (loading) {
    return <div style={{ padding: 40, color: 'var(--text-dim)' }}>{t('common.status.loading')}</div>
  }
  if (!profile) {
    return (
      <div className="card" style={{ padding: 22, maxWidth: 560 }}>
        <div style={errorStyle}>{error ?? t('profile.loadFailed')}</div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card" style={{ padding: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #b65433, #8f381f)',
              display: 'grid',
              placeItems: 'center',
              color: '#fff',
            }}
          >
            <UserRound size={20} />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, lineHeight: 1.05 }}>
              {t('profile.title')}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>{t('profile.subtitle')}</div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={sectionStyle}>{t('profile.account')}</div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>{t('profile.fullName')}</span>
            <div style={inputWrapStyle}>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                maxLength={120}
                style={inputStyle}
              />
            </div>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={labelStyle}>{t('profile.email')}</span>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13 }}>{profile.email}</div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('profile.emailHint')}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={labelStyle}>{t('profile.role')}</span>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{t(`common.roles.${profile.role}`)}</div>
            </div>
          </div>

          <div style={sectionStyle}>{t('profile.preferences')}</div>

          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <legend style={{ ...labelStyle, marginBottom: 8 }}>{t('profile.language')}</legend>
            <div role="radiogroup" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {LOCALES.map((l) => {
                const selected = language === l
                return (
                  <label
                    key={l}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '12px 14px',
                      borderRadius: 10,
                      cursor: 'pointer',
                      border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-2)'}`,
                      background: selected ? 'rgba(182, 84, 51, 0.08)' : 'var(--surface-2)',
                    }}
                  >
                    <input
                      type="radio"
                      name="preferred_language"
                      value={l}
                      checked={selected}
                      onChange={() => setLanguage(l)}
                      style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}
                    />
                    <span lang={l} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{LOCALE_NATIVE_NAMES[l]}</span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {l.toUpperCase()}
                      </span>
                    </span>
                    {selected && <Check size={16} color="var(--accent-deep)" />}
                  </label>
                )
              })}
            </div>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('profile.languageHint')}</span>
          </fieldset>

          {error && <div style={errorStyle}>{error}</div>}
          {savedFlash && <div style={successStyle}>{t('profile.saved')}</div>}

          <button
            type="submit"
            disabled={saving || !dirty}
            style={{
              marginTop: 4,
              padding: '12px 16px',
              borderRadius: 10,
              border: 0,
              background: saving || !dirty ? 'var(--surface-2)' : 'linear-gradient(135deg, var(--accent), #cf7746)',
              color: saving || !dirty ? 'var(--text-dim)' : '#fff',
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              cursor: saving ? 'wait' : !dirty ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <Save size={14} /> {saving ? t('common.actions.saving') : t('common.actions.saveChanges')}
          </button>
        </form>
      </div>

      <div className="card" style={{ padding: 22, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
        <div>
          <div style={sectionStyle}>{t('profile.security')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>{t('profile.changePasswordHint')}</div>
        </div>
        <Link
          href="/change-password"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '9px 14px',
            borderRadius: 10,
            border: '1px solid var(--border-2)',
            background: 'var(--surface-2)',
            color: 'var(--ink)',
            fontSize: 13,
            fontWeight: 600,
            textDecoration: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <KeyRound size={14} /> {t('nav.changePassword')}
        </Link>
      </div>
    </div>
  )
}

const sectionStyle: React.CSSProperties = {
  fontSize: 11,
  color: 'var(--accent-deep)',
  letterSpacing: '0.18em',
  textTransform: 'uppercase',
  fontWeight: 700,
}

const labelStyle: React.CSSProperties = {
  fontSize: 10,
  letterSpacing: '0.14em',
  color: 'var(--text-dim)',
  textTransform: 'uppercase',
  fontWeight: 700,
}

const inputWrapStyle: React.CSSProperties = {
  background: 'var(--surface-2)',
  border: '1px solid var(--border-2)',
  borderRadius: 10,
  padding: '10px 14px',
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'transparent',
  border: 0,
  outline: 'none',
  color: 'var(--text)',
  fontSize: 14,
  fontFamily: 'var(--font-body)',
}

const errorStyle: React.CSSProperties = {
  padding: '10px 12px',
  borderRadius: 8,
  background: 'rgba(165, 63, 43, 0.10)',
  border: '1px solid rgba(165, 63, 43, 0.35)',
  color: '#8f381f',
  fontSize: 12,
}

const successStyle: React.CSSProperties = {
  padding: '10px 12px',
  borderRadius: 8,
  background: 'rgba(23, 64, 59, 0.10)',
  border: '1px solid rgba(23, 64, 59, 0.35)',
  color: '#17403b',
  fontSize: 12,
}
