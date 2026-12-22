// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'

const PROVIDERS = ['claude', 'openai', 'grok']
// Everything except api_key: the key goes in and never comes back out.
const PUBLIC_COLUMNS = 'id, user_id, crew_id, provider, skills, is_active, created_at, updated_at'

// POST { crew_id, provider, skills, api_key? } → { agent }
// The browser cannot write crew_ai_agents (lib/migration_protect_ai_keys.sql),
// so a member saves their own agent here. No api_key in the body → the stored
// one is kept.
export async function POST(req: NextRequest) {
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const bearer = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!bearer) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: { user }, error: authErr } = await admin.auth.getUser(bearer)
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const crewId = typeof body.crew_id === 'string' ? body.crew_id : ''
  const skills = typeof body.skills === 'string' ? body.skills.trim().slice(0, 4000) : ''
  const apiKey = typeof body.api_key === 'string' ? body.api_key.trim().slice(0, 500) : ''
  if (!crewId || !skills || !PROVIDERS.includes(body.provider)) {
    return NextResponse.json({ error: 'crew_id, provider and skills required' }, { status: 400 })
  }

  const { data: membership } = await admin
    .from('crew_members')
    .select('user_id')
    .eq('crew_id', crewId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!membership) return NextResponse.json({ error: 'Not a crew member' }, { status: 403 })

  const { data: agent, error } = await admin
    .from('crew_ai_agents')
    .upsert({
      user_id: user.id,
      crew_id: crewId,
      provider: body.provider,
      skills,
      is_active: true,
      updated_at: new Date().toISOString(),
      ...(apiKey ? { api_key: apiKey } : {}),
    }, { onConflict: 'user_id,crew_id' })
    .select(PUBLIC_COLUMNS)
    .single()

  if (error) {
    console.error('[swarm/agent] save:', error.message)
    return NextResponse.json({ error: 'Could not save the agent' }, { status: 500 })
  }
  return NextResponse.json({ agent })
}
