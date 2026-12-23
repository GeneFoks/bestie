// @ts-nocheck
// ============================================================================
// «Вышки в США» — the job board «Работа» in the Mini App.
//
// SERVER-ONLY (service role, bot token via lib/tower.ts). Never import from a
// client component. Imports lib/tower.ts, lib/tower-teams.ts and
// lib/tower-app-shared.ts; only routes import this file
// (app/api/tower/app/jobs, app/api/tower/public/jobs, app/api/tower/admin,
// app/api/tower/sweep).
//
// Listings (tg_listings, lib/migration_tower_jobs.sql): vacancies (hiring) and
// «ищу работу» (seeking). Everyone with valid initData sees open listings with
// the author's contacts. Publishing / editing / renewing needs a paid plan in
// the group — the SAME «member» as the paywall and the review gate
// (hasMembership in lib/tower.ts) — or being the group creator / an admin.
// No Bestie link needed. Contact: the poster's OWN verified @username from
// initData (never typed) + an optional phone.
//
// Lifetime: 30 days from creation / «Продлить»; expired listings leave the
// board (status stays 'open', expires_at in the past). Close → 'closed',
// moderator «Скрыть» → 'hidden'. Limits: 3 open per author, 5 created per
// 24 h, «Продлить» once per 3 days (moderators: no open / daily limit).
//
// Admin plan (or a group creator / admin): a NEW vacancy is boosted — 📢, top
// of the board for 7 days — and posted ONCE to the group with the url button
// «Открыть вакансию» = appLink('job_<id>'). The post then follows the listing:
// edit → updated; close / hide / expiry → «Вакансия закрыта: …».
// A vacancy posted on Basic can be boosted once later, after the upgrade to
// Admin («Опубликовать в группе», action 'boost').
//
// «Скрыть» = the group creator or an administrator with real rights (delete
// messages / ban). The paid Admin badge («Реклама», only can_manage_chat) is
// NOT a moderator.
//
// Open listings are also shown on the open «Вышки США» site (publicJobs): no
// sign-in, so never a phone, a description or the author's name — see there.
//
// No table yet → the board and «Мои объявления» answer ready:false, every
// other call code 'soon'; nothing else in the app is affected.
// ============================================================================
import {
  getDb, tg, esc, fmtDate, appLink, botUsername, resolveChatId, memberStatus, hasMembership, payUrl,
  isMissingSchema, isMembershipRow, PLANS,
} from '@/lib/tower'
import { ratingsFor, peopleByIds, plainName, pagedRows, hiddenIds } from '@/lib/tower-teams'
import {
  validateListing, LISTING_KINDS, LISTING_LIMITS, SKILLS, SKILL_CODES, US_STATES, STATE_CODES,
} from '@/lib/tower-app-shared'

const L = LISTING_LIMITS
const DAY = 24 * 3600 * 1000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USERNAME_RE = /^[A-Za-z0-9_]{1,64}$/
const PAGE_SIZE = 30
const MAX_OFFSET = 5000
const BOARD_MAX = 2000
const BOARD_TTL_MS = 20 * 1000
const ROLE_TTL_MS = 60 * 1000
const GROUP_DESC_MAX = 300
const PUBLIC_MAX = 50 // per kind, on the open site
const GROUP_BUTTON = 'Открыть вакансию'

const CARD_COLS = 'id, author_telegram_id, kind, title, company, states, city, skills, pay, per_diem, duration, ' +
  'description, contact_username, contact_phone, boosted, boosted_at, created_at, bumped_at, expires_at'
const FULL_COLS = 'id, chat_id, author_telegram_id, kind, title, company, states, city, skills, pay, per_diem, ' +
  'duration, description, contact_username, contact_phone, status, boosted, boosted_at, created_at, updated_at, bumped_at, ' +
  'expires_at, group_chat_id, group_message_id'

// ── Texts ───────────────────────────────────────────────────────────────────
const GENERIC = '⚠️ Не получилось — попробуй ещё раз.'
const BAD_REQUEST = 'Неверный запрос.'
const SOON = 'Раздел «Работа» скоро откроется.'
const NOT_FOUND = 'Объявление не найдено.'
const GONE = 'Объявление закрыто или больше не доступно.'
const GATE_TEXT = `Размещать объявления можно с подпиской от $${PLANS.basic.priceUsd}/мес.`
const GATE_ADMIN_TEXT = `Вакансии в группе публикуются с подпиской Admin — $${PLANS.admin.priceUsd}/мес.`
const BOOST_ONLY_OPEN = 'Опубликовать в группе можно только открытую вакансию.'
const BOOST_DONE = 'Эта вакансия уже публиковалась в группе.'
const GROUP_FAILED = '⚠️ Не получилось опубликовать в группе — попробуй чуть позже.'
const CHECK_FAILED = '⚠️ Не удалось проверить подписку — попробуй чуть позже.'
const CHECK_ROLE = '⚠️ Не удалось проверить права в группе — попробуй чуть позже.'
const ONLY_AUTHOR = 'Это может сделать только автор объявления.'
const ONLY_ADMINS = 'Скрывать объявления могут только админы группы.'
const HIDDEN_TEXT = 'Объявление скрыто модератором — изменить его нельзя.'
const CLOSED_TEXT = 'Объявление закрыто — размести новое.'
const INVALID_TEXT = 'Проверь поля объявления.'
const LIMIT_OPEN = `Открытых объявлений может быть не больше ${L.MAX_OPEN} — закрой одно из старых.`
const LIMIT_DAY = `За сутки можно разместить не больше ${L.MAX_PER_DAY} объявлений — попробуй завтра.`
const tooSoon = (iso) => `Продлевать можно раз в ${L.RENEW_DAYS} дня — следующий раз с ${fmtDate(iso)}.`

// ── Helpers ─────────────────────────────────────────────────────────────────
const STATE_NAME = {}
US_STATES.forEach((x) => { STATE_NAME[x.code] = x.name })
const SKILL_LABEL = {}
SKILLS.forEach((x) => { SKILL_LABEL[x.code] = x.label })

const round1 = (x) => Math.round(Number(x || 0) * 10) / 10
const badRequest = (error = BAD_REQUEST) => ({ ok: false, code: 'bad_request', error })
const soonErr = () => ({ ok: false, code: 'soon', error: SOON })
const plusDays = (ms, days) => new Date(ms + days * DAY).toISOString()
const uniqIds = (ids) => Array.from(new Set((ids || []).map(Number).filter((x) => Number.isSafeInteger(x) && x > 0)))
const normQ = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
const ownStates = (a) => (Array.isArray(a) ? a.filter((c) => STATE_CODES.includes(c)) : [])
const ownSkills = (a) => (Array.isArray(a) ? a.filter((c) => SKILL_CODES.includes(c)) : [])
// The poster's own verified @username (initData) — the only Telegram contact
// ever stored; same rule as validateListing and the DB CHECK.
const ownUsername = (user) => (typeof user?.username === 'string' && USERNAME_RE.test(user.username) ? user.username : null)

// 'open' | 'expired' | 'closed' | 'hidden'
function statusOf(r, now = Date.now()) {
  if (r?.status === 'open') return Date.parse(r.expires_at || '') > now ? 'open' : 'expired'
  return r?.status === 'hidden' ? 'hidden' : 'closed'
}

function cutText(s, n) {
  const t = String(s || '').replace(/\n{2,}/g, '\n').trim()
  const a = Array.from(t)
  return a.length > n ? a.slice(0, n).join('').trimEnd() + '…' : t
}

// ── Migration probe ─────────────────────────────────────────────────────────
// true once tg_listings exists (cached for good); false for 60 s when it is
// missing; false WITHOUT caching on other DB errors. Never throws.
let jobsOk = false
let jobsMissingAt = 0

export async function jobsReady() {
  if (jobsOk) return true
  if (jobsMissingAt && Date.now() - jobsMissingAt < 60 * 1000) return false
  try {
    const { error } = await getDb().from('tg_listings').select('id, boosted_at, group_message_id').limit(1)
    if (!error) {
      jobsOk = true
      return true
    }
    if (isMissingSchema(error)) jobsMissingAt = Date.now()
    else console.warn('[tower/jobs] schema probe:', error.message)
    return false
  } catch {
    return false
  }
}

// Wraps an app* body: table check first (notReady() answers without it),
// errors → { code:'error' }.
async function guarded(name, fn, notReady = soonErr) {
  try {
    if (!(await jobsReady())) return notReady()
    return await fn()
  } catch (e) {
    console.error(`[tower/jobs] ${name}:`, e?.message || e)
    return { ok: false, code: 'error', error: GENERIC }
  }
}

// ── Who may do what ─────────────────────────────────────────────────────────
// The person's place in the group. staff = creator | administrator (the paid
// Admin badge too); moderator = creator | an administrator with real rights.
// → { ok, staff, moderator } (ok:false = Telegram could not answer).
// Definite answers cached 60 s per person; fresh = skip the cache.
const roleCache = new Map()

async function chatRole(tgId, fresh = false) {
  const key = String(tgId)
  if (!fresh) {
    const hit = roleCache.get(key)
    if (hit && Date.now() - hit.at < ROLE_TTL_MS) return hit.role
  }
  let role = { ok: false, staff: false, moderator: false }
  try {
    const m = await memberStatus(await resolveChatId(), Number(tgId))
    if (m.ok) {
      const st = m.status
      const rights = !!m.member?.can_delete_messages || !!m.member?.can_restrict_members
      role = {
        ok: true,
        staff: st === 'creator' || st === 'administrator',
        moderator: st === 'creator' || (st === 'administrator' && rights),
      }
    }
  } catch {}
  if (role.ok) {
    if (roleCache.size > 2000) roleCache.clear()
    roleCache.set(key, { at: Date.now(), role })
  } else {
    roleCache.delete(key)
  }
  return role
}

// May this person publish? allowed = a paid plan (THE member definition) or
// group staff. groupPost = Admin plan or staff → vacancies go to the group.
// unknown = not allowed, but only because a check failed.
async function posterAccess(user, { fresh = false }: any = {}) {
  const id = Number(user.id)
  const [mem, role] = await Promise.all([hasMembership(id), chatRole(id, fresh)])
  const member = mem.member === true
  const allowed = member || role.staff
  return {
    allowed,
    unknown: !allowed && (mem.member === null || !role.ok),
    member,
    plan: member ? (mem.plan || 'basic') : null,
    staff: role.staff,
    moderator: role.moderator,
    groupPost: (member && mem.plan === 'admin') || role.staff,
  }
}

// The personal pay link (same as the review gate's). null when it can't be made.
async function payLinkFor(user) {
  try {
    return payUrl({ u: user.id, c: await resolveChatId(), n: user.first_name || undefined, un: user.username || undefined })
  } catch {
    return null
  }
}

// → { open: live open listings, today: created in the last 24 h }
async function usageOf(uid) {
  const db = getDb()
  const nowIso = new Date().toISOString()
  const dayAgo = new Date(Date.now() - DAY).toISOString()
  const [open, today] = await Promise.all([
    db.from('tg_listings').select('id', { count: 'exact', head: true })
      .eq('author_telegram_id', uid).eq('status', 'open').gt('expires_at', nowIso),
    db.from('tg_listings').select('id', { count: 'exact', head: true })
      .eq('author_telegram_id', uid).gt('created_at', dayAgo),
  ])
  if (open.error || today.error) throw new Error('tg_listings count: ' + (open.error || today.error).message)
  return { open: open.count || 0, today: today.count || 0 }
}

// The «may I publish» answer for the app (GET jobs?view=post, and the gate error).
async function postOut(access, user, usage = null) {
  const bot = await botUsername()
  return {
    allowed: access.allowed,
    unknown: access.unknown,
    plan: access.plan,
    staff: access.staff,
    moderator: access.moderator,
    groupPost: access.groupPost,
    username: ownUsername(user),
    pay: !access.allowed && !access.unknown ? await payLinkFor(user) : null,
    bot: `https://t.me/${bot}?start=join`,
    manage: `https://t.me/${bot}?start=manage`,
    prices: { basic: PLANS.basic.priceUsd, admin: PLANS.admin.priceUsd },
    usage,
  }
}

async function gateErr(access, user) {
  return { ok: false, code: 'gate', error: access.unknown ? CHECK_FAILED : GATE_TEXT, post: await postOut(access, user) }
}

// ── Authors (trust signal: ⭐ from the existing reviews) ────────────────────
// Best effort: a failed read never breaks the board (no rating instead). People
// who turned off «Показывать меня в рейтинге» show no rating.
async function authorsOf(ids) {
  const list = uniqIds(ids)
  const [people, ratings, hidden] = await Promise.all([
    peopleByIds(list).catch(() => ({})),
    ratingsFor(list).catch(() => ({})),
    hiddenIds(list).catch(() => new Set(list.map(String))),
  ])
  return (id) => {
    const p = people[String(id)]
    const r = hidden.has(String(id)) ? null : ratings[String(id)]
    return {
      id: Number(id),
      name: plainName(p, id),
      username: p?.username || null,
      avg: r && r.count ? round1(r.avg) : null,
      count: r?.count || 0,
    }
  }
}

// ── The board (cached 20 s per instance, cleared by every write) ───────────
let boardCache = null
let boardGen = 0
let boardBuild = null

// A write on this instance: the next read builds a fresh board (an in-flight
// build from before the write is neither cached nor handed out again).
export function invalidateBoard() {
  boardCache = null
  boardBuild = null
  boardGen += 1
}

async function buildBoard() {
  const db = getDb()
  const nowIso = new Date().toISOString()
  const rows = await pagedRows(() => db.from('tg_listings')
    .select(CARD_COLS)
    .eq('status', 'open')
    .gt('expires_at', nowIso)
    .order('bumped_at', { ascending: false })
    .order('id', { ascending: true }), BOARD_MAX)
  const who = await authorsOf(rows.map((r) => r.author_telegram_id))
  return rows.map((r) => {
    const author = who(r.author_telegram_id)
    const states = ownStates(r.states)
    const skills = ownSkills(r.skills)
    return {
      id: r.id,
      kind: r.kind,
      title: r.title,
      company: r.company || null,
      states,
      city: r.city || null,
      skills,
      pay: r.pay,
      perDiem: r.per_diem || null,
      boosted: !!r.boosted,
      createdAt: r.created_at,
      bumpedAt: r.bumped_at,
      author,
      // Only for publicJobs — cardOut does not pass them on.
      _author: Number(r.author_telegram_id),
      _duration: r.duration || null,
      _username: r.contact_username || null,
      _hasPhone: !!r.contact_phone,
      _boosted: r.boosted ? Date.parse(r.boosted_at || r.created_at) || 0 : 0,
      _bumped: Math.max(Date.parse(r.bumped_at) || 0, r.boosted ? Date.parse(r.boosted_at) || 0 : 0),
      _exp: Date.parse(r.expires_at) || 0,
      _q: normQ([
        r.title, r.company, r.city, r.pay, r.per_diem, r.duration, r.description, r.contact_username, author.name,
        ...states, ...states.map((c) => STATE_NAME[c] || ''), ...skills.map((c) => SKILL_LABEL[c] || ''),
      ].filter(Boolean).join(' ')),
    }
  })
}

async function board() {
  if (boardCache && Date.now() - boardCache.at < BOARD_TTL_MS) return boardCache.list
  if (!boardBuild) {
    const gen = boardGen
    const build = buildBoard()
    boardBuild = build
    build.then((list) => {
      if (gen === boardGen) boardCache = { at: Date.now(), list }
    }, () => {}).then(() => { if (boardBuild === build) boardBuild = null })
  }
  return boardBuild
}

function cardOut(l) {
  return {
    id: l.id,
    kind: l.kind,
    title: l.title,
    company: l.company,
    states: l.states,
    city: l.city,
    skills: l.skills,
    pay: l.pay,
    perDiem: l.perDiem,
    boosted: l.boosted,
    createdAt: l.createdAt,
    bumpedAt: l.bumpedAt,
    author: l.author,
  }
}

// Vacancies boosted less than 7 days ago first, then newest bump first.
function boardOrder(now) {
  const top = (l) => (l.boosted && now - l._boosted < L.BOOST_DAYS * DAY ? 1 : 0)
  return (a, b) => top(b) - top(a) || b._bumped - a._bumped || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

// GET ?kind=hiring|seeking &state &skill &q &offset
// A listing without states means «любой штат» → it matches every state filter.
export async function appJobs(user, params) {
  return guarded('board', async () => {
    const get = (k) => String(params?.get?.(k) || '').trim()
    const kind = LISTING_KINDS.includes(get('kind')) ? get('kind') : 'hiring'
    const skill = SKILL_CODES.includes(get('skill')) ? get('skill') : ''
    const st = get('state').toUpperCase()
    const state = STATE_CODES.includes(st) ? st : ''
    const words = normQ(get('q').slice(0, 64).replace(/^@/, '')).split(' ').filter(Boolean).slice(0, 6)
    const off = Number(get('offset') || 0)
    const offset = Number.isInteger(off) ? Math.max(0, Math.min(MAX_OFFSET, off)) : 0
    const now = Date.now()
    const list = (await board()).filter((l) =>
      l.kind === kind && l._exp > now &&
      (!state || !l.states.length || l.states.includes(state)) &&
      (!skill || l.skills.includes(skill)) &&
      words.every((w) => l._q.includes(w)))
    list.sort(boardOrder(now))
    return {
      ok: true,
      ready: true,
      listings: list.slice(offset, offset + PAGE_SIZE).map(cardOut),
      total: list.length,
      more: offset + PAGE_SIZE < list.length,
    }
  }, () => ({ ok: true, ready: false, listings: [], total: 0, more: false }))
}

// ── The open site («Вышки США») ─────────────────────────────────────────────
// No sign-in: anyone on the internet reads this. Only what the form promises
// («на сайте видно…»): title, pay, place, term and the Telegram contact. Never
// the phone (only that there is one), the description or the author's name.
// subscriber: the author pays for the group (the form says it is shown).
// A phone typed into a visible field is cut out too.
const PHONE_LIKE_RE = /\+?\(?\d(?:[\s().‐-―-]*\d){9,14}/g
const noPhone = (s) => (s ? String(s).replace(PHONE_LIKE_RE, '[телефон в приложении]') : null)

// Which of these authors pay for the group (any plan). Group admins may post
// without a plan → no mark. Couldn't read → nobody is marked, never an error.
async function payingAuthors(ids) {
  if (!ids.length) return new Set()
  try {
    const { data, error } = await getDb().from('tg_subscriptions')
      .select('telegram_user_id, plan, status, paid_until, removed_at, stripe_subscription_id')
      .eq('chat_id', await resolveChatId())
      .eq('livemode', true)
      .in('telegram_user_id', ids)
    if (error) throw new Error(error.message)
    return new Set((data || []).filter(isMembershipRow).map((r) => Number(r.telegram_user_id)))
  } catch (e) {
    console.warn('[tower/jobs] paying authors:', e?.message || e)
    return new Set()
  }
}

export async function publicJobs() {
  return guarded('public', async () => {
    const now = Date.now()
    const live = (await board()).filter((l) => l._exp > now).sort(boardOrder(now))
    const shown = (kind) => live.filter((l) => l.kind === kind).slice(0, PUBLIC_MAX)
    const paying = await payingAuthors([...new Set([...shown('hiring'), ...shown('seeking')].map((l) => l._author))])
    const out = (kind) => Promise.all(shown(kind).map(async (l) => ({
      id: l.id,
      title: noPhone(l.title),
      pay: noPhone(l.pay),
      perDiem: noPhone(l.perDiem),
      states: l.states.map((c) => STATE_NAME[c] || c),
      city: noPhone(l.city),
      duration: noPhone(l._duration),
      telegram: l._username ? `https://t.me/${l._username}` : null,
      hasPhone: l._hasPhone,
      subscriber: paying.has(l._author),
      appUrl: await appLink('job_' + l.id),
    })))
    const [hiring, seeking] = await Promise.all([out('hiring'), out('seeking')])
    return { ok: true, ready: true, hiring, seeking }
  }, () => ({ ok: true, ready: false, hiring: [], seeking: [] }))
}

// ── One listing ─────────────────────────────────────────────────────────────
async function loadListing(id) {
  const { data, error } = await getDb().from('tg_listings').select(FULL_COLS).eq('id', id).maybeSingle()
  if (error) throw new Error('tg_listings read: ' + error.message)
  return data
}

function listingOut(r, author) {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    company: r.company || null,
    states: ownStates(r.states),
    city: r.city || null,
    skills: ownSkills(r.skills),
    pay: r.pay,
    perDiem: r.per_diem || null,
    duration: r.duration || null,
    description: r.description || null,
    contact: { username: r.contact_username || null, phone: r.contact_phone || null },
    status: statusOf(r),
    boosted: !!r.boosted,
    inGroup: !!r.group_message_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    bumpedAt: r.bumped_at,
    expiresAt: r.expires_at,
    author,
  }
}

// GET ?id=<uuid>. Expired / closed / hidden listings: the author and moderators only.
export async function appJob(user, rawId) {
  return guarded('listing', async () => {
    const id = String(rawId || '').toLowerCase()
    if (!UUID_RE.test(id)) return badRequest()
    const row = await loadListing(id)
    if (!row) return { ok: false, code: 'not_found', error: NOT_FOUND }
    const uid = Number(user.id)
    const owner = Number(row.author_telegram_id) === uid
    const status = statusOf(row)
    const moderator = owner ? false : (await chatRole(uid)).moderator
    if (status !== 'open' && !owner && !moderator) return { ok: false, code: 'not_found', error: GONE }
    const who = await authorsOf([row.author_telegram_id])
    const active = status === 'open' || status === 'expired'
    const renewAt = new Date((Date.parse(row.bumped_at) || 0) + L.RENEW_DAYS * DAY).toISOString()
    return {
      ok: true,
      listing: listingOut(row, who(row.author_telegram_id)),
      viewer: {
        owner,
        moderator,
        canEdit: owner && active,
        canClose: owner && active,
        canRenew: owner && active && Date.now() >= Date.parse(renewAt),
        renewAt: owner && active ? renewAt : null,
        canHide: moderator && active,
        canBoost: owner && status === 'open' && row.kind === 'hiring' && !row.boosted, // needs Admin → 'gate_admin'
      },
    }
  })
}

// GET ?view=mine — every own listing, newest first.
export async function appJobsMine(user) {
  return guarded('mine', async () => {
    const { data, error } = await getDb().from('tg_listings')
      .select('id, kind, title, status, boosted, created_at, bumped_at, expires_at')
      .eq('author_telegram_id', Number(user.id))
      .order('created_at', { ascending: false })
      .limit(30)
    if (error) throw new Error('tg_listings mine: ' + error.message)
    return {
      ok: true,
      ready: true,
      listings: (data || []).map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        status: statusOf(r),
        boosted: !!r.boosted,
        createdAt: r.created_at,
        bumpedAt: r.bumped_at,
        expiresAt: r.expires_at,
      })),
    }
  }, () => ({ ok: true, ready: false, listings: [] }))
}

// GET ?view=post — may I publish? (the form asks before it opens)
export async function appJobsPost(user) {
  return guarded('post', async () => {
    const [access, usage] = await Promise.all([posterAccess(user, { fresh: true }), usageOf(Number(user.id))])
    return { ok: true, post: await postOut(access, user, usage) }
  })
}

// ── Actions ─────────────────────────────────────────────────────────────────
// POST { action:'create', clientId, …fields } | { action:'update', id, …fields }
//    | { action:'renew' | 'close' | 'hide' | 'boost', id }
// clientId: a uuid the form makes once when it opens; it becomes the listing's
// id, so a double tap or a retry never creates a second listing (or group post).
export async function appJobAction(user, body) {
  return guarded('action', async () => {
    const b = body || {}
    const a = String(b.action || '')
    if (a === 'create') return createListing(user, b)
    const id = String(b.id || '').toLowerCase()
    if (!UUID_RE.test(id)) return badRequest()
    if (a === 'update') return updateListing(user, id, b)
    if (a === 'renew') return renewListing(user, id)
    if (a === 'close') return closeListing(user, id)
    if (a === 'hide') return hideListing(user, id)
    if (a === 'boost') return boostListing(user, id)
    return badRequest()
  })
}

// The author's own listing. → { row } | { fail }
async function ownRow(user, id) {
  const row = await loadListing(id)
  if (!row) return { fail: { ok: false, code: 'not_found', error: NOT_FOUND } }
  if (Number(row.author_telegram_id) !== Number(user.id)) return { fail: { ok: false, code: 'forbidden', error: ONLY_AUTHOR } }
  return { row }
}

// The listing this clientId already created → the same answer again.
async function createdBefore(uid, clientId) {
  const row = await loadListing(clientId)
  if (!row) return null
  if (Number(row.author_telegram_id) !== uid) return badRequest()
  return { ok: true, id: row.id, boosted: !!row.boosted, groupPosted: row.boosted ? !!row.group_message_id : null, repeat: true }
}

async function createListing(user, b) {
  const uid = Number(user.id)
  const clientId = String(b.clientId || '').toLowerCase()
  if (!UUID_RE.test(clientId)) return badRequest()
  const before = await createdBefore(uid, clientId)
  if (before) return before
  const access = await posterAccess(user, { fresh: true })
  if (!access.allowed) return gateErr(access, user)
  const username = ownUsername(user)
  const v = validateListing(b, { username })
  if (!v.ok) return { ok: false, code: 'invalid', field: v.field, error: v.error }
  if (!access.moderator) {
    const use = await usageOf(uid)
    if (use.open >= L.MAX_OPEN) return { ok: false, code: 'limit', error: LIMIT_OPEN }
    if (use.today >= L.MAX_PER_DAY) return { ok: false, code: 'limit', error: LIMIT_DAY }
  }
  let chatId
  try {
    chatId = await resolveChatId()
  } catch {
    return { ok: false, code: 'error', error: CHECK_FAILED }
  }
  const x = v.value
  const now = Date.now()
  const iso = new Date(now).toISOString()
  const boosted = x.kind === 'hiring' && access.groupPost
  const { data: row, error } = await getDb().from('tg_listings').insert({
    id: clientId,
    chat_id: chatId,
    author_telegram_id: uid,
    kind: x.kind,
    title: x.title,
    company: x.company,
    states: x.states,
    city: x.city,
    skills: x.skills,
    pay: x.pay,
    per_diem: x.perDiem,
    duration: x.duration,
    description: x.description,
    contact_username: username,
    contact_phone: x.phone,
    status: 'open',
    boosted,
    boosted_at: boosted ? iso : null,
    created_at: iso,
    updated_at: iso,
    bumped_at: iso,
    expires_at: plusDays(now, L.LIFETIME_DAYS),
  }).select(FULL_COLS).single()
  if (error) {
    if (error.code === '23505') { // the same tap twice: the other request won
      const same = await createdBefore(uid, clientId)
      if (same) return same
    }
    if (error.code === '23514') return { ok: false, code: 'invalid', field: null, error: INVALID_TEXT }
    throw new Error('tg_listings insert: ' + error.message)
  }
  invalidateBoard()
  console.log('[tower/jobs] created', row.id, x.kind, boosted ? 'boosted' : '')
  const groupPosted = boosted ? await postToGroup(row) : null
  // Telegram refused the post → not boosted, so «Опубликовать в группе» can retry.
  if (groupPosted === false) await unboost(row.id)
  return { ok: true, id: row.id, boosted: boosted && groupPosted !== false, groupPosted }
}

async function unboost(id) {
  const { error } = await getDb().from('tg_listings').update({ boosted: false, boosted_at: null }).eq('id', id)
  if (error) console.warn('[tower/jobs] unboost:', error.message)
  invalidateBoard()
}

// «Опубликовать в группе»: an open vacancy created on Basic, after the upgrade
// to Admin. Once per listing (the conditional update claims it).
async function boostListing(user, id) {
  const own = await ownRow(user, id)
  if (own.fail) return own.fail
  const row = own.row
  if (row.kind !== 'hiring' || statusOf(row) !== 'open') return { ok: false, code: 'closed', error: BOOST_ONLY_OPEN }
  if (row.boosted) return { ok: false, code: 'done', error: BOOST_DONE }
  const access = await posterAccess(user, { fresh: true })
  if (!access.allowed) return gateErr(access, user)
  if (!access.groupPost) return { ok: false, code: 'gate_admin', error: GATE_ADMIN_TEXT, post: await postOut(access, user) }
  const { data, error } = await getDb().from('tg_listings')
    .update({ boosted: true, boosted_at: new Date().toISOString() })
    .eq('id', id).eq('author_telegram_id', Number(user.id)).eq('status', 'open').eq('boosted', false)
    .select(FULL_COLS).maybeSingle()
  if (error) throw new Error('tg_listings boost: ' + error.message)
  if (!data) return { ok: false, code: 'done', error: BOOST_DONE }
  invalidateBoard()
  if (!(await postToGroup(data))) {
    await unboost(id)
    return { ok: false, code: 'error', error: GROUP_FAILED }
  }
  console.log('[tower/jobs] boosted', id)
  return { ok: true, id, boosted: true, groupPosted: true }
}

async function updateListing(user, id, b) {
  const own = await ownRow(user, id)
  if (own.fail) return own.fail
  const row = own.row
  if (row.status === 'hidden') return { ok: false, code: 'hidden', error: HIDDEN_TEXT }
  if (row.status !== 'open') return { ok: false, code: 'closed', error: CLOSED_TEXT }
  const access = await posterAccess(user, { fresh: true })
  if (!access.allowed) return gateErr(access, user)
  // kind never changes after creation.
  const username = ownUsername(user)
  const v = validateListing({ ...b, kind: row.kind }, { username })
  if (!v.ok) return { ok: false, code: 'invalid', field: v.field, error: v.error }
  const x = v.value
  const { data, error } = await getDb().from('tg_listings').update({
    title: x.title,
    company: x.company,
    states: x.states,
    city: x.city,
    skills: x.skills,
    pay: x.pay,
    per_diem: x.perDiem,
    duration: x.duration,
    description: x.description,
    contact_username: username,
    contact_phone: x.phone,
    updated_at: new Date().toISOString(),
  }).eq('id', id).eq('author_telegram_id', Number(user.id)).eq('status', 'open')
    .select(FULL_COLS).maybeSingle()
  if (error) {
    if (error.code === '23514') return { ok: false, code: 'invalid', field: null, error: INVALID_TEXT }
    throw new Error('tg_listings update: ' + error.message)
  }
  if (!data) return { ok: false, code: 'closed', error: CLOSED_TEXT } // closed / hidden in between
  invalidateBoard()
  if (data.group_message_id) await syncGroupPost(data)
  return { ok: true, id: data.id }
}

async function renewListing(user, id) {
  const own = await ownRow(user, id)
  if (own.fail) return own.fail
  const row = own.row
  if (row.status === 'hidden') return { ok: false, code: 'hidden', error: HIDDEN_TEXT }
  if (row.status !== 'open') return { ok: false, code: 'closed', error: CLOSED_TEXT }
  const renewAt = (Date.parse(row.bumped_at) || 0) + L.RENEW_DAYS * DAY
  if (Date.now() < renewAt) return { ok: false, code: 'too_soon', error: tooSoon(new Date(renewAt).toISOString()) }
  const access = await posterAccess(user, { fresh: true })
  if (!access.allowed) return gateErr(access, user)
  const wasExpired = statusOf(row) === 'expired'
  if (wasExpired && !access.moderator && (await usageOf(Number(user.id))).open >= L.MAX_OPEN) {
    return { ok: false, code: 'limit', error: LIMIT_OPEN }
  }
  const now = Date.now()
  const iso = new Date(now).toISOString()
  const { data, error } = await getDb().from('tg_listings')
    .update({ bumped_at: iso, expires_at: plusDays(now, L.LIFETIME_DAYS), updated_at: iso })
    .eq('id', id).eq('author_telegram_id', Number(user.id)).eq('status', 'open')
    .select(FULL_COLS).maybeSingle()
  if (error) throw new Error('tg_listings renew: ' + error.message)
  if (!data) return { ok: false, code: 'closed', error: CLOSED_TEXT }
  invalidateBoard()
  // The expired post said «Вакансия закрыта» → the vacancy is back.
  if (wasExpired && data.group_message_id) await syncGroupPost(data)
  return { ok: true, id: data.id, expiresAt: data.expires_at }
}

async function closeListing(user, id) {
  const own = await ownRow(user, id)
  if (own.fail) return own.fail
  const row = own.row
  if (row.status === 'closed') return { ok: true, id }
  if (row.status === 'hidden') return { ok: false, code: 'hidden', error: HIDDEN_TEXT }
  const { data, error } = await getDb().from('tg_listings')
    .update({ status: 'closed', updated_at: new Date().toISOString() })
    .eq('id', id).eq('author_telegram_id', Number(user.id)).eq('status', 'open')
    .select(FULL_COLS).maybeSingle()
  if (error) throw new Error('tg_listings close: ' + error.message)
  invalidateBoard()
  if (data?.group_message_id) await syncGroupPost(data)
  console.log('[tower/jobs] closed', id)
  return { ok: true, id }
}

async function hideListing(user, id) {
  const role = await chatRole(Number(user.id), true)
  if (!role.moderator) return { ok: false, code: 'forbidden', error: role.ok ? ONLY_ADMINS : CHECK_ROLE }
  const r = await setListingHidden(id, true)
  if (!r.ok) {
    if (r.status === 404) return { ok: false, code: 'not_found', error: NOT_FOUND }
    if (r.status === 409) return { ok: false, code: 'closed', error: r.error }
    throw new Error('hide: ' + r.error)
  }
  console.log('[tower/jobs] hidden', id, 'by', Number(user.id))
  return { ok: true, id, status: r.listingStatus }
}

// «Скрыть» / «Показать» (the app's moderators and /admin/tower). Only open ↔
// hidden; a closed listing stays closed. The group post follows.
// → { ok:true, id, listingStatus, group_message } | { ok:false, status (HTTP), error }
export async function setListingHidden(rawId, hidden) {
  const id = String(rawId || '').toLowerCase()
  if (!UUID_RE.test(id)) return { ok: false, status: 400, error: 'Bad id' }
  if (!(await jobsReady())) return { ok: false, status: 503, error: 'Нет таблицы tg_listings — выполните lib/migration_tower_jobs.sql' }
  const { data, error } = await getDb().from('tg_listings')
    .update({ status: hidden ? 'hidden' : 'open', updated_at: new Date().toISOString() })
    .eq('id', id).eq('status', hidden ? 'open' : 'hidden')
    .select(FULL_COLS).maybeSingle()
  if (error) return { ok: false, status: 500, error: error.message }
  if (!data) {
    const cur = await loadListing(id).catch(() => null)
    if (!cur) return { ok: false, status: 404, error: 'Объявление не найдено' }
    if (cur.status === (hidden ? 'hidden' : 'open')) return { ok: true, id, listingStatus: statusOf(cur), group_message: null }
    return { ok: false, status: 409, error: 'Объявление закрыто автором' }
  }
  invalidateBoard()
  const groupMessage = await syncGroupPost(data)
  return { ok: true, id: data.id, listingStatus: statusOf(data), group_message: groupMessage }
}

// ── The bot's post in the group ─────────────────────────────────────────────
function whereLine(r) {
  const states = ownStates(r.states).map((c) => STATE_NAME[c] || c).join(', ')
  return [r.city, states].filter(Boolean).join(' · ')
}

// The vacancy as the bot posts it (HTML).
function groupPostText(r) {
  const lines = [`📢 <b>Вакансия: ${esc(r.title)}</b>`]
  if (r.company) lines.push(`🏢 ${esc(r.company)}`)
  const where = whereLine(r)
  if (where) lines.push(`📍 ${esc(where)}`)
  lines.push(`💵 ${esc(r.pay)}${r.per_diem ? ` · суточные ${esc(r.per_diem)}` : ''}`)
  if (r.duration) lines.push(`⏳ ${esc(r.duration)}`)
  const skills = ownSkills(r.skills).map((c) => SKILL_LABEL[c]).filter(Boolean)
  if (skills.length) lines.push(`🛠 ${esc(skills.join(', '))}`)
  if (r.description) lines.push('', esc(cutText(r.description, GROUP_DESC_MAX)))
  const contact = [r.contact_username ? '@' + r.contact_username : null, r.contact_phone || null].filter(Boolean).join(' · ')
  if (contact) lines.push('', `✉️ ${esc(contact)}`)
  return lines.join('\n')
}

async function postButtons(id) {
  return { inline_keyboard: [[{ text: GROUP_BUTTON, url: await appLink('job_' + id) }]] }
}

// A new boosted vacancy → ONE post in the group (not pinned, not ephemeral);
// its chat / message id are stored for later edits. → true | false. Never throws.
async function postToGroup(row) {
  try {
    const chatId = Number(row.chat_id)
    const s = await tg('sendMessage', {
      chat_id: chatId,
      text: groupPostText(row),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: await postButtons(row.id),
    })
    if (!s.ok || !s.result?.message_id) {
      console.warn('[tower/jobs] group post failed:', s.description)
      return false
    }
    const { error } = await getDb().from('tg_listings')
      .update({ group_chat_id: chatId, group_message_id: s.result.message_id })
      .eq('id', row.id)
    if (error) console.warn('[tower/jobs] group message id not stored:', error.message)
    return true
  } catch (e) {
    console.warn('[tower/jobs] group post:', e?.message || e)
    return false
  }
}

// The post follows the listing: live → the vacancy + button; closed / hidden
// / expired → one line «Вакансия закрыта: …» (no button). Touches only the
// bot's own message. → 'edited' | 'closed' | 'failed' | null (no post). Never throws.
async function syncGroupPost(r) {
  try {
    if (!r?.group_chat_id || !r?.group_message_id) return null
    const same = (x) => x.ok || /not modified/i.test(x.description || '')
    const base = { chat_id: Number(r.group_chat_id), message_id: Number(r.group_message_id) }
    if (statusOf(r) === 'open') {
      const e = await tg('editMessageText', {
        ...base,
        text: groupPostText(r),
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: await postButtons(r.id),
      })
      if (!same(e)) console.warn('[tower/jobs] group post edit failed:', e.description)
      return same(e) ? 'edited' : 'failed'
    }
    // Plain text, no parse_mode, no reply_markup → the button goes away.
    const e = await tg('editMessageText', { ...base, text: `Вакансия закрыта: ${r.title}` })
    if (!same(e)) console.warn('[tower/jobs] group post edit failed:', e.description)
    return same(e) ? 'closed' : 'failed'
  } catch (e) {
    console.warn('[tower/jobs] group post sync:', e?.message || e)
    return 'failed'
  }
}

// Daily (app/api/tower/sweep): posts of vacancies that expired in the last
// 48 h → «Вакансия закрыта: …» («Продлить» restores them). Never throws.
export async function sweepListingPosts({ max = 10 }: any = {}) {
  try {
    if (!(await jobsReady())) return { skipped: true }
    const now = Date.now()
    const { data, error } = await getDb().from('tg_listings')
      .select(FULL_COLS)
      .eq('status', 'open')
      .not('group_message_id', 'is', null)
      .lte('expires_at', new Date(now).toISOString())
      .gt('expires_at', new Date(now - 2 * DAY).toISOString())
      .order('expires_at', { ascending: true })
      .limit(Math.max(1, Math.min(50, Number(max) || 10)))
    if (error) return { error: error.message }
    let edited = 0
    let failed = 0
    for (const r of data || []) {
      const res = await syncGroupPost(r)
      if (res === 'closed') edited += 1
      else if (res === 'failed') failed += 1
    }
    return { edited, failed }
  } catch (e) {
    return { error: e?.message || 'error' }
  }
}

// ── /admin/tower «📋 Объявления» ────────────────────────────────────────────
// → { ready:false } | { ready:true, counts:{ hiring, seeking, expired, closed, hidden },
//     listings:[{ id, kind, title, status, boosted, inGroup, created_at, expires_at, author:{ id, name, username } }] }
// hiring / seeking = open right now. Throws on DB errors (the route catches).
export async function adminListings() {
  if (!(await jobsReady())) return { ready: false }
  const db = getDb()
  const nowIso = new Date().toISOString()
  const head = () => db.from('tg_listings').select('id', { count: 'exact', head: true })
  const [hiring, seeking, expired, closed, hidden, recent] = await Promise.all([
    head().eq('status', 'open').eq('kind', 'hiring').gt('expires_at', nowIso),
    head().eq('status', 'open').eq('kind', 'seeking').gt('expires_at', nowIso),
    head().eq('status', 'open').lte('expires_at', nowIso),
    head().eq('status', 'closed'),
    head().eq('status', 'hidden'),
    db.from('tg_listings')
      .select('id, author_telegram_id, kind, title, status, boosted, created_at, expires_at, group_message_id')
      .order('created_at', { ascending: false })
      .limit(30),
  ])
  if (recent.error) throw new Error('tg_listings: ' + recent.error.message)
  const rows = recent.data || []
  const people = await peopleByIds(rows.map((r) => r.author_telegram_id)).catch(() => ({}))
  return {
    ready: true,
    counts: {
      hiring: hiring.count || 0,
      seeking: seeking.count || 0,
      expired: expired.count || 0,
      closed: closed.count || 0,
      hidden: hidden.count || 0,
    },
    listings: rows.map((r) => {
      const p = people[String(r.author_telegram_id)]
      return {
        id: r.id,
        kind: r.kind,
        title: r.title,
        status: statusOf(r),
        boosted: !!r.boosted,
        inGroup: !!r.group_message_id,
        created_at: r.created_at,
        expires_at: r.expires_at,
        author: { id: Number(r.author_telegram_id), name: plainName(p, r.author_telegram_id), username: p?.username || null },
      }
    }),
  }
}

// ── «Ищу работу» from the group (lib/tower-seekers.ts) ──────────────────────
// Free, no plan check: the person wrote it in the group and tapped «Да,
// показать». One open seeking listing per person.

// → { ok, open: { id, title } | null, blocked } — blocked: a moderator hid
// their seeking listing in the last 30 days.
export async function seekerState(uid) {
  if (!(await jobsReady())) return { ok: false }
  const { data, error } = await getDb().from('tg_listings')
    .select('id, title, status, created_at, expires_at')
    .eq('author_telegram_id', Number(uid)).eq('kind', 'seeking')
    .order('created_at', { ascending: false }).limit(20)
  if (error) return { ok: false }
  const rows = data || []
  const open = rows.find((r) => statusOf(r) === 'open')
  const since = Date.now() - L.LIFETIME_DAYS * DAY
  return {
    ok: true,
    open: open ? { id: open.id, title: open.title } : null,
    blocked: rows.some((r) => r.status === 'hidden' && Date.parse(r.created_at) > since),
  }
}

// id: a uuid made from the group message, so a double tap creates one listing.
// → { ok:true, id } | { ok:false, code, error }
export async function createSeekerListing(user, { id, title, states, pay, description }) {
  return guarded('seeker', async () => {
    const uid = Number(user.id)
    if (!UUID_RE.test(id)) return badRequest()
    const before = await createdBefore(uid, id)
    if (before) return before
    const username = ownUsername(user)
    const v = validateListing({ kind: 'seeking', title, states, pay, description }, { username })
    if (!v.ok) return { ok: false, code: v.field === 'phone' ? 'username' : 'invalid', error: v.error }
    const now = Date.now()
    const iso = new Date(now).toISOString()
    const x = v.value
    const { error } = await getDb().from('tg_listings').insert({
      id,
      chat_id: await resolveChatId(),
      author_telegram_id: uid,
      kind: 'seeking',
      title: x.title,
      states: x.states,
      pay: x.pay,
      description: x.description,
      contact_username: username,
      status: 'open',
      created_at: iso,
      updated_at: iso,
      bumped_at: iso,
      expires_at: plusDays(now, L.LIFETIME_DAYS),
    })
    if (error) {
      const same = error.code === '23505' ? await createdBefore(uid, id) : null
      if (same) return same
      throw new Error('tg_listings seeker insert: ' + error.message)
    }
    invalidateBoard()
    console.log('[tower/jobs] seeker from the group', id)
    return { ok: true, id }
  })
}
