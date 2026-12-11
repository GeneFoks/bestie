// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { safeEqual } from '@/lib/tower'
import { syncMemberTags } from '@/lib/tower-tags'

// «Подписчик» tags in the group (Netlify Scheduled Function tower-tags → here).
// Safe to call any number of times: it only fixes differences, see lib/tower-tags.ts.
// Auth: x-cron-secret must match INTERNAL_API_SECRET.
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const secret = process.env.INTERNAL_API_SECRET
  if (!secret || !safeEqual(req.headers.get('x-cron-secret') || '', secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const r = await syncMemberTags()
  console.log('[tower/tags]', JSON.stringify(r))
  return NextResponse.json(r, { status: r.ok ? 200 : 502 })
}
