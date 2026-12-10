import type { Messages } from '../types'

export const en = {
  kpi: {
    eventsTotal: 'Events (total)',
    successRate24h: '24h Success Rate',
    failuresAllTime: 'Failures (all-time)',
    topDelivery: 'Top Delivery',
  },
  searchPlaceholder: 'Customer, IP, event type…',
  allResults: 'All results',
  result: {
    success: 'Success',
    failure: 'Failure',
  },
  allMethods: 'All methods',
  method: {
    sms: 'SMS',
    voice: 'Voice',
    email: 'Email',
  },
  columns: {
    customer: 'Customer',
    event: 'Event',
    method: 'Method',
    ip: 'IP',
    when: 'When',
  },
  eventType: {
    otp_sent: 'otp_sent',
    otp_verified: 'otp_verified',
    otp_failed: 'otp_failed',
    otp_expired: 'otp_expired',
    auth_success: 'auth_success',
    auth_failed: 'auth_failed',
    step_up_sent: 'step_up_sent',
    step_up_verified: 'step_up_verified',
    step_up_failed: 'step_up_failed',
    lockout: 'lockout',
  },
  empty: 'No auth events match.',
}

export const es: Messages<typeof en> = {
  kpi: {
    eventsTotal: 'Eventos (total)',
    successRate24h: 'Tasa de éxito 24 h',
    failuresAllTime: 'Fallos (histórico)',
    topDelivery: 'Canal principal',
  },
  searchPlaceholder: 'Cliente, IP, tipo de evento…',
  allResults: 'Todos los resultados',
  result: {
    success: 'Éxito',
    failure: 'Fallo',
  },
  allMethods: 'Todos los métodos',
  method: {
    sms: 'SMS',
    voice: 'Voz',
    email: 'Correo',
  },
  columns: {
    customer: 'Cliente',
    event: 'Evento',
    method: 'Método',
    ip: 'IP',
    when: 'Cuándo',
  },
  eventType: {
    otp_sent: 'OTP enviado',
    otp_verified: 'OTP verificado',
    otp_failed: 'OTP fallido',
    otp_expired: 'OTP vencido',
    auth_success: 'Autenticación correcta',
    auth_failed: 'Autenticación fallida',
    step_up_sent: 'Verificación adicional enviada',
    step_up_verified: 'Verificación adicional correcta',
    step_up_failed: 'Verificación adicional fallida',
    lockout: 'Bloqueo',
  },
  empty: 'Ningún evento de autenticación coincide.',
}
