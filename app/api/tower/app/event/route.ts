// @ts-nocheck
import { NextRequest } from 'next/server'
import { withApp } from '@/lib/tower-app'
import { appEvent, appEventAction } from '@/lib/tower-event'

// Mini App «Ивент»: GET → the event, my registration, how many are coming;
// POST { action:'save', lang, name, guests, state, phone, email } | { action:'cancel', lang }.
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  return withApp(req, (user) => appEvent(user))
}

export async function POST(req: NextRequest) {
  return withApp(req, (user, { body }) => appEventAction(user, body), { touch: true })
}
