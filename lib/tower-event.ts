// @ts-nocheck
// ============================================================================
// «Вышки в США» — free registration for Tower USA events (Mini App screen
// «Ивент», start param `event`). SERVER-ONLY.
//
// One event at a time: TOWER_EVENT below. Table tg_event_regs
// (lib/migration_tower_event.sql). The person is the Telegram user from the
// verified initData; no subscription and no Bestie profile needed.
// Phones are shown only to admins (/admin/tower).
// ============================================================================
import { getDb, isMissingSchema } from '@/lib/tower'
import { STATE_CODES } from '@/lib/tower-app-shared'

export const TOWER_EVENT = {
  slug: 'ttad-2027',
  title: 'Tower Technician Appreciation Day',
  about: 'День благодарности тем, кто работает на вышках. Первый ивент Tower USA.',
  dateText: 'Среда, 5 мая 2027',
  place: 'Агора, наша земля в Техасе: Burlington, TX',
  priceText: 'Бесплатно',
  // Registration closes when the event day is over (Texas, CDT = UTC-5).
  closesAt: '2027-05-06T05:00:00Z',
}

const SCHEMA = { ok: false, code: 'schema', error: 'Запись скоро откроется — загляни через пару минут.' }
const GENERIC = { ok: false, code: 'error', error: '⚠️ Не получилось — попробуй ещё раз.' }
const CLOSED_TEXT = 'Запись на этот ивент закрыта.'
const NAME_MIN = 2
const NAME_MAX = 60
const GUESTS_MAX = 10

const INVISIBLE_RE = new RegExp('[\\p{Cf}\\p{Cc}]', 'gu')
const clean = (v) => String(v ?? '').normalize('NFKC').replace(INVISIBLE_RE, '').replace(/\s+/g, ' ').trim()
const cpLen = (v) => Array.from(String(v || '')).length

export const eventClosed = (now = Date.now()) => now >= Date.parse(TOWER_EVENT.closesAt)

// → { ok:true, value } | { ok:false, field, error }
export function checkRegistration(body) {
  const name = clean(body?.name)
  if (cpLen(name) < NAME_MIN) return { ok: false, field: 'name', error: 'Напиши имя.' }
  if (cpLen(name) > NAME_MAX) return { ok: false, field: 'name', error: `Имя — до ${NAME_MAX} символов.` }
  const guests = Number(body?.guests)
  if (!Number.isInteger(guests) || guests < 1 || guests > GUESTS_MAX) {
    return { ok: false, field: 'guests', error: `Сколько человек: от 1 до ${GUESTS_MAX}.` }
  }
  const state = clean(body?.state).toUpperCase()
  if (state && !STATE_CODES.includes(state)) return { ok: false, field: 'state', error: 'Выбери штат из списка.' }
  const phone = clean(body?.phone)
  if (phone && (phone.length > 30 || !/^\+?[0-9() -]+$/.test(phone) || phone.replace(/\D/g, '').length < 7)) {
    return { ok: false, field: 'phone', error: 'Телефон: только цифры, например +1 512 555 0100.' }
  }
  return { ok: true, value: { name, guests, state: state || null, phone: phone || null } }
}

async function goingCount(db) {
  const { data, error } = await db.from('tg_event_regs')
    .select('guests').eq('event', TOWER_EVENT.slug).eq('status', 'registered').limit(5000)
  if (error) return { error }
  return { count: (data || []).reduce((n, r) => n + Number(r.guests || 0), 0) }
}

function mineOut(r) {
  if (!r) return null
  return { status: r.status, name: r.name, guests: r.guests, state: r.state, phone: r.phone, at: r.created_at }
}

function eventOut(count) {
  return { ...TOWER_EVENT, closed: eventClosed(), going: count }
}

function suggestName(user) {
  return clean([user?.first_name, user?.last_name].filter(Boolean).join(' ')).slice(0, NAME_MAX)
}

// GET /api/tower/app/event
export async function appEvent(user) {
  try {
    const db = getDb()
    const id = Number(user.id)
    const [mineRes, cnt] = await Promise.all([
      db.from('tg_event_regs').select('status, name, guests, state, phone, created_at')
        .eq('event', TOWER_EVENT.slug).eq('telegram_user_id', id).maybeSingle(),
      goingCount(db),
    ])
    const err = mineRes.error || cnt.error
    if (err) {
      if (isMissingSchema(err)) return SCHEMA
      throw new Error(err.message)
    }
    return { ok: true, event: eventOut(cnt.count), mine: mineOut(mineRes.data), suggestName: suggestName(user) }
  } catch (e) {
    console.error('[tower/event] get:', e?.message || e)
    return GENERIC
  }
}

// POST /api/tower/app/event { action: 'save', name, guests, state, phone } | { action: 'cancel' }
export async function appEventAction(user, body) {
  try {
    if (eventClosed()) return { ok: false, code: 'closed', error: CLOSED_TEXT }
    const db = getDb()
    const id = Number(user.id)
    const now = new Date().toISOString()
    if (body?.action === 'cancel') {
      const { error } = await db.from('tg_event_regs')
        .update({ status: 'cancelled', updated_at: now })
        .eq('event', TOWER_EVENT.slug).eq('telegram_user_id', id)
      if (error) {
        if (isMissingSchema(error)) return SCHEMA
        throw new Error(error.message)
      }
      console.log('[tower/event] cancel', id)
      return await appEvent(user)
    }
    if (body?.action !== 'save') return { ok: false, code: 'bad_request', error: 'Неверный запрос.' }
    const chk = checkRegistration(body)
    if (!chk.ok) return { ok: false, code: 'invalid', field: chk.field, error: chk.error }
    const { error } = await db.from('tg_event_regs').upsert({
      event: TOWER_EVENT.slug,
      telegram_user_id: id,
      ...chk.value,
      status: 'registered',
      updated_at: now,
    }, { onConflict: 'event,telegram_user_id' })
    if (error) {
      if (isMissingSchema(error)) return SCHEMA
      throw new Error(error.message)
    }
    console.log('[tower/event] save', id, chk.value.guests)
    return await appEvent(user)
  } catch (e) {
    console.error('[tower/event] post:', e?.message || e)
    return GENERIC
  }
}

// /admin/tower card: who is coming (phones only here).
export async function adminEventInfo() {
  const db = getDb()
  const { data, error } = await db.from('tg_event_regs')
    .select('telegram_user_id, name, guests, state, phone, status, created_at, updated_at')
    .eq('event', TOWER_EVENT.slug)
    .order('created_at', { ascending: true })
    .limit(2000)
  if (error) {
    if (isMissingSchema(error)) return { ...TOWER_EVENT, schema: false, rows: [], people: 0, going: 0 }
    throw new Error(error.message)
  }
  const rows = data || []
  const ids = rows.map((r) => r.telegram_user_id)
  const names = {}
  if (ids.length) {
    const { data: ppl } = await db.from('tg_people').select('telegram_user_id, username').in('telegram_user_id', ids)
    for (const p of ppl || []) names[String(p.telegram_user_id)] = p.username || null
  }
  const live = rows.filter((r) => r.status === 'registered')
  return {
    ...TOWER_EVENT,
    schema: true,
    closed: eventClosed(),
    people: live.length,
    going: live.reduce((n, r) => n + Number(r.guests || 0), 0),
    cancelled: rows.length - live.length,
    rows: rows.map((r) => ({
      id: r.telegram_user_id,
      username: names[String(r.telegram_user_id)] || null,
      name: r.name, guests: r.guests, state: r.state, phone: r.phone, status: r.status, at: r.created_at,
    })),
  }
}
