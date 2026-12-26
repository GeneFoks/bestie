// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'

// Opens the Stripe Customer Portal for a Bestie Plus member:
// cancel, change the card, see invoices.
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2023-10-16' })

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const CONFIG_KIND = 'bestie_plus'
let configCache = null

// Our own portal configuration, found again by metadata.kind (the Stripe
// account is shared, so its default configuration is not ours to rely on).
async function portalConfigId() {
  if (configCache) return configCache
  const list = await stripe.billingPortal.configurations.list({ active: true, limit: 100 })
  let cfg = list.data.find((c) => c.metadata?.kind === CONFIG_KIND)
  if (!cfg) {
    cfg = await stripe.billingPortal.configurations.create({
      business_profile: {
        headline: 'Bestie Plus — manage your subscription',
        privacy_policy_url: 'https://bestiehere.com/privacy',
        terms_of_service_url: 'https://bestiehere.com/terms',
      },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
      },
      metadata: { kind: CONFIG_KIND },
    })
  }
  configCache = cfg.id
  return cfg.id
}

export async function POST(req: NextRequest) {
  const bearer = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!bearer) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: { user } } = await admin.auth.getUser(bearer)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: row, error } = await admin.from('users')
    .select('stripe_customer_id, stripe_subscription_id').eq('id', user.id).maybeSingle()
  if (error) return NextResponse.json({ error: 'Could not load your subscription' }, { status: 500 })
  if (!row?.stripe_customer_id || !row?.stripe_subscription_id) {
    return NextResponse.json({ error: 'no_subscription' }, { status: 404 })
  }

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: row.stripe_customer_id,
      configuration: await portalConfigId(),
      return_url: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://bestiehere.com'}/plus`,
    })
    return NextResponse.json({ url: session.url })
  } catch (err: any) {
    console.error('[stripe/portal] error:', err.message)
    return NextResponse.json({ error: 'Could not open the billing page' }, { status: 500 })
  }
}
