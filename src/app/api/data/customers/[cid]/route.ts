import { NextResponse } from 'next/server'
import { getCustomer360 } from '@/lib/data/queries'
import { readRoute, isUuid } from '@/lib/data/route-helpers'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ cid: string }> }) {
  const { cid } = await params
  if (!isUuid(cid)) return NextResponse.json({ error: 'Invalid customer id' }, { status: 400 })
  return readRoute((agent) => getCustomer360(agent.tenant_id, cid))
}
