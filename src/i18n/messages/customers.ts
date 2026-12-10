import type { Messages } from '../types'

export const en = {
  addCustomer: 'Add customer',
  searchPlaceholder: 'Search customers by name, email, phone…',
  allStates: 'All States',
  filters: {
    delinquent: 'Delinquent',
    openClaim: 'Open claim',
  },
  columns: {
    customer: 'Customer',
    location: 'Location',
    contact: 'Contact',
    policies: 'Policies',
    billing: 'Billing',
    claims: 'Claims',
  },
  openClaims: '{n} open',
  empty: 'No customers match.',
  pagination: {
    showing: 'Showing {from}–{to} of {total}',
    prev: 'Prev',
    next: 'Next',
    page: 'Page {page} of {count}',
  },
}

export const es: Messages<typeof en> = {
  addCustomer: 'Agregar cliente',
  searchPlaceholder: 'Buscar clientes por nombre, correo o teléfono…',
  allStates: 'Todos los estados',
  filters: {
    delinquent: 'En mora',
    openClaim: 'Siniestro abierto',
  },
  columns: {
    customer: 'Cliente',
    location: 'Ubicación',
    contact: 'Contacto',
    policies: 'Pólizas',
    billing: 'Facturación',
    claims: 'Siniestros',
  },
  openClaims: '{n} abiertos',
  empty: 'Ningún cliente coincide.',
  pagination: {
    showing: 'Mostrando {from}–{to} de {total}',
    prev: 'Anterior',
    next: 'Siguiente',
    page: 'Página {page} de {count}',
  },
}
