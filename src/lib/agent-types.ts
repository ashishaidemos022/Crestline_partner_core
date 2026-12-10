import type { Locale } from '../i18n/config'

export type AgentRole = 'csr' | 'supervisor' | 'admin'

export type Agent = {
  id: string
  email: string
  full_name: string
  role: AgentRole
  is_active: boolean
  must_change_password: boolean
  preferred_language: Locale
  tenant_id: string
  is_platform_admin: boolean
  last_login_at: string | null
  created_at: string
  updated_at: string
}

export type SessionAgent = {
  id: string
  email: string
  full_name: string
  role: AgentRole
  must_change_password: boolean
  /** Tenant the agent is currently working in. Every data query filters by it. */
  tenant_id: string
  tenant_name: string
  /** The agent's own tenant (agents.tenant_id). */
  home_tenant_id: string
  /** Can switch tenant_id to any tenant (Talkdesk staff). */
  is_platform_admin: boolean
}

export type Tenant = { id: string; slug: string; name: string }

/** What /api/profile returns and accepts. */
export type AgentProfile = {
  id: string
  email: string
  full_name: string
  role: AgentRole
  preferred_language: Locale
}
