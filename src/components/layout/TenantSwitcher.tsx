'use client'

import { useEffect, useState } from 'react'
import { Building2 } from 'lucide-react'
import { getJSON } from '../../lib/api-client'
import type { SessionAgent, Tenant } from '../../lib/agent-types'
import { useT } from '../../i18n/I18nProvider'

/** Shows which tenant (partner) the agent is working in. Platform admins get
 *  a dropdown to switch; switching reloads the app so no screen keeps showing
 *  the previous tenant's data. */
export function TenantSwitcher({ agent }: { agent: SessionAgent }) {
  const t = useT()
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    if (!agent.is_platform_admin) return
    getJSON<{ tenants: Tenant[] }>('/api/tenants')
      .then((d) => setTenants(d.tenants))
      .catch(() => setTenants([]))
  }, [agent.is_platform_admin])

  async function switchTo(tenantId: string) {
    if (tenantId === agent.tenant_id) return
    setSwitching(true)
    const res = await fetch('/api/tenants/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenant_id: tenantId }),
    }).catch(() => null)
    if (res?.ok) {
      window.location.href = '/'
    } else {
      setSwitching(false)
    }
  }

  const chip: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '5px 10px',
    border: '1px solid var(--border-2)',
    borderRadius: 999,
    fontSize: 12,
    color: 'var(--ink)',
    background: 'rgba(255, 255, 255, 0.6)',
    fontWeight: 600,
  }

  if (!agent.is_platform_admin || tenants.length < 2) {
    return (
      <span style={chip} title={t('nav.tenant')}>
        <Building2 size={13} color="var(--accent-deep)" />
        {agent.tenant_name}
      </span>
    )
  }

  return (
    <label style={{ ...chip, cursor: switching ? 'wait' : 'pointer' }} title={t('nav.switchTenant')}>
      <Building2 size={13} color="var(--accent-deep)" />
      <select
        aria-label={t('nav.switchTenant')}
        value={agent.tenant_id}
        disabled={switching}
        onChange={(e) => switchTo(e.target.value)}
        style={{
          border: 0,
          background: 'transparent',
          font: 'inherit',
          color: 'inherit',
          fontWeight: 600,
          outline: 'none',
          cursor: 'inherit',
        }}
      >
        {tenants.map((tn) => (
          <option key={tn.id} value={tn.id}>
            {tn.name}
          </option>
        ))}
      </select>
    </label>
  )
}
