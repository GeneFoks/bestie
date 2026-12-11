// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { safeEqual } from '@/lib/tower'
import { postWeeklyNews } from '@/lib/tower-news'

// Weekly news post to the group (Netlify Scheduled Function tower-news → here).
// Safe to call any number of times: one post per issue, see lib/tower-news.ts.
// Auth: x-cron-secret must match INTERNAL_API_SECRET.
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const secret = process.env.INTERNAL_API_SECRET
  if (!secret || !safeEqual(req.headers.get('x-cron-secret') || '', secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const r = await postWeeklyNews()
  console.log('[tower/news]', JSON.stringify(r))
  return NextResponse.json(r, { status: r.ok ? 200 : 502 })
}
