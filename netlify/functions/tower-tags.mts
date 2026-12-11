import type { Config } from '@netlify/functions'

/**
 * Netlify Scheduled Function — every hour.
 * Calls /api/tower/tags: puts the «Подписчик» tag on paying members of the
 * «Вышки в США» group and takes it off when the subscription ends.
 */
export default async (req: Request) => {
  const secret = Netlify.env.get('INTERNAL_API_SECRET')
  const site   = Netlify.env.get('URL') || 'https://bestiehere.com'
  if (!secret) {
    return new Response('INTERNAL_API_SECRET not configured', { status: 500 })
  }

  const res = await fetch(`${site}/api/tower/tags`, {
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
  schedule: '10 * * * *', // UTC
}
