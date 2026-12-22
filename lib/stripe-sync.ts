// @ts-nocheck
// Keeps Bestie's paid flags equal to what Stripe says. Server only.
//
// Covers the subscriptions that are matched by stripe_subscription_id:
//   • users               — personal Bestie Plus
//   • crews               — crew plans (community / pro)
//   • crew_subscriptions  — paid crew membership
// The paid Telegram group has its own reconcile in lib/tower.ts.
//
// Before this file the paid-until date was written once at checkout and never
// moved, so a member lost Plus after 30 days while Stripe kept charging.

const LIVE = ['active', 'trialing']

// End of the period that is paid for. Newer Stripe API versions keep it on the item.
export function periodEndIso(sub) {
  const end = sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end
  return end ? new Date(end * 1000).toISOString() : null
}

function check(res, what) {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return res.data || []
}

// Subscription is over → back to free. Safe to repeat.
export async function endPaidSubscription(admin, subId) {
  check(await admin.from('users')
    .update({ subscription_tier: 'free', plus_expires_at: null, stripe_subscription_id: null })
    .eq('stripe_subscription_id', subId), 'users end')

  check(await admin.from('crews')
    .update({ plan: 'free', plan_expires_at: null, stripe_subscription_id: null })
    .eq('stripe_subscription_id', subId), 'crews end')

  // Crew membership cancelled → mark cancelled + remove the member
  const { data: crewSub, error } = await admin.from('crew_subscriptions')
    .select('crew_id, user_id').eq('stripe_subscription_id', subId).maybeSingle()
  if (error) throw new Error('crew_subscriptions read: ' + error.message)
  if (crewSub) {
    check(await admin.from('crew_subscriptions')
      .update({ status: 'canceled' }).eq('stripe_subscription_id', subId), 'crew_subscriptions end')
    check(await admin.from('crew_members').delete()
      .eq('crew_id', crewSub.crew_id).eq('user_id', crewSub.user_id), 'crew_members remove')
  }
}

// Writes the current state of one Stripe subscription. A subscription that is
// not ours (this Stripe account has others) matches no rows. Throws on DB
// errors, so the webhook answers 500 and Stripe sends the event again.
export async function syncPaidSubscription(admin, sub) {
  if (sub.status === 'canceled' || sub.status === 'incomplete_expired') {
    await endPaidSubscription(admin, sub.id)
    return { status: sub.status, ended: true }
  }

  if (sub.status === 'past_due') {
    // Card declined: Stripe retries, then cancels. Paid-until is not extended.
    check(await admin.from('crew_subscriptions')
      .update({ status: 'past_due' }).eq('stripe_subscription_id', sub.id), 'crew_subscriptions past_due')
    return { status: sub.status, rows: 0 }
  }

  const until = periodEndIso(sub)
  if (!LIVE.includes(sub.status) || !until) return { status: sub.status, rows: 0 }

  // Another kind of subscription never grants Plus (checkout leaves Plus ones untagged)
  const kind = sub.metadata?.kind
  const users = kind && kind !== 'personal' ? [] : check(await admin.from('users')
    .update({ subscription_tier: 'plus', plus_expires_at: until })
    .eq('stripe_subscription_id', sub.id).select('id'), 'users extend')
  const crews = check(await admin.from('crews')
    .update({ plan_expires_at: until })
    .eq('stripe_subscription_id', sub.id).select('id'), 'crews extend')
  const members = check(await admin.from('crew_subscriptions')
    .update({ status: 'active', current_period_end: until })
    .eq('stripe_subscription_id', sub.id).select('id'), 'crew_subscriptions extend')

  return { status: sub.status, until, rows: users.length + crews.length + members.length }
}
