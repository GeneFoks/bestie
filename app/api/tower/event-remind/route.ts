// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { safeEqual } from '@/lib/tower'
import { sendEventReminders } from '@/lib/tower-event'

// Event reminders from the bot (Netlify Scheduled Function tower-event-remind → here).
// Safe to call any number of times: one message per person per stage, see lib/tower-event.ts.
// Auth: x-cron-secret must match INTERNAL_API_SECRET.
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const secret = process.env.INTERNAL_API_SECRET
  if (!secret || !safeEqual(req.headers.get('x-cron-secret') || '', secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const r = await sendEventReminders()
  console.log('[tower/event-remind]', JSON.stringify(r))
  return NextResponse.json(r, { status: r.ok ? 200 : 502 })
}
