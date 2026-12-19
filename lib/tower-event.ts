// @ts-nocheck
// ============================================================================
// «Вышки в США» — free registration for Tower USA events (Mini App screen
// «Ивент», start params `event` and `event_en`). SERVER-ONLY.
//
// One event at a time: TOWER_EVENT below. Table tg_event_regs
// (lib/migration_tower_event.sql + lib/migration_tower_event_2.sql). The person
// is the Telegram user from the verified initData; no subscription and no Bestie
// profile needed. A phone or an e-mail is required (either one); both are shown
// only to admins (/admin/tower).
//
// Registration opens at opensAt by itself. Reminders: sendEventReminders(),
// called by netlify/functions/tower-event-remind.mts.
// ============================================================================
import { appLink, dm, esc, getDb, getSetting, isMissingSchema, resolveChatId, setSetting, tg } from '@/lib/tower'
import { STATE_CODES } from '@/lib/tower-app-shared'

export const TOWER_EVENT = {
  slug: 'ttad-2027',
  title: 'Tower Technician Appreciation Day',
  about: 'День благодарности тем, кто работает на вышках. Первый ивент Tower USA.',
  dateText: 'Среда, 5 мая 2027',
  place: 'Агора Техас, Burlington, TX',
  opensText: '1 февраля 2027',
  // Exact address and programme: added to the reminders when known.
  details: '',
  en: {
    about: 'A day to thank the people who work on towers. The first Tower USA event.',
    dateText: 'Wednesday, May 5, 2027',
    place: 'Agora Texas, Burlington, TX',
    opensText: 'February 1, 2027',
    details: '',
  },
  // Midnight in Texas (CST = UTC-6).
  opensAt: '2027-02-01T06:00:00Z',
  // Registration closes when the event day is over (Texas, CDT = UTC-5).
  closesAt: '2027-05-06T05:00:00Z',
}

// A stage is sent only on its days (Texas dates), to people who registered
// before its first day: nobody gets «in a month» right after registering.
const STAGES = [
  { key: 'month', from: '2027-04-05', to: '2027-04-06', ru: 'через месяц', en: 'is a month away' },
  { key: 'week', from: '2027-04-28', to: '2027-04-29', ru: 'через неделю', en: 'is a week away' },
  { key: 'day', from: '2027-05-04', to: '2027-05-04', ru: 'завтра', en: 'is tomorrow' },
]
const REMIND_BATCH = 40
const REMIND_BUDGET_MS = 7000

const NAME_MIN = 2
const NAME_MAX = 60
const GUESTS_MAX = 10
const EMAIL_MAX = 120
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;.]+(\.[^\s@<>",;.]+)+$/

const ERR = {
  ru: {
    schema: 'Запись скоро откроется — загляни через пару минут.',
    error: '⚠️ Не получилось — попробуй ещё раз.',
    closed: 'Запись на этот ивент закрыта.',
    early: `Запись откроется ${TOWER_EVENT.opensText}.`,
    nameMin: 'Напиши имя.',
    nameMax: `Имя — до ${NAME_MAX} символов.`,
    guests: `Сколько человек: от 1 до ${GUESTS_MAX}.`,
    state: 'Выбери штат из списка.',
    phone: 'Проверь телефон: нужен номер целиком, например +1 512 555 0100.',
    email: 'Проверь e-mail, например name@gmail.com.',
    contact: 'Оставь телефон или e-mail, чтобы мы могли связаться.',
  },
  en: {
    schema: 'Registration opens soon. Check back in a few minutes.',
    error: '⚠️ Something went wrong. Try again.',
    closed: 'Registration for this event is closed.',
    early: `Registration opens ${TOWER_EVENT.en.opensText}.`,
    nameMin: 'Enter your name.',
    nameMax: `Name: up to ${NAME_MAX} characters.`,
    guests: `Number of people: 1 to ${GUESTS_MAX}.`,
    state: 'Pick a state from the list.',
    phone: 'Check the phone: enter the full number, like +1 512 555 0100.',
    email: 'Check the email, like name@gmail.com.',
    contact: 'Leave a phone or an email so we can reach you.',
  },
}
const langOf = (v) => (v === 'en' ? 'en' : 'ru')
const fail = (lang, code) => ({ ok: false, code, error: ERR[langOf(lang)][code] })

const INVISIBLE_RE = new RegExp('[\\p{Cf}\\p{Cc}]', 'gu')
const clean = (v) => String(v ?? '').normalize('NFKC').replace(INVISIBLE_RE, '').replace(/\s+/g, ' ').trim()
const cpLen = (v) => Array.from(String(v || '')).length

export const eventClosed = (now = Date.now()) => now >= Date.parse(TOWER_EVENT.closesAt)
export const eventOpened = (now = Date.now()) => now >= Date.parse(TOWER_EVENT.opensAt)

// → { ok:true, value } | { ok:false, field, error }
export function checkRegistration(body) {
  const lang = langOf(body?.lang)
  const bad = (field, key) => ({ ok: false, field, error: ERR[lang][key] })
  const name = clean(body?.name)
  if (cpLen(name) < NAME_MIN) return bad('name', 'nameMin')
  if (cpLen(name) > NAME_MAX) return bad('name', 'nameMax')
  const guests = Number(body?.guests)
  if (!Number.isInteger(guests) || guests < 1 || guests > GUESTS_MAX) return bad('guests', 'guests')
  const phone = clean(body?.phone)
  const digits = phone.replace(/\D/g, '').length
  if (phone && (phone.length > 30 || !/^\+?[0-9() -]+$/.test(phone) || digits < 10 || digits > 15)) return bad('phone', 'phone')
  const email = clean(body?.email).toLowerCase()
  if (email && (email.length > EMAIL_MAX || !EMAIL_RE.test(email))) return bad('email', 'email')
  if (!phone && !email) return bad('phone', 'contact')
  const state = clean(body?.state).toUpperCase()
  if (state && !STATE_CODES.includes(state)) return bad('state', 'state')
  return { ok: true, value: { name, guests, state: state || null, phone: phone || null, email: email || null, lang } }
}

async function goingCount(db) {
  const { data, error } = await db.from('tg_event_regs')
    .select('guests').eq('event', TOWER_EVENT.slug).eq('status', 'registered').limit(5000)
  if (error) return { error }
  return { count: (data || []).reduce((n, r) => n + Number(r.guests || 0), 0) }
}

function mineOut(r) {
  if (!r) return null
  return {
    status: r.status, name: r.name, guests: r.guests, state: r.state,
    phone: r.phone, email: r.email, at: r.created_at,
  }
}

function eventOut(count) {
  return { ...TOWER_EVENT, opened: eventOpened(), closed: eventClosed(), going: count }
}

function suggestName(user) {
  return clean([user?.first_name, user?.last_name].filter(Boolean).join(' ')).slice(0, NAME_MAX)
}

// GET /api/tower/app/event
export async function appEvent(user, lang = 'ru') {
  try {
    const db = getDb()
    const id = Number(user.id)
    const [mineRes, cnt] = await Promise.all([
      db.from('tg_event_regs').select('status, name, guests, state, phone, email, created_at')
        .eq('event', TOWER_EVENT.slug).eq('telegram_user_id', id).maybeSingle(),
      goingCount(db),
    ])
    const err = mineRes.error || cnt.error
    if (err) {
      if (isMissingSchema(err)) return fail(lang, 'schema')
      throw new Error(err.message)
    }
    return { ok: true, event: eventOut(cnt.count), mine: mineOut(mineRes.data), suggestName: suggestName(user) }
  } catch (e) {
    console.error('[tower/event] get:', e?.message || e)
    return fail(lang, 'error')
  }
}

// POST /api/tower/app/event { action:'save', lang, name, guests, state, phone, email } | { action:'cancel', lang }
export async function appEventAction(user, body) {
  const lang = langOf(body?.lang)
  try {
    if (eventClosed()) return fail(lang, 'closed')
    const db = getDb()
    const id = Number(user.id)
    const now = new Date().toISOString()
    if (body?.action === 'cancel') {
      const { error } = await db.from('tg_event_regs')
        .update({ status: 'cancelled', updated_at: now })
        .eq('event', TOWER_EVENT.slug).eq('telegram_user_id', id)
      if (error) {
        if (isMissingSchema(error)) return fail(lang, 'schema')
        throw new Error(error.message)
      }
      console.log('[tower/event] cancel', id)
      return await appEvent(user, lang)
    }
    if (body?.action !== 'save') return { ok: false, code: 'bad_request', error: ERR[lang].error }
    if (!eventOpened()) {
      // Before the opening only a person who is already registered can edit.
      const cur = await appEvent(user, lang)
      if (!cur.ok) return cur
      if (cur.mine?.status !== 'registered') return fail(lang, 'early')
    }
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
      if (isMissingSchema(error)) return fail(lang, 'schema')
      throw new Error(error.message)
    }
    console.log('[tower/event] save', id, chk.value.guests)
    return await appEvent(user, lang)
  } catch (e) {
    console.error('[tower/event] post:', e?.message || e)
    return fail(lang, 'error')
  }
}

// ── Reminders ───────────────────────────────────────────────────────────────

const peopleRu = (n) => `${n} ${n >= 2 && n <= 4 ? 'человека' : 'человек'}` // n ≤ GUESTS_MAX
const peopleEn = (n) => `${n} ${n === 1 ? 'person' : 'people'}`

// The stage to send today (Texas date), or null.
export function reminderStage(now = Date.now()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now))
  return STAGES.find((x) => today >= x.from && today <= x.to) || null
}

export function reminderText(stage, r) {
  const en = r.lang === 'en'
  const e = en ? { ...TOWER_EVENT, ...TOWER_EVENT.en } : TOWER_EVENT
  const n = Number(r.guests) || 1
  return [
    `🎉 <b>${esc(e.title)}</b> ${en ? stage.en : stage.ru}.`,
    '',
    `📅 ${esc(e.dateText)}`,
    `📍 ${esc(e.place)}`,
    ...(e.details ? ['', esc(e.details)] : []),
    '',
    en ? `You are registered: ${esc(r.name)}, ${peopleEn(n)}.` : `Вы записаны: ${esc(r.name)}, ${peopleRu(n)}.`,
    en
      ? 'Plans changed? Tap the button to change or cancel your registration.'
      : 'Если планы изменились, нажмите кнопку: запись можно изменить или отменить.',
  ].join('\n')
}

// → { ok, stage, sent, failed }. Never throws. The row is claimed BEFORE the
// message goes out, so two runs at once still give one message. The claim is
// released only on 429; after any other failure admins see «не дошло».
export async function sendEventReminders(now = Date.now()) {
  const out = { ok: true, stage: null, sent: 0, failed: 0 }
  try {
    const stage = reminderStage(now)
    if (!stage) return out
    out.stage = stage.key
    const started = Date.now()
    const db = getDb()
    const notYet = `reminded.is.null,reminded.neq.${stage.key}`
    const { data, error } = await db.from('tg_event_regs')
      .select('telegram_user_id, name, guests, lang, reminded')
      .eq('event', TOWER_EVENT.slug).eq('status', 'registered')
      .lt('created_at', `${stage.from}T05:00:00Z`)
      .or(notYet).order('created_at', { ascending: true }).limit(REMIND_BATCH)
    if (error) throw new Error(error.message)
    for (const r of data || []) {
      if (Date.now() - started > REMIND_BUDGET_MS) break
      const patch = (v) => db.from('tg_event_regs').update(v)
        .eq('event', TOWER_EVENT.slug).eq('telegram_user_id', r.telegram_user_id)
      const claim = await patch({ reminded: stage.key, remind_failed: false })
        .eq('status', 'registered').or(notYet).select('telegram_user_id')
      if (claim.error) throw new Error(claim.error.message)
      if (!claim.data?.length) continue
      const en = r.lang === 'en'
      const url = await appLink(en ? 'event_en' : 'event')
      const m = await dm(r.telegram_user_id, reminderText(stage, r), [[{ text: en ? 'My registration' : 'Моя запись', url }]])
      if (m.ok) {
        out.sent++
        continue
      }
      if (m.error_code === 429) {
        await patch({ reminded: r.reminded || null })
        break
      }
      out.failed++
      await patch({ remind_failed: true })
    }
    return out
  } catch (e) {
    console.error('[tower/event] remind:', e?.message || e)
    return { ...out, ok: false, error: e?.message || 'error' }
  }
}

// /admin/tower card: who is coming (phones and e-mails only here).
export async function adminEventInfo() {
  const db = getDb()
  const { data, error } = await db.from('tg_event_regs')
    .select('telegram_user_id, name, guests, state, phone, email, remind_failed, status, created_at, updated_at')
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
    opened: eventOpened(),
    closed: eventClosed(),
    people: live.length,
    going: live.reduce((n, r) => n + Number(r.guests || 0), 0),
    cancelled: rows.length - live.length,
    rows: rows.map((r) => ({
      id: r.telegram_user_id,
      username: names[String(r.telegram_user_id)] || null,
      name: r.name, guests: r.guests, state: r.state, phone: r.phone, email: r.email,
      remindFailed: !!r.remind_failed, status: r.status, at: r.created_at,
    })),
  }
}

// ── «Закрепить пост про ивент» (/admin/tower) ───────────────────────────────
// Text approved by the owner (2026-12-18): do not change it without their OK.
// One message, pinned without a notification next to the app pin. Pressed
// again → the same message is edited; a second one is sent only when Telegram
// says the first is gone.
export const EVENT_PIN_URL = 'https://towerusajobs.com/ivent-5-maya-2027/'
export const EVENT_PIN_TEXT = [
  '<b>Ивенты Tower USA</b>',
  '',
  'У нас будут разные ивенты для индустрии и для людей, которые работают на сотовых вышках в Соединённых Штатах.',
  '',
  'Первый ивент посвящён празднику Tower Technician Appreciation Day. Это день благодарности тем, кто работает на вышках.',
  '',
  '📅 Среда, 5 мая 2027',
  '📍 Агора Техас, Burlington, TX',
  '💵 Вход бесплатный, по регистрации',
  '',
  'Регистрация откроется в феврале 2027. Напишем об этом здесь, в группе.',
].join('\n')
const EVENT_PIN_KEY = 'pinned_event_message'

// → { ok, message_id, edited, pinned, pinError, stored, error? }
export async function pinEventMessage() {
  const st = await getSetting(EVENT_PIN_KEY)
  if (!st.ok) return { ok: false, error: 'База не ответила. Пост не отправлен, попробуйте ещё раз.' }
  let chatId
  try {
    chatId = await resolveChatId()
  } catch (e) {
    return { ok: false, error: 'Группа не найдена: ' + (e?.message || 'unknown') }
  }
  const message = {
    chat_id: chatId,
    text: EVENT_PIN_TEXT,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: 'Подробнее', url: EVENT_PIN_URL }]] },
    link_preview_options: { is_disabled: true },
  }
  const prev = st.value && typeof st.value === 'object' ? st.value : null
  let messageId = null
  let edited = false
  let stored = true
  if (prev && Number(prev.chat_id) === Number(chatId) && Number(prev.message_id) > 0) {
    const e = await tg('editMessageText', { ...message, message_id: Number(prev.message_id) })
    if (e.ok || /not modified/i.test(e.description || '')) {
      messageId = Number(prev.message_id)
      edited = true
    } else if (!/message to edit not found|MESSAGE_ID_INVALID/i.test(e.description || '')) {
      return { ok: false, error: e.description || 'editMessageText failed' }
    }
  }
  if (!messageId) {
    const s = await tg('sendMessage', message)
    if (!s.ok || !s.result?.message_id) return { ok: false, error: s.description || 'sendMessage failed' }
    messageId = s.result.message_id
    const w = await setSetting(EVENT_PIN_KEY, { chat_id: chatId, message_id: messageId })
    stored = !!w.ok
    if (!w.ok) console.warn('[tower-event] pinned message not stored:', w.error)
  }
  const p = await tg('pinChatMessage', { chat_id: chatId, message_id: messageId, disable_notification: true })
  return { ok: true, message_id: messageId, edited, stored, pinned: !!p.ok, pinError: p.ok ? null : (p.description || null) }
}

// Message id for the admin button; null when not posted yet.
export async function eventPinInfo() {
  const st = await getSetting(EVENT_PIN_KEY)
  return st.ok && st.value?.message_id ? { message_id: st.value.message_id } : null
}
