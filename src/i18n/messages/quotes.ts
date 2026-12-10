import type { Messages } from '../types'

export const en = {
  steps: {
    applicant: { label: 'Applicant', description: 'Primary insured, household, prior carrier' },
    risk: { label: 'Risk', description: 'Dwelling or vehicle, garaging, usage' },
    coverage: { label: 'Coverage', description: 'Limits, deductibles, endorsements' },
    review: { label: 'Review & Bind', description: 'Disclosures, signature, effective date' },
  },
  newBusiness: 'New Business',
  startQuote: 'Start a quote',
  intro:
    'Bind a Crestline Auto, Home, or Umbrella policy in four steps. CSRs can begin on behalf of a caller or attach an in-flight quote to an existing customer.',
  newQuoteButton: '+ NEW QUOTE',
  demoAlert: 'Demo only — would launch the quote wizard.',
  stepN: 'STEP {n}',
  pipeline: 'Pipeline',
  inFlight: 'In-flight Quotes',
  loading: 'Loading…',
  emptyTitle: 'No quotes in flight',
  emptyDescription:
    'Quotes you start from Customer 360 or the “New Quote” button will show up here with reference numbers, estimated premium, and coverage level.',
  status: {
    active: 'Active',
    expired: 'Expired',
    converted: 'Converted',
  },
  expires: 'expires {date}',
}

export const es: Messages<typeof en> = {
  steps: {
    applicant: { label: 'Solicitante', description: 'Asegurado principal, hogar, aseguradora anterior' },
    risk: { label: 'Riesgo', description: 'Vivienda o vehículo, lugar de resguardo, uso' },
    coverage: { label: 'Cobertura', description: 'Límites, deducibles, endosos' },
    review: { label: 'Revisar y emitir', description: 'Divulgaciones, firma, fecha de vigencia' },
  },
  newBusiness: 'Nuevo negocio',
  startQuote: 'Iniciar una cotización',
  intro:
    'Emita una póliza Crestline de Auto, Hogar o Paraguas en cuatro pasos. Los agentes pueden comenzar en nombre de quien llama o vincular una cotización en curso a un cliente existente.',
  newQuoteButton: '+ NUEVA COTIZACIÓN',
  demoAlert: 'Solo demostración: aquí se abriría el asistente de cotización.',
  stepN: 'PASO {n}',
  pipeline: 'En proceso',
  inFlight: 'Cotizaciones en curso',
  loading: 'Cargando…',
  emptyTitle: 'No hay cotizaciones en curso',
  emptyDescription:
    'Las cotizaciones que inicie desde Cliente 360 o con el botón «Nueva cotización» aparecerán aquí con su número de referencia, prima estimada y nivel de cobertura.',
  status: {
    active: 'Activa',
    expired: 'Vencida',
    converted: 'Convertida',
  },
  expires: 'vence el {date}',
}
