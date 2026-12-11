import type { Config } from '@netlify/functions'

/**
 * Netlify Scheduled Function — hourly, 9–19 Central in winter (10–20 in summer).
 * Calls /api/tower/news, which sends the site's new weekly issue to the
 * «Вышки в США» group once. Most runs find nothing new and do nothing.
 */
export default async (req: Request) => {
  const secret = Netlify.env.get('INTERNAL_API_SECRET')
  const site   = Netlify.env.get('URL') || 'https://bestiehere.com'
  if (!secret) {
    return new Response('INTERNAL_API_SECRET not configured', { status: 500 })
  }

  const res = await fetch(`${site}/api/tower/news`, {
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
  schedule: '30 15-23,0,1 * * *', // UTC
}
