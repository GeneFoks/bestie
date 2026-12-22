// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { handleTowerStripeEvent } from '@/lib/tower'
import { syncPaidSubscription, endPaidSubscription, periodEndIso } from '@/lib/stripe-sync'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2023-10-16' })

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function POST(req: NextRequest) {
  const body = await req.text()
  const sig  = req.headers.get('stripe-signature') || ''

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch (err: any) {
    console.error('[webhook] signature error:', err.message)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  // ── Paid Telegram group «Вышки в США» (metadata.kind = tg_group_sub) ──
  // Handled in lib/tower.ts; everything else falls through to the switch below.
  try {
    const towerResult = await handleTowerStripeEvent(event)
    if (towerResult) return NextResponse.json({ received: true })
  } catch (err: any) {
    console.error('[webhook] tower error:', err?.message || err)
    return NextResponse.json({ error: 'tower' }, { status: 500 })
  }

  switch (event.type) {

    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session
      const meta = session.metadata || {}

      // Paid until: what Stripe says; 1 month from now if it can't be read.
      // Renewals move this date in 'customer.subscription.updated' below.
      const fallback = new Date()
      fallback.setMonth(fallback.getMonth() + 1)
      let paidUntil = fallback.toISOString()
      if (session.subscription) {
        try {
          const sub = await stripe.subscriptions.retrieve(session.subscription as string)
          paidUntil = periodEndIso(sub) || paidUntil
        } catch (err: any) {
          console.warn('[webhook] could not read the subscription period:', err?.message)
        }
      }

      // ── Personal Bestie Plus subscription ──
      if (meta.kind === 'personal') {
        if (!meta.user_id) break
        const { error } = await admin.from('users').update({
          subscription_tier: 'plus',
          plus_expires_at: paidUntil,
          stripe_subscription_id: session.subscription as string,
          stripe_customer_id: session.customer as string,
        }).eq('id', meta.user_id)
        // 500 → Stripe sends the event again, so nobody pays without getting Plus
        if (error) throw new Error('plus upgrade: ' + error.message)
        console.log(`[webhook] user ${meta.user_id} upgraded to Plus`)
        break
      }

      // ── Crew subscription (recurring, Connect destination charge) ──
      if (meta.kind === 'crew_sub') {
        const { crew_id, user_id } = meta
        if (!crew_id || !user_id) break

        await admin.from('crew_subscriptions').upsert({
          crew_id, user_id,
          stripe_subscription_id: session.subscription as string,
          status: 'active',
          current_period_end: paidUntil,
        }, { onConflict: 'crew_id,user_id' })

        // Grant crew membership (idempotent)
        const { data: already } = await admin.from('crew_members')
          .select('user_id').eq('crew_id', crew_id).eq('user_id', user_id).maybeSingle()
        if (!already) await admin.from('crew_members').insert({ crew_id, user_id })

        console.log(`[webhook] crew_sub: user ${user_id} joined crew ${crew_id}`)
        break
      }

      // ── Event ticket (one-time payment) ──
      if (meta.kind === 'event_ticket') {
        const { session_id, user_id, amount } = meta
        if (!session_id || !user_id) break

        await admin.from('event_tickets').insert({
          session_id,
          user_id,
          amount: Number(amount || 0),
          stripe_session_id: session.id,
          status: 'paid',
        })

        // Add the buyer to the participant list (idempotent-ish: skip if present)
        const { data: already } = await admin
          .from('group_session_participants')
          .select('id').eq('session_id', session_id).eq('user_id', user_id).maybeSingle()
        if (!already) {
          await admin.from('group_session_participants').insert({ session_id, user_id })
        }

        // Email the host that a paid spot was booked (best-effort).
        fetch(`${process.env.NEXT_PUBLIC_SITE_URL || 'https://bestiehere.com'}/api/email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'session_booked', data: { sessionId: session_id, joinerId: user_id, paid: true } }),
        }).catch(() => {})

        console.log(`[webhook] ticket: user ${user_id} paid $${amount} for session ${session_id}`)
        break
      }

      // ── Crew event ticket (one-time payment, Connect destination charge) ──
      if (meta.kind === 'crew_event_ticket') {
        const { event_id, user_id, amount } = meta
        if (!event_id || !user_id) break

        // Idempotent: unique(event_id, user_id) + pre-check for webhook retries
        const { data: ticket } = await admin
          .from('crew_event_tickets')
          .select('id').eq('event_id', event_id).eq('user_id', user_id).maybeSingle()
        if (!ticket) {
          await admin.from('crew_event_tickets').insert({
            event_id,
            user_id,
            amount: Number(amount || 0),
            stripe_session_id: session.id,
            status: 'paid',
          })
        }

        // RSVP the buyer as going (same columns as EventGoingButton inserts)
        const { data: attendee } = await admin
          .from('crew_event_attendees')
          .select('user_id, status').eq('event_id', event_id).eq('user_id', user_id).maybeSingle()
        if (!attendee) {
          await admin.from('crew_event_attendees').insert({ event_id, user_id, status: 'going' })
        } else if (attendee.status !== 'going') {
          await admin.from('crew_event_attendees').update({ status: 'going' })
            .eq('event_id', event_id).eq('user_id', user_id)
        }

        console.log(`[webhook] crew event ticket: user ${user_id} paid $${amount} for event ${event_id}`)
        break
      }

      // ── Crew upgrade ──
      const { crew_id, plan } = meta
      if (!crew_id || !plan) break

      await admin.from('crews').update({
        plan,
        plan_expires_at: paidUntil,
        stripe_subscription_id: session.subscription as string,
        stripe_customer_id: session.customer as string,
      }).eq('id', crew_id)

      console.log(`[webhook] crew ${crew_id} upgraded to ${plan}`)
      break
    }

    // Every renewal, cancellation and card problem arrives here. Events can come
    // out of order, so the current state is read from Stripe again.
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const sub = await stripe.subscriptions.retrieve((event.data.object as Stripe.Subscription).id)
      const result = await syncPaidSubscription(admin, sub)
      console.log(`[webhook] subscription ${sub.id} synced`, JSON.stringify(result))
      break
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription
      // Plus / crew plan → free, crew membership → removed
      await endPaidSubscription(admin, sub.id)
      console.log(`[webhook] subscription ${sub.id} cancelled`)
      break
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      // Mark crew membership past_due (grace handled by Stripe retries)
      if (invoice.subscription) {
        await admin.from('crew_subscriptions').update({ status: 'past_due' })
          .eq('stripe_subscription_id', invoice.subscription as string)
      }
      console.warn(`[webhook] payment failed for customer ${invoice.customer}`)
      break
    }

    case 'account.updated': {
      // Connect account status changed → sync the crew's payout readiness
      const acct = event.data.object as Stripe.Account
      const ready = !!acct.charges_enabled && !!acct.payouts_enabled
      // Same connected-account id can belong to a crew (subscriptions) or a
      // host (paid sessions) — sync both tables.
      await admin.from('crews').update({ connect_charges_enabled: ready }).eq('stripe_connect_id', acct.id)
      await admin.from('users').update({ connect_charges_enabled: ready }).eq('stripe_connect_id', acct.id)
      console.log(`[webhook] connect account ${acct.id} ready=${ready}`)
      break
    }
  }

  return NextResponse.json({ received: true })
}
