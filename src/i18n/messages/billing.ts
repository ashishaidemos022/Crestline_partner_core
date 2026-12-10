import type { Messages } from '../types'

export const en = {
  kpi: {
    arOutstanding: 'AR Outstanding',
    pastDueBalance: 'Past-Due Balance',
    autopayCoverage: 'Autopay Coverage',
  },
  searchPlaceholder: 'Search customer…',
  allStatuses: 'All statuses',
  status: {
    current: 'Current',
    past_due: 'Past due',
    payment_pending: 'Payment pending',
  },
  allCadences: 'All cadences',
  cadence: {
    monthly: 'Monthly',
    quarterly: 'Quarterly',
    semi_annual: 'Semi-annual',
    annual: 'Annual',
  },
  anyAutopay: 'Any autopay',
  autopayOn: 'Autopay on',
  autopayOff: 'Autopay off',
  columns: {
    customer: 'Customer',
    balance: 'Balance',
    status: 'Status',
    cadence: 'Cadence',
    due: 'Due',
    auto: 'Auto',
    epay: 'ePay',
  },
  daysLate: '{n}d late',
  empty: 'No matching accounts.',
}

export const es: Messages<typeof en> = {
  kpi: {
    arOutstanding: 'Cuentas por cobrar',
    pastDueBalance: 'Saldo vencido',
    autopayCoverage: 'Cobertura de pago automático',
  },
  searchPlaceholder: 'Buscar cliente…',
  allStatuses: 'Todos los estados',
  status: {
    current: 'Al día',
    past_due: 'Vencido',
    payment_pending: 'Pago pendiente',
  },
  allCadences: 'Todas las frecuencias',
  cadence: {
    monthly: 'Mensual',
    quarterly: 'Trimestral',
    semi_annual: 'Semestral',
    annual: 'Anual',
  },
  anyAutopay: 'Cualquier pago automático',
  autopayOn: 'Pago automático activo',
  autopayOff: 'Pago automático inactivo',
  columns: {
    customer: 'Cliente',
    balance: 'Saldo',
    status: 'Estado',
    cadence: 'Frecuencia',
    due: 'Vence',
    auto: 'Auto',
    epay: 'ePago',
  },
  daysLate: '{n} d de atraso',
  empty: 'Ninguna cuenta coincide.',
}
