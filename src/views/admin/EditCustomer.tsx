'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Save, ArrowLeft, Pencil } from 'lucide-react'
import { AdminGate } from './AdminGate'
import { supabase } from '../../lib/supabase'
import type { Customer } from '../../lib/types'
import { useT } from '../../i18n/I18nProvider'

export function EditCustomer() {
  return (
    <AdminGate>
      <EditCustomerInner />
    </AdminGate>
  )
}

function EditCustomerInner() {
  const router = useRouter()
  const t = useT()
  const { cid } = useParams<{ cid: string }>()
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [loadingInitial, setLoadingInitial] = useState(true)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)

  useEffect(() => {
    let cancelled = false
    supabase
      .from('customers')
      .select('cid, first_name, last_name, email, phone, source, mailing_address, created_at, updated_at')
      .eq('cid', cid)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        const c = data as Customer | null
        setCustomer(c)
        if (c) {
          setFirstName(c.first_name)
          setLastName(c.last_name)
          setEmail(c.email)
          setPhone(c.phone)
        }
        setLoadingInitial(false)
      })
    return () => {
      cancelled = true
    }
  }, [cid])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!customer) return
    setError(null)

    const patch: Record<string, string> = {}
    if (firstName !== customer.first_name) patch.first_name = firstName
    if (lastName !== customer.last_name) patch.last_name = lastName
    if (email !== customer.email) patch.email = email
    if (phone !== customer.phone) patch.phone = phone

    if (Object.keys(patch).length === 0) {
      setError(t('admin.customerForm.noChanges'))
      return
    }

    setSaving(true)
    try {
      const res = await fetch(`/api/admin/customers/${customer.cid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error ?? t('admin.customerForm.saveFailed'))
        setSaving(false)
        return
      }
      setCustomer({ ...customer, ...body.customer })
      setSavedFlash(true)
      setSaving(false)
      setTimeout(() => setSavedFlash(false), 2400)
    } catch {
      setError(t('common.errors.network'))
      setSaving(false)
    }
  }

  if (loadingInitial) {
    return <div style={{ padding: 40, color: 'var(--text-dim)' }}>{t('admin.customerForm.loading')}</div>
  }
  if (!customer) {
    return (
      <div className="card" style={{ padding: 22, maxWidth: 520 }}>
        <div style={{ fontFamily: 'var(--font-heading)', fontSize: 18 }}>{t('admin.customerForm.notFound')}</div>
        <div style={{ marginTop: 4, fontSize: 13, color: 'var(--text-dim)' }}>
          {t('admin.customerForm.notFoundBody')}
        </div>
        <button
          onClick={() => router.push('/customers')}
          style={{
            marginTop: 14,
            padding: '8px 12px',
            borderRadius: 8,
            border: '1px solid var(--border-2)',
            background: 'var(--surface-2)',
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          {t('admin.customerForm.backToCustomers')}
        </button>
      </div>
    )
  }

  const dirty =
    firstName !== customer.first_name ||
    lastName !== customer.last_name ||
    email !== customer.email ||
    phone !== customer.phone

  return (
    <div style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Link
        href={`/customers/${customer.cid}`}
        style={{
          display: 'inline-flex',
          gap: 6,
          alignItems: 'center',
          fontSize: 12,
          color: 'var(--text-dim)',
          textDecoration: 'none',
        }}
      >
        <ArrowLeft size={12} /> {t('admin.customerForm.backToCustomer')}
      </Link>

      <div className="card" style={{ padding: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #5a7ea1, #34546d)',
              display: 'grid',
              placeItems: 'center',
              color: '#fff',
            }}
          >
            <Pencil size={20} />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, lineHeight: 1.05 }}>
              {t('admin.customerForm.editTitle')}
            </div>
            <div style={{ fontSize: 11, color: 'var(--accent-deep)', letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 700, marginTop: 4 }}>
              {t('admin.customerForm.adminCid', { cid: customer.cid.slice(0, 8) })}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label={t('admin.customerForm.firstName')} value={firstName} onChange={setFirstName} required />
            <Field label={t('admin.customerForm.lastName')} value={lastName} onChange={setLastName} required />
          </div>
          <Field label={t('admin.customerForm.email')} type="email" value={email} onChange={setEmail} required />
          <Field label={t('admin.customerForm.phone')} value={phone} onChange={setPhone} required />

          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {t('admin.customerForm.syncNote')}
          </div>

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
          {savedFlash && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'rgba(23, 64, 59, 0.10)',
                border: '1px solid rgba(23, 64, 59, 0.35)',
                color: '#17403b',
                fontSize: 12,
              }}
            >
              {t('admin.customerForm.changesSaved')}
            </div>
          )}

          <button
            type="submit"
            disabled={saving || !dirty}
            style={{
              marginTop: 6,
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
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  required,
  type = 'text',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  required?: boolean
  type?: string
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 10, letterSpacing: '0.14em', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
        {label}
      </span>
      <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border-2)', borderRadius: 10, padding: '10px 14px' }}>
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          style={{
            width: '100%',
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
