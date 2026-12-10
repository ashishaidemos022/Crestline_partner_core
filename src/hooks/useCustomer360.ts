import { useEffect, useState } from 'react'
import { getJSON } from '../lib/api-client'
import type {
  Customer,
  Policy,
  Vehicle,
  Driver,
  Claim,
  BillingAccount,
  Payment,
  PaymentMethod,
  AuthEvent,
  Quote,
} from '../lib/types'

export type Customer360 = {
  customer: Customer | null
  policies: (Policy & { vehicles: Vehicle[]; drivers: Driver[] })[]
  claims: Claim[]
  billingAccount: (BillingAccount & { payments: Payment[] }) | null
  paymentMethods: PaymentMethod[]
  authEvents: AuthEvent[]
  quotes: Quote[]
  loading: boolean
}

export function useCustomer360(id: string | undefined): Customer360 {
  const [state, setState] = useState<Customer360>({
    customer: null,
    policies: [],
    claims: [],
    billingAccount: null,
    paymentMethods: [],
    authEvents: [],
    quotes: [],
    loading: true,
  })

  useEffect(() => {
    if (!id) return
    let ignore = false
    setState((s) => ({ ...s, loading: true }))

    type Payload = Omit<Customer360, 'loading'>
    getJSON<Payload>(`/api/data/customers/${encodeURIComponent(id)}`)
      .catch(() => null)
      .then((d) => {
        if (ignore) return
        setState(
          d
            ? { ...d, loading: false }
            : {
                customer: null,
                policies: [],
                claims: [],
                billingAccount: null,
                paymentMethods: [],
                authEvents: [],
                quotes: [],
                loading: false,
              },
        )
      })

    return () => {
      ignore = true
    }
  }, [id])

  return state
}
