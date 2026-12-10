// @ts-nocheck
import { NextRequest } from 'next/server'
import { withApp } from '@/lib/tower-app'
import { appJobs, appJob, appJobsMine, appJobsPost, appJobAction } from '@/lib/tower-jobs'

// Mini App «Работа» (lib/tower-jobs.ts). Auth: Telegram initData (withApp).
// GET → the board: ?kind=hiring|seeking &state &skill &q &offset
// GET ?id=<uuid> → one listing · ?view=mine → my listings · ?view=post → may I publish?
// POST { action:'create', clientId, … } | { action:'update', id, … }
//    | { action:'renew'|'close'|'hide'|'boost', id }
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  return withApp(req, (user, { params }) => {
    const id = params.get('id')
    if (id) return appJob(user, id)
    const view = params.get('view')
    if (view === 'mine') return appJobsMine(user)
    if (view === 'post') return appJobsPost(user)
    return appJobs(user, params)
  })
}

export async function POST(req: NextRequest) {
  return withApp(req, (user, { body }) => appJobAction(user, body), { touch: true })
}
