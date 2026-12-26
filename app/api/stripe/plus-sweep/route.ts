// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { safeEqual } from '@/lib/tower'
import { syncPaidSubscription } from '@/lib/stripe-sync'

/**
 * Daily safety net for Bestie Plus, crew plans and paid crew membership
 * (Netlify Scheduled Function plus-sweep → here). Re-reads from Stripe every
 * subscription whose paid-until date is over, about to end or unknown, and
 * writes the real state. Catches webhooks that never arrived.
 *
 * Auth: x-cron-secret must match INTERNAL_API_SECRET.
 */
export const dynamic = 'force-dynamic'

const MAX_ROWS = 100
const TIME_BUDGET_MS = 8000

export async function POST(req: NextRequest) {
  const secret = process.env.INTERNAL_API_SECRET
  if (!secret || !safeEqual(req.headers.get('x-cron-secret') || '', secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const started = Date.now()
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2023-10-16' })
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const soon = new Date(started + 86400000).toISOString()

  const due = (table, dateCol) => admin.from(table)
    .select('stripe_subscription_id')
    .not('stripe_subscription_id', 'is', null)
    .or(`${dateCol}.is.null,${dateCol}.lt."${soon}"`)
    .limit(MAX_ROWS)

  const found = await Promise.all([
    due('users', 'plus_expires_at'),
    due('crews', 'plan_expires_at'),
    due('crew_subscriptions', 'current_period_end').neq('status', 'canceled'),
  ])
  const failed = found.find((r) => r.error)
  if (failed) {
    console.error('[plus-sweep] read:', failed.error.message)
    return NextResponse.json({ error: 'read failed' }, { status: 500 })
  }

  const ids = Array.from(new Set(found.flatMap((r) => (r.data || []).map((x) => x.stripe_subscription_id))))
  const result = { due: ids.length, checked: 0, extended: 0, ended: 0, missing: 0, errors: 0 }

  for (const id of ids) {
    if (Date.now() - started > TIME_BUDGET_MS) break
    try {
      const r = await syncPaidSubscription(admin, await stripe.subscriptions.retrieve(id))
      result.checked += 1
      if (r.ended) result.ended += 1
      else if (r.rows) result.extended += 1
    } catch (e) {
      if (e?.code === 'resource_missing') {
        result.missing += 1
        console.warn('[plus-sweep] not in Stripe:', id)
      } else {
        result.errors += 1
        console.error('[plus-sweep]', id, e?.message || e)
      }
    }
  }

  console.log('[plus-sweep]', JSON.stringify(result))
  return NextResponse.json(result)
}
