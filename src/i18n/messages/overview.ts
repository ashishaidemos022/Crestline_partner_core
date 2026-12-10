import type { Messages } from '../types'

export const en = {
  kpi: {
    inForce: 'In-Force Policies',
    inForceHint: '{n} total on book',
    writtenPremium: 'Written Premium',
    writtenPremiumHint: 'Across {n} active policies',
    openClaims: 'Open Claims',
    openClaimsHint: '{total} total · {closed} closed',
    pastDue: 'Past-Due Accounts',
    pastDueHint: '{amount} delinquent',
  },
  premiumMix: {
    eyebrow: 'Premium mix',
    title: 'Written Premium by LOB',
  },
  footprint: {
    eyebrow: 'Footprint',
    title: 'Policies by State',
    note: '5-state P&C footprint: TX · CO · FL · WA · AZ',
  },
  pipeline: {
    title: 'Claims Pipeline',
  },
  fnol: {
    title: 'Recent FNOL',
    empty: 'No claims on book.',
  },
  delinquency: {
    title: 'Delinquency Watchlist',
    daysLate: '{n}d late',
    dueToday: 'due today',
    empty: 'No past-due accounts. 🎉',
  },
  viewAll: 'View all →',
  lastSync: 'Last sync {time}',
}

export const es: Messages<typeof en> = {
  kpi: {
    inForce: 'Pólizas vigentes',
    inForceHint: '{n} en total en cartera',
    writtenPremium: 'Prima emitida',
    writtenPremiumHint: 'En {n} pólizas activas',
    openClaims: 'Siniestros abiertos',
    openClaimsHint: '{total} en total · {closed} cerrados',
    pastDue: 'Cuentas atrasadas',
    pastDueHint: '{amount} en mora',
  },
  premiumMix: {
    eyebrow: 'Composición de primas',
    title: 'Prima emitida por línea de negocio',
  },
  footprint: {
    eyebrow: 'Presencia',
    title: 'Pólizas por estado',
    note: 'Presencia de daños y responsabilidad en 5 estados: TX · CO · FL · WA · AZ',
  },
  pipeline: {
    title: 'Flujo de siniestros',
  },
  fnol: {
    title: 'Avisos de siniestro recientes',
    empty: 'No hay siniestros en cartera.',
  },
  delinquency: {
    title: 'Seguimiento de morosidad',
    daysLate: '{n} d de atraso',
    dueToday: 'vence hoy',
    empty: 'No hay cuentas atrasadas. 🎉',
  },
  viewAll: 'Ver todo →',
  lastSync: 'Última sincronización {time}',
}
