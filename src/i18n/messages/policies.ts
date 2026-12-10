import type { Messages } from '../types'

export const en = {
  searchPlaceholder: 'Policy # or customer…',
  allLobs: 'All LOBs',
  allStatuses: 'All statuses',
  lob: {
    auto: 'Auto',
    home: 'Home',
    umbrella: 'Umbrella',
  },
  status: {
    active: 'Active',
    pending: 'Pending',
    non_renew: 'Non-renewing',
    cancelled: 'Cancelled',
    lapsed: 'Lapsed',
  },
  anyExpiry: 'Any exp.',
  withinDays: '≤ {n}d',
  daysShort: '{n}d',
  stats: {
    inFilter: 'In Filter',
    totalPremium: 'Total Premium',
    renewals45: 'Renewals ≤ 45d',
  },
  columns: {
    policyNumber: 'Policy #',
    customer: 'Customer',
    lob: 'LOB',
    status: 'Status',
    effective: 'Effective',
    expires: 'Expires',
    premium: 'Premium',
  },
  empty: 'No policies match.',
}

export const es: Messages<typeof en> = {
  searchPlaceholder: 'N.º de póliza o cliente…',
  allLobs: 'Todos los ramos',
  allStatuses: 'Todos los estados',
  lob: {
    auto: 'Auto',
    home: 'Hogar',
    umbrella: 'Paraguas',
  },
  status: {
    active: 'Activa',
    pending: 'Pendiente',
    non_renew: 'Sin renovación',
    cancelled: 'Cancelada',
    lapsed: 'Vencida',
  },
  anyExpiry: 'Cualquier venc.',
  withinDays: '≤ {n} d',
  daysShort: '{n} d',
  stats: {
    inFilter: 'En el filtro',
    totalPremium: 'Prima total',
    renewals45: 'Renovaciones ≤ 45 d',
  },
  columns: {
    policyNumber: 'N.º de póliza',
    customer: 'Cliente',
    lob: 'Ramo',
    status: 'Estado',
    effective: 'Vigencia',
    expires: 'Vencimiento',
    premium: 'Prima',
  },
  empty: 'Ninguna póliza coincide.',
}
