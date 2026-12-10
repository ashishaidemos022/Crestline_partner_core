import { listCustomers } from '@/lib/data/queries'
import { readRoute } from '@/lib/data/route-helpers'

export const dynamic = 'force-dynamic'

export async function GET() {
  return readRoute((agent) => listCustomers(agent.tenant_id))
}
