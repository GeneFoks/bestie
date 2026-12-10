// @ts-nocheck
import { NextResponse } from 'next/server'
import { publicJobs } from '@/lib/tower-jobs'

// Open listings for the «Вышки США» site (its Netlify proxies /api/jobs here).
// No sign-in, read only: no phones, descriptions or names — see publicJobs.
// The CDN keeps the answer for a minute, so a closed listing leaves the site
// within about a minute and visitors never load the database.
export const dynamic = 'force-dynamic'

export async function GET() {
  const r = await publicJobs()
  return NextResponse.json(r, {
    status: r.ok ? 200 : 500,
    headers: r.ok
      ? { 'Cache-Control': 'public, max-age=0, must-revalidate', 'Netlify-CDN-Cache-Control': 'public, s-maxage=60' }
      : { 'Cache-Control': 'no-store' },
  })
}
