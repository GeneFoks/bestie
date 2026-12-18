import type { Config } from '@netlify/functions'

/**
 * Netlify Scheduled Function — every 10 minutes in the daytime, April and May only.
 * Calls /api/tower/event-remind: @TowerCrewBot reminds people who registered for
 * the event a month, a week and a day before it. On other days it does nothing.
 */
export default async (req: Request) => {
  const secret = Netlify.env.get('INTERNAL_API_SECRET')
  const site   = Netlify.env.get('URL') || 'https://bestiehere.com'
  if (!secret) {
    return new Response('INTERNAL_API_SECRET not configured', { status: 500 })
  }

  const res = await fetch(`${site}/api/tower/event-remind`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-cron-secret': secret,
    },
  })
  const body = await res.text()
  return new Response(body, { status: res.status, headers: { 'content-type': 'application/json' } })
}

export const config: Config = {
  schedule: '*/10 15-23 * 4,5 *', // UTC: 10:00–18:59 in Texas
}
