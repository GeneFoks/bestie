// @ts-nocheck
// ============================================================================
// «Вышки в США» — paid Telegram group (@towerUSA) run by @TowerCrewBot.
//
// SERVER-ONLY. Never import this from a client component: it uses the bot
// token, the Stripe secret key and the Supabase service role.
//
// Flow: the group requires join requests → the bot DMs the requester a signed
// pay link → /tower/join → Stripe Checkout (subscription) → the Stripe webhook
// calls syncSubscription() → the join request is approved. When the
// subscription ends (canceled / unpaid / expired) the person is removed
// (ban + immediate unban, i.e. a kick, never a permanent ban).
//
// Public or private group: for a private group set TOWER_CHAT to the numeric
// id and TOWER_GROUP_URL to a join-request invite link (see /admin/tower).
//
// Safety rules (enforced in syncSubscription):
//   • Only people with a tg_subscriptions row are ever touched.
//   • was_member_before = true → never kicked, at most demoted.
//   • The creator and admins we did not promote are never kicked or demoted.
//   • Someone banned by a human admin is never unbanned by us.
//
// Teams, profiles and reviews live in lib/tower-teams.ts, the review gate and
// the Telegram ↔ Bestie link in lib/tower-access.ts, the Mini App endpoints in
// lib/tower-app.ts, the job board «Работа» in lib/tower-jobs.ts (they import
// this file — never import them from here).
// ============================================================================
import crypto from 'crypto'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { START_PARAM_RE } from '@/lib/tower-app-shared'

// ── Config ──────────────────────────────────────────────────────────────────
// TOWER_CHAT: '@towerUSA' (public group) or the numeric id, e.g. -1001234567890.
// A PRIVATE group has no @username, so it must be the numeric id.
export const TOWER_CHAT = String(process.env.TOWER_CHAT || '@towerUSA').trim()
export const TOWER_CHAT_IS_ID = /^-?\d+$/.test(TOWER_CHAT)
export const SITE = String(process.env.NEXT_PUBLIC_SITE_URL || 'https://bestiehere.com').replace(/\/+$/, '')
export const GROUP_NAME = 'Вышки в США'
// TOWER_GROUP_URL: the link the bot hands out to apply to the group. For a
// private group this is an invite link that creates join requests (made in
// /admin/tower, which also checks it). Only invite-link forms are accepted
// (t.me/+… or t.me/joinchat/…): a t.me/<username> link dies when the group goes
// private, and the freed name can be taken by anyone.
// Forgiving input: quotes, no scheme, http://, telegram.me → https://t.me/…
const RAW_GROUP_URL = String(process.env.TOWER_GROUP_URL || '').trim()
const ENV_GROUP_URL = RAW_GROUP_URL
  .replace(/^['"\s]+|['"\s]+$/g, '')
  .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, 'https://t.me/')
  .replace(/\/+$/, '')
export const GROUP_URL_FROM_ENV = /^https:\/\/t\.me\/(\+|joinchat\/)[\w-]+$/i.test(ENV_GROUP_URL)
export const GROUP_URL_ENV_INVALID = !!RAW_GROUP_URL && !GROUP_URL_FROM_ENV
// Numeric TOWER_CHAT without a valid TOWER_GROUP_URL: never guess t.me/towerUSA
// (dead or someone else's once the group is private) — send people to the bot,
// which shows their status / pay button. /admin/tower shows this as ❌.
export const GROUP_URL_IS_BOT_FALLBACK = !GROUP_URL_FROM_ENV && TOWER_CHAT_IS_ID
export const GROUP_URL = GROUP_URL_FROM_ENV
  ? ENV_GROUP_URL
  : TOWER_CHAT_IS_ID
    ? 'https://t.me/TowerCrewBot?start=join'
    : `https://t.me/${TOWER_CHAT.replace(/^@/, '')}`

// Mini App (/tower/app). TOWER_MINIAPP_URL: the BotFather direct link of the
// Main Mini App (https://t.me/TowerCrewBot) or of a named one
// (https://t.me/TowerCrewBot/app). Set → url buttons in the group open the app
// right over the chat; not set → they open the bot DM, which answers with a
// web_app button. Forgiving input, like TOWER_GROUP_URL.
const RAW_MINIAPP_URL = String(process.env.TOWER_MINIAPP_URL || '').trim()
const ENV_MINIAPP_URL = RAW_MINIAPP_URL
  .replace(/^['"\s]+|['"\s]+$/g, '')
  .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, 'https://t.me/')
  .replace(/[?#].*$/, '')
  .replace(/\/+$/, '')
export const MINIAPP_URL_FROM_ENV = /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}(\/[A-Za-z0-9_]{3,64})?$/.test(ENV_MINIAPP_URL)
export const MINIAPP_URL_ENV_INVALID = !!RAW_MINIAPP_URL && !MINIAPP_URL_FROM_ENV
export const MINIAPP_URL = MINIAPP_URL_FROM_ENV ? ENV_MINIAPP_URL : ''
export const APP_PATH = '/tower/app'

// web_app button URL (private chats only). The route goes in ?go= — an inline
// web_app launch carries no start_param.
export function appUrl(param = '') {
  const p = START_PARAM_RE.test(String(param)) && param !== 'home' ? String(param) : ''
  return `${SITE}${APP_PATH}${p ? '?go=' + p : ''}`
}

// url button for the GROUP (and shareable links): opens the Mini App in place
// when TOWER_MINIAPP_URL is set, else the bot DM (/start app_<param>).
export async function appLink(param = 'home') {
  const p = START_PARAM_RE.test(String(param)) ? String(param) : 'home'
  if (MINIAPP_URL) return `${MINIAPP_URL}?startapp=${p}`
  return `https://t.me/${await botUsername()}?start=${p === 'home' ? 'app' : 'app_' + p}`
}

// The «Приложение» button left of the message field in the bot DM (setChatMenuButton).
export const TOWER_MENU_BUTTON = { type: 'web_app', text: 'Приложение', web_app: { url: `${SITE}${APP_PATH}` } }

export const JOIN_LINK_NAME = 'Вступление через оплату'
export const TOWER_KIND = 'tg_group_sub'
export const GRACE_DAYS = 3
export const ADMIN_TITLE = 'Реклама'
export const PLANS = {
  basic: { lookupKey: 'tower_basic_monthly', label: 'Basic', priceUsd: 10 },
  admin: { lookupKey: 'tower_admin_monthly', label: 'Admin', priceUsd: 30 },
}

// Signed links have a purpose: 'pay' (choose a plan → Checkout), 'manage'
// (Stripe Customer Portal) or 'link' (/tower/link: tie this Telegram to a
// Bestie profile, 30 min). A forwarded pay link must never open someone's portal.
const LINK_TTL_SEC = { pay: 7 * 24 * 3600, manage: 24 * 3600, link: 30 * 60 }

// past_due with an open invoice Stripe stopped retrying for this long → treat as unpaid
// (covers the account-wide «leave subscription past-due» setting).
const PAST_DUE_GIVEUP_DAYS = 7

// Admin welcome / upgrade DM: what the «Работа» board adds to the plan.
const ADMIN_JOBS_LINE = 'Вакансия с доски «Работа» выйдет и в группе, а на доске 7 дней будет первой.'
export const BANNED_TEXT = '⛔ Вы заблокированы в группе — оплата недоступна, напишите админу.'

// Bot webhook setup (/admin/tower → «Подключить бота»). callback_query = inline
// buttons (⭐ оценки, «Мои отзывы», «Моя команда» — lib/tower-teams.ts).
export const TOWER_ALLOWED_UPDATES = ['message', 'edited_message', 'chat_join_request', 'my_chat_member', 'callback_query']
// Menu in the private chat with the bot (default scope).
export const TOWER_COMMANDS = [
  { command: 'start', description: 'Начать / статус подписки' },
  { command: 'app', description: 'Открыть приложение: работа, рейтинг, отзывы, команды' },
  { command: 'jobs', description: 'Работа: вакансии и «ищу работу»' },
  { command: 'profile', description: 'Мой профиль: команда, рейтинг, отзывы' },
  { command: 'review', description: 'Оставить отзыв: /review @username' },
  { command: 'reviews', description: 'Отзывы обо мне' },
  { command: 'access', description: 'Что нужно, чтобы оставлять отзывы' },
  { command: 'link', description: 'Привязать профиль Бести' },
  { command: 'myteam', description: 'Моя команда' },
  { command: 'crew', description: 'Команда: create · join НАЗВАНИЕ · leave · kick @username' },
  { command: 'status', description: 'Статус подписки' },
  { command: 'manage', description: 'Управлять подпиской (тариф, карта, отмена)' },
  { command: 'help', description: 'Все команды бота' },
]
// Menu inside the group (the «/» button). Kept minimal: every command opens
// the Mini App — the group chat stays clean (lib/tower-teams.ts).
export const TOWER_GROUP_COMMANDS = [
  { command: 'app', description: 'Работа, рейтинг, отзывы и команды — откроет приложение' },
  { command: 'jobs', description: 'Вакансии и «ищу работу» — откроет приложение' },
  { command: 'review', description: 'Отзыв (ответом на сообщение) — откроет приложение' },
  { command: 'profile', description: 'Профиль человека (ответом) — откроет приложение' },
]

// Stripe statuses
const ACTIVE_STATUSES = ['active', 'trialing']                 // full access
const LIVE_STATUSES = ['active', 'trialing', 'past_due']       // Stripe still billing → keep access
const REMOVE_STATUSES = ['canceled', 'unpaid', 'incomplete_expired', 'paused']
// 'incomplete' = first payment not finished yet → do nothing
export const isActiveStatus = (s) => ACTIVE_STATUSES.includes(s)
export const isLiveStatus = (s) => LIVE_STATUSES.includes(s)

// Admin rights for paid "Admin" plan: ONLY can_manage_chat (admin badge,
// ignores slow mode). Never invite / restrict / promote / change info / delete.
const RIGHT_KEYS = [
  'is_anonymous', 'can_manage_chat', 'can_delete_messages', 'can_manage_video_chats',
  'can_restrict_members', 'can_promote_members', 'can_change_info', 'can_invite_users',
  'can_post_stories', 'can_edit_stories', 'can_delete_stories',
  'can_post_messages', 'can_edit_messages', 'can_pin_messages', 'can_manage_topics',
]
export const NO_RIGHTS = RIGHT_KEYS.reduce((acc, k) => { acc[k] = false; return acc }, {})
export const ADMIN_RIGHTS = { ...NO_RIGHTS, can_manage_chat: true }

// ── Clients (lazy, so importing this module never throws at build time) ─────
let dbClient = null
export function getDb() {
  if (!dbClient) {
    dbClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    )
  }
  return dbClient
}

let stripeClient = null
export function getStripe() {
  if (!stripeClient) {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY not set')
    stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2023-10-16' })
  }
  return stripeClient
}

// ── Telegram ────────────────────────────────────────────────────────────────
const botToken = () => process.env.TOWER_BOT_TOKEN || ''

function scrub(text) {
  const token = botToken()
  const s = String(text || '')
  return token ? s.split(token).join('***') : s
}

// POST to the Bot API. Never throws; never logs the token.
export async function tg(method, params = {}) {
  const token = botToken()
  if (!token) return { ok: false, error_code: 0, description: 'TOWER_BOT_TOKEN not set' }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    const data = await res.json().catch(() => null)
    if (!data || typeof data !== 'object') {
      return { ok: false, error_code: res.status, description: `HTTP ${res.status}` }
    }
    if (!data.ok && data.description) data.description = scrub(data.description)
    return data
  } catch (e) {
    return { ok: false, error_code: 0, description: 'network: ' + scrub(e?.message || 'fetch failed') }
  }
}

const isTransient = (r) => !r?.ok && (r?.error_code === 0 || r?.error_code === 429 || r?.error_code >= 500)

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function fmtDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/New_York',
    })
  } catch {
    return String(iso).slice(0, 10)
  }
}

// Send a DM (HTML). 403 = the person never started the bot / blocked it → ignore.
export async function dm(chatId, text, buttons = null) {
  const params: any = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  }
  if (buttons && buttons.length) params.reply_markup = { inline_keyboard: buttons }
  const r = await tg('sendMessage', params)
  if (!r.ok && r.error_code === 403) {
    try {
      await getDb().from('tg_bot_users')
        .update({ blocked_at: new Date().toISOString() })
        .eq('telegram_user_id', chatId)
    } catch {}
  }
  return r
}

let botCache = null
export async function getBot() {
  if (botCache) return botCache
  const r = await tg('getMe')
  if (r.ok && r.result) botCache = r.result
  return botCache
}
export async function botUsername() {
  const me = await getBot()
  return me?.username || 'TowerCrewBot'
}

// Group chat ids already in our own rows (newest first, as strings).
// null = the database could not answer. Never throws.
export async function knownChatIds() {
  try {
    const db = getDb()
    const [a, b] = await Promise.all([
      db.from('tg_subscriptions').select('chat_id').order('updated_at', { ascending: false }).limit(50),
      db.from('tg_join_requests').select('chat_id').order('requested_at', { ascending: false }).limit(50),
    ])
    if (a.error || b.error) return null
    const ids = [...(a.data || []), ...(b.data || [])]
      .map((r) => (r?.chat_id == null ? '' : String(r.chat_id)))
      .filter(Boolean)
    return Array.from(new Set(ids))
  } catch {
    return null
  }
}

let chatIdCache = null
export async function resolveChatId() {
  if (chatIdCache) return chatIdCache
  if (TOWER_CHAT_IS_ID) {
    chatIdCache = Number(TOWER_CHAT)
    return chatIdCache
  }
  const r = await tg('getChat', { chat_id: TOWER_CHAT })
  if (!r.ok || !r.result?.id) throw new Error('getChat failed: ' + (r.description || 'unknown'))
  // Fail closed: once the group goes private its @username is free and can be
  // taken by another chat. If our own rows know the group and this is not it,
  // never use it. (Cached only after the check could run.)
  const known = await knownChatIds()
  if (known && known.length && !known.includes(String(r.result.id))) {
    throw new Error('TOWER_CHAT ' + TOWER_CHAT + ' указывает на другой чат — задайте числовой TOWER_CHAT')
  }
  if (known) chatIdCache = r.result.id
  return r.result.id
}

// Works for a public group (@username) and a private one (numeric id only —
// a private group's updates carry no username). Always compares by numeric id,
// never trusts a username match on its own.
export async function isTowerChat(chat) {
  if (!chat || chat.id == null) return false
  const id = Number(chat.id)
  if (!Number.isFinite(id)) return false
  if (TOWER_CHAT_IS_ID) return id === Number(TOWER_CHAT)
  try {
    return id === Number(await resolveChatId())
  } catch {
    return false
  }
}

// Membership in the group. ok:false = Telegram could not answer (unknown).
export async function memberStatus(chatId, userId) {
  const r = await tg('getChatMember', { chat_id: chatId, user_id: userId })
  if (!r.ok) {
    const d = String(r.description || '').toLowerCase()
    if (r.error_code === 400 && (d.includes('user not found') || d.includes('participant_id_invalid') || d.includes('member not found'))) {
      return { ok: true, status: 'left', isMember: false, member: null }
    }
    return { ok: false, status: 'unknown', isMember: false, transient: isTransient(r), error: r.description }
  }
  const st = r.result?.status
  const isMember = st === 'creator' || st === 'administrator' || st === 'member' ||
    (st === 'restricted' && !!r.result?.is_member)
  return { ok: true, status: st, isMember, member: r.result }
}

export async function promoteAdmin(chatId, userId) {
  const r = await tg('promoteChatMember', { chat_id: chatId, user_id: userId, ...ADMIN_RIGHTS })
  if (!r.ok) return { ok: false, error: r.description, transient: isTransient(r) }
  const t = await tg('setChatAdministratorCustomTitle', { chat_id: chatId, user_id: userId, custom_title: ADMIN_TITLE })
  if (!t.ok) console.warn('[tower] custom title failed:', t.description)
  return { ok: true, titleOk: !!t.ok }
}

export async function demote(chatId, userId) {
  const r = await tg('promoteChatMember', { chat_id: chatId, user_id: userId, ...NO_RIGHTS })
  return { ok: !!r.ok, error: r.ok ? undefined : r.description, transient: isTransient(r) }
}

// NOTE: the bot never creates plain invite links — those skip the join request,
// so whoever got one would be inside without paying. Everyone gets in through a
// join request, approved only for their own active subscription. The one link
// it makes (admin-only, for a PRIVATE group) creates join requests, and is
// revoked at once if Telegram did not honour that.
export async function createJoinRequestLink(chatId, source = '') {
  const name = source ? SOURCE_PREFIX + source : JOIN_LINK_NAME
  const r = await tg('createChatInviteLink', {
    chat_id: chatId,
    name,
    creates_join_request: true, // member_limit is not allowed together with this
  })
  if (!r.ok || !r.result?.invite_link) return { ok: false, error: r.description || 'createChatInviteLink failed' }
  if (!r.result.creates_join_request) {
    const rv = await tg('revokeChatInviteLink', { chat_id: chatId, invite_link: r.result.invite_link })
    return { ok: false, error: 'Telegram создал ссылку без одобрения заявок' + (rv.ok ? ' — она сразу отозвана' : ' — отзовите её вручную') }
  }
  return { ok: true, link: r.result.invite_link, name: r.result.name || name, creates_join_request: true }
}

// ── Откуда пришла заявка ────────────────────────────────────────────────────
// Ссылка-метка: invite link с одобрением заявок и именем «src:<метка>».
// По @username (t.me/towerUSA) Telegram ссылку не присылает → 'direct'.
export const SOURCE_PREFIX = 'src:'
export const SOURCE_RE = /^[a-z0-9][a-z0-9-]{1,23}$/
export function joinSource(jr) {
  const name = jr?.invite_link?.name
  if (!jr?.invite_link) return 'direct'
  if (name && name.startsWith(SOURCE_PREFIX)) return name.slice(SOURCE_PREFIX.length).slice(0, 24) || 'link'
  if (name === JOIN_LINK_NAME) return 'bot'
  return 'link'
}

// Banned by a human admin (not our own 60-second kick, which we lift right away).
export function isBannedByAdmin(m) {
  if (!m?.ok || m.status !== 'kicked') return false
  const until = Number(m.member?.until_date || 0)
  return !until || until > Math.floor(Date.now() / 1000) + 120
}

// ── Derived secrets (no extra env vars) ─────────────────────────────────────
function hmacWithToken(label) {
  const token = botToken()
  if (!token) throw new Error('TOWER_BOT_TOKEN not set')
  return crypto.createHmac('sha256', token).update(label).digest()
}

// 64 hex chars — valid for Telegram's secret_token.
export function webhookSecret() {
  if (!botToken()) return ''
  return hmacWithToken('tower-webhook-v1').toString('hex')
}

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''), 'utf8')
  const bb = Buffer.from(String(b ?? ''), 'utf8')
  if (ba.length === 0 || ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

// Signed link payload: { u: telegram user id, c: chat id, k: purpose, n?: first name, un?: username, e: expiry }
export function signLink({ u, c, n, un }: any, purpose = 'pay') {
  const k = purpose === 'manage' ? 'manage' : purpose === 'link' ? 'link' : 'pay'
  const payload: any = { u: Number(u), c: Number(c), k, e: Math.floor(Date.now() / 1000) + LINK_TTL_SEC[k] }
  if (n) payload.n = String(n).slice(0, 64)
  if (un) payload.un = String(un).slice(0, 64)
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', hmacWithToken('tower-link-v1')).update(body).digest('base64url')
  return body + '.' + sig
}

export function verifyLink(token, purpose = 'pay') {
  try {
    if (!botToken() || typeof token !== 'string' || !token || token.length > 2048) return null
    const parts = token.split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null
    const [body, sig] = parts
    const expected = crypto.createHmac('sha256', hmacWithToken('tower-link-v1')).update(body).digest('base64url')
    if (!safeEqual(sig, expected)) return null
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!p || !Number.isFinite(p.u) || !Number.isFinite(p.c) || !Number.isFinite(p.e)) return null
    if (p.u <= 0) return null
    if ((p.k || 'pay') !== purpose) return null
    if (p.e < Math.floor(Date.now() / 1000)) return null
    return p
  } catch {
    return null
  }
}

export function payUrl(link) {
  return `${SITE}/tower/join?t=${encodeURIComponent(signLink(link, 'pay'))}`
}
// Only the bot hands this out (in the person's own private chat), 24h.
export function portalUrl(link) {
  return `${SITE}/api/tower/portal?t=${encodeURIComponent(signLink(link, 'manage'))}`
}
// Web pages never carry a portal link — they send people to /manage in the bot.
export async function manageInBotUrl() {
  return `https://t.me/${await botUsername()}?start=manage`
}

// ── Mini App auth: Telegram WebApp initData ─────────────────────────────────
// core.telegram.org/bots/webapps — never log initData.
// secret = HMAC_SHA256(key "WebAppData", bot token); hash = hex(HMAC_SHA256(secret,
// data_check_string)); data_check_string = every field except "hash", sorted by
// key, "k=v" joined by "\n". Newer clients add "signature" (Ed25519, for third
// parties) — accepted both included and excluded.
export const INITDATA_MAX_AGE_SEC = 24 * 3600

// → { user, authDate, startParam, chatType } | null. Never throws.
export function verifyInitData(initData, maxAgeSec = INITDATA_MAX_AGE_SEC) {
  try {
    const token = botToken()
    if (!token || typeof initData !== 'string' || !initData || initData.length > 8192) return null
    const params = new URLSearchParams(initData)
    const hash = String(params.get('hash') || '').toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(hash)) return null
    const pairs = []
    const seen = new Set()
    let dup = false
    params.forEach((v, k) => {
      if (k === 'hash') return
      if (seen.has(k)) dup = true
      seen.add(k)
      pairs.push([k, v])
    })
    if (dup) return null
    const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest()
    const matches = (list) => {
      const dcs = list.slice()
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')
      return safeEqual(crypto.createHmac('sha256', secret).update(dcs).digest('hex'), hash)
    }
    const ok = matches(pairs) ||
      (seen.has('signature') && matches(pairs.filter(([k]) => k !== 'signature')))
    if (!ok) return null

    const authDate = Number(params.get('auth_date'))
    const now = Math.floor(Date.now() / 1000)
    if (!Number.isFinite(authDate) || authDate <= 0) return null
    if (now - authDate > maxAgeSec) return null
    if (authDate - now > 300) return null

    let u = null
    try { u = JSON.parse(params.get('user') || '') } catch { return null }
    if (!u || typeof u !== 'object' || !Number.isSafeInteger(u.id) || u.id <= 0 || u.is_bot) return null
    const str = (s, n = 64) => (typeof s === 'string' && s.trim() ? s.slice(0, n) : null)
    const user = {
      id: u.id,
      first_name: str(u.first_name) || '',
      last_name: str(u.last_name),
      username: typeof u.username === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(u.username) ? u.username : null,
      language_code: str(u.language_code, 16),
    }
    const sp = String(params.get('start_param') || '')
    return {
      user,
      authDate,
      startParam: START_PARAM_RE.test(sp) ? sp : '',
      chatType: String(params.get('chat_type') || ''),
    }
  } catch {
    return null
  }
}

// ── Stripe prices / portal ──────────────────────────────────────────────────
const priceCache = {}
export async function findPrice(plan) {
  const cfg = PLANS[plan]
  if (!cfg) throw new Error('Unknown plan: ' + plan)
  const hit = priceCache[plan]
  if (hit && hit.at > Date.now() - 10 * 60 * 1000) return hit.price
  const list = await getStripe().prices.list({ lookup_keys: [cfg.lookupKey], active: true, limit: 1 })
  const price = list.data[0] || null
  if (price) priceCache[plan] = { price, at: Date.now() }
  return price
}

export async function priceFor(plan) {
  const price = await findPrice(plan)
  if (!price) {
    throw new Error(`Stripe price with lookup_key "${PLANS[plan].lookupKey}" not found — create it in /admin/tower`)
  }
  return price.id
}

// Creates the two monthly prices (one product each) if they are missing. Idempotent.
export async function ensurePrices() {
  const out = {}
  for (const plan of Object.keys(PLANS)) {
    const cfg = PLANS[plan]
    let price = await findPrice(plan)
    let created = false
    if (!price) {
      price = await getStripe().prices.create({
        currency: 'usd',
        unit_amount: cfg.priceUsd * 100,
        recurring: { interval: 'month' },
        lookup_key: cfg.lookupKey,
        transfer_lookup_key: true,
        nickname: `${GROUP_NAME} — ${cfg.label}`,
        metadata: { kind: TOWER_KIND, plan },
        product_data: { name: `${GROUP_NAME} — ${cfg.label}`, metadata: { kind: TOWER_KIND, plan } },
      })
      priceCache[plan] = { price, at: Date.now() }
      created = true
    }
    out[plan] = { id: price.id, created, livemode: !!price.livemode, unit_amount: price.unit_amount, currency: price.currency }
  }
  return out
}

// A dedicated Customer Portal configuration (cancel at period end, switch
// Basic ↔ Admin, update card, invoices). Found again by metadata.kind.
// Upgrades are invoiced right away ('always_invoice'), so the Admin badge
// is never given on credit until the next renewal.
const PORTAL_PRORATION = 'always_invoice'
let portalCfgCache = null
export async function portalConfigId({ create = true } = {}) {
  if (portalCfgCache) return portalCfgCache
  const s = getStripe()
  const list = await s.billingPortal.configurations.list({ active: true, limit: 100 })
  const found = (list.data || []).find((c) => c.metadata?.kind === TOWER_KIND)
  if (found) {
    const su = found.features?.subscription_update
    if (su?.enabled && su.proration_behavior !== PORTAL_PRORATION) {
      try {
        await s.billingPortal.configurations.update(found.id, {
          features: { subscription_update: { proration_behavior: PORTAL_PRORATION } },
        })
      } catch (e) {
        console.warn('[tower] portal proration update failed:', e?.message)
      }
    }
    portalCfgCache = found.id
    return found.id
  }
  if (!create) return null
  const prices = [await findPrice('basic'), await findPrice('admin')].filter(Boolean)
  if (prices.length < 2) return null // without both prices plan switching can't be configured yet
  const byProduct = {}
  prices.forEach((p) => {
    const pid = typeof p.product === 'string' ? p.product : p.product?.id
    if (!byProduct[pid]) byProduct[pid] = []
    byProduct[pid].push(p.id)
  })
  const cfg = await s.billingPortal.configurations.create({
    business_profile: {
      headline: `${GROUP_NAME} — управление подпиской`,
      privacy_policy_url: `${SITE}/privacy`,
      terms_of_service_url: `${SITE}/terms`,
    },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        proration_behavior: PORTAL_PRORATION,
        products: Object.keys(byProduct).map((product) => ({ product, prices: byProduct[product] })),
      },
    },
    metadata: { kind: TOWER_KIND },
  })
  portalCfgCache = cfg.id
  return cfg.id
}

// ── Rows ────────────────────────────────────────────────────────────────────
export async function loadRow(chatId, userId) {
  const { data, error } = await getDb()
    .from('tg_subscriptions')
    .select('*')
    .eq('chat_id', chatId)
    .eq('telegram_user_id', userId)
    .maybeSingle()
  if (error) throw new Error('tg_subscriptions read: ' + error.message)
  return data
}

function planLabel(plan) {
  return PLANS[plan]?.label || 'Basic'
}

// Another live tower subscription of this customer for the same person/group
// (e.g. two Checkout tabs both paid). Prefers active/trialing over past_due.
export async function findLiveTowerSub(customerId, chatId, userId, excludeId = null) {
  if (!customerId) return null
  let list
  try {
    list = await getStripe().subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
  } catch (e) {
    if (e?.code === 'resource_missing') return null
    throw e
  }
  const live = (list.data || []).filter((x) =>
    x.id !== excludeId &&
    x.metadata?.kind === TOWER_KIND &&
    Number(x.metadata?.chat_id) === Number(chatId) &&
    Number(x.metadata?.telegram_user_id) === Number(userId) &&
    isLiveStatus(x.status))
  return live.find((x) => isActiveStatus(x.status)) || live[0] || null
}

// ── Membership (paid plan) — the review gate (lib/tower-access.ts) ──────────
// Same definition as the paywall: a Stripe subscription that is still billing
// (active / trialing / past_due) and not removed. Group membership without a
// plan does not count.
export function isMembershipRow(row) {
  if (!row || !row.stripe_subscription_id) return false
  if (row.plan !== 'basic' && row.plan !== 'admin') return false
  if (row.removed_at) return false
  if (!isLiveStatus(row.status)) return false
  // missed «ended» webhook: period long over (the sweep re-checks such rows)
  if (row.paid_until && Date.parse(row.paid_until) < Date.now() - GRACE_DAYS * 86400000) return false
  return true
}

// → { member: true|false|null (null = couldn't check), plan }. Never throws.
export async function hasMembership(tgId) {
  try {
    const chatId = await resolveChatId()
    const row = await loadRow(chatId, tgId)
    if (isMembershipRow(row)) return { member: true, plan: row.plan }
    // Paid a moment ago, webhook not landed yet (same idea as the checkout).
    // Only for rows touched in the last 2 h → no Stripe call for old canceled rows.
    const recent = !!row && Date.now() - Date.parse(row.updated_at || '') < 2 * 3600 * 1000
    if (row?.stripe_customer_id && recent && !(row.stripe_subscription_id && isLiveStatus(row.status))) {
      const live = await findLiveTowerSub(row.stripe_customer_id, chatId, tgId)
      if (live && isActiveStatus(live.status)) {
        try { await syncSubscription(live) } catch {}
        const again = await loadRow(chatId, tgId).catch(() => null)
        return { member: true, plan: again?.plan || 'basic' }
      }
    }
    return { member: false, plan: null }
  } catch {
    return { member: null, plan: null }
  }
}

// past_due normally means Stripe is still retrying → keep access. But with the
// account-wide «leave subscription past-due» setting an invoice can stay open
// forever with no further attempts — then the person is not paying any more.
async function pastDueGivenUp(subId) {
  try {
    const list = await getStripe().invoices.list({ subscription: subId, status: 'open', limit: 20 })
    const cutoff = Math.floor(Date.now() / 1000) - PAST_DUE_GIVEUP_DAYS * 86400
    return (list.data || []).some((inv) => !inv.next_payment_attempt && inv.created && inv.created < cutoff)
  } catch (e) {
    console.warn('[tower] invoices.list failed:', e?.message)
    return false
  }
}

// Paid, outside the group, no join request to approve → ask them (once per
// billing period) to apply; the bot then approves instantly. The once-claim
// reuses stripe_events' primary key with a synthetic id (not a Stripe event).
async function nudgeToApply(row, out) {
  const { error } = await getDb().from('stripe_events').insert({
    event_id: `tower-nudge:${row.id}:${row.paid_until || ''}`,
    type: 'tower.nudge',
    processed_at: new Date().toISOString(),
  })
  if (error) {
    if (error.code !== '23505') console.warn('[tower] nudge claim failed:', error.message)
    return
  }
  const r = await dm(row.telegram_user_id,
    `Подписка на «${GROUP_NAME}» активна ✅\nПодайте заявку в группу — одобрим автоматически.`,
    [[{ text: '👉 Подать заявку в группу', url: GROUP_URL }]])
  out.actions.push(r.ok ? 'nudged' : 'nudge_undelivered')
}

// ── THE reconcile: Stripe subscription → DB row → Telegram ──────────────────
// Used by the Stripe webhook, the success page and the daily sweep.
// Idempotent. opts.retry = throw on transient Telegram errors (so Stripe retries).
export async function syncSubscription(subOrId, opts: any = {}) {
  let sub = subOrId
  if (typeof sub === 'string') sub = await getStripe().subscriptions.retrieve(sub)
  if (!sub || !sub.id) return { skipped: true, reason: 'no subscription' }

  const md = sub.metadata || {}
  if (md.kind !== TOWER_KIND) return { skipped: true, reason: 'not tower' }
  const chatId = Number(md.chat_id)
  const userId = Number(md.telegram_user_id)
  if (!chatId || !userId) {
    console.warn('[tower] subscription without chat/user metadata:', sub.id)
    return { skipped: true, reason: 'metadata' }
  }

  const item = sub.items?.data?.[0]
  const price = item?.price
  // lookup_key → the price's own metadata.plan (survives a transferred lookup_key)
  // → checkout-time metadata (not updated on portal plan switches, so last).
  const lk = price?.lookup_key
  const pricePlan = price?.metadata?.plan
  const plan = lk === PLANS.admin.lookupKey ? 'admin'
    : lk === PLANS.basic.lookupKey ? 'basic'
    : (pricePlan === 'admin' || pricePlan === 'basic') ? pricePlan
    : (md.plan === 'admin' ? 'admin' : 'basic')
  const periodEnd = sub.current_period_end ?? item?.current_period_end
  const paidUntil = periodEnd ? new Date(periodEnd * 1000).toISOString() : null
  const customerId = typeof sub.customer === 'string' ? sub.customer : (sub.customer?.id || null)
  const status = sub.status
  const db = getDb()

  let row = await loadRow(chatId, userId)

  // Stale guard: an old subscription's late event must not override a newer one.
  if (row && row.stripe_subscription_id && row.stripe_subscription_id !== sub.id &&
      ['active', 'trialing', 'past_due', 'incomplete'].includes(row.status) && !isActiveStatus(status)) {
    return { stale: true, subscription: sub.id, current: row.stripe_subscription_id }
  }

  // Ending? Never remove someone who still has another live tower subscription.
  let ending = REMOVE_STATUSES.includes(status)
  let gaveUp = false
  if (status === 'past_due' && await pastDueGivenUp(sub.id)) {
    ending = true
    gaveUp = true
  }
  if (ending && customerId && !opts.redirected) {
    const other = await findLiveTowerSub(customerId, chatId, userId, sub.id)
    if (other) {
      console.log('[tower]', sub.id, status, '→ another live subscription', other.id, '— syncing that one')
      return syncSubscription(other, { ...opts, redirected: true })
    }
  }

  const fields: any = {
    status,
    plan,
    paid_until: paidUntil,
    cancel_at_period_end: !!sub.cancel_at_period_end || !!sub.cancel_at,
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    stripe_price_id: price?.id || null,
    livemode: !!sub.livemode,
    updated_at: new Date().toISOString(),
  }
  if (md.telegram_username) fields.telegram_username = md.telegram_username

  if (row) {
    const { data, error } = await db.from('tg_subscriptions').update(fields).eq('id', row.id).select('*').single()
    if (error) throw new Error('tg_subscriptions update: ' + error.message)
    row = data
  } else {
    // A subscription we never saw at checkout → protect existing members.
    const m0 = await memberStatus(chatId, userId)
    if (!m0.ok && m0.transient && opts.retry) throw new Error('telegram unavailable: ' + m0.error)
    const wasMember = m0.ok ? m0.isMember : true
    const { data, error } = await db.from('tg_subscriptions')
      .insert({ chat_id: chatId, telegram_user_id: userId, was_member_before: wasMember, ...fields })
      .select('*').single()
    if (error) {
      if (error.code !== '23505') throw new Error('tg_subscriptions insert: ' + error.message)
      const again = await db.from('tg_subscriptions').update(fields)
        .eq('chat_id', chatId).eq('telegram_user_id', userId).select('*').single()
      if (again.error) throw new Error('tg_subscriptions update: ' + again.error.message)
      row = again.data
    } else {
      row = data
    }
  }

  const out: any = { subscription: sub.id, status, plan, paid_until: paidUntil, actions: [] }
  if (isActiveStatus(status)) {
    await enforceActive(row, out, opts)
  } else if (ending) {
    if (gaveUp) out.actions.push('past_due_given_up')
    await enforceRemove(row, out, opts)
  } else {
    out.actions.push(status === 'past_due' ? 'kept_past_due' : 'waiting')
  }
  return out
}

// ACTIVE → make sure they are in the group (+ admin badge for the Admin plan).
export async function enforceActive(row, out: any = { actions: [] }, opts: any = {}) {
  const db = getDb()
  const chatId = row.chat_id
  const userId = row.telegram_user_id
  const now = new Date().toISOString()
  if (!out.actions) out.actions = []

  // Our own kick is a 60-second ban that we lift immediately, so there is
  // nothing to unban here — just clear the flag.
  if (row.removed_at) {
    await db.from('tg_subscriptions').update({ removed_at: null }).eq('id', row.id)
    row.removed_at = null
  }

  const m = await memberStatus(chatId, userId)
  if (!m.ok) {
    if (m.transient && opts.retry) throw new Error('telegram unavailable: ' + m.error)
    out.actions.push('member_status_unknown')
    return out
  }
  if (m.status === 'kicked') {
    // Banned by a human admin — never lift that.
    out.actions.push('banned_by_admin')
    return out
  }

  let inGroup = m.isMember
  let approvedNow = false
  if (!inGroup) {
    const r = await tg('approveChatJoinRequest', { chat_id: chatId, user_id: userId })
    if (r.ok) {
      inGroup = true
      approvedNow = true
      out.actions.push('approved')
      await db.from('tg_join_requests')
        .update({ status: 'approved', resolved_at: now })
        .eq('chat_id', chatId).eq('telegram_user_id', userId)
    } else {
      // No pending request (or already processed) → they have to apply; the bot approves it.
      out.actions.push('approve_failed')
      out.approveError = r.description
      if (isTransient(r)) out.transientFailure = true
    }
  }
  out.inGroup = inGroup
  if (!inGroup) {
    if (out.transientFailure) {
      if (opts.retry) throw new Error('telegram unavailable: ' + out.approveError)
    } else if (!opts.silent) {
      await nudgeToApply(row, out)
    }
    return out
  }

  // First activation → claim approved_at exactly once (concurrent webhooks).
  const hadApproved = !!row.approved_at
  if (!row.approved_at) {
    const { data: claimed } = await db.from('tg_subscriptions')
      .update({ approved_at: now })
      .eq('id', row.id).is('approved_at', null)
      .select('id')
    if (claimed && claimed.length) {
      row.approved_at = now
      out.firstActivation = true
    }
  }

  let promotedNow = false
  if (row.plan === 'admin') {
    // Promote plain members only (never touch the creator / existing admins).
    // If we promoted them before and a human demoted them, respect that —
    // unless they just (re)joined through us.
    const plainMember = m.status === 'member' || approvedNow
    if (plainMember && (!row.promoted_at || approvedNow)) {
      // Claim the promotion once (webhook events + success page run together).
      // A fresh approval succeeds for one caller only, so a re-promote after
      // (re)joining is already ours.
      let mine = approvedNow && !!row.promoted_at
      if (!mine) {
        const { data: c } = await db.from('tg_subscriptions')
          .update({ promoted_at: now })
          .eq('id', row.id).is('promoted_at', null)
          .select('id')
        mine = !!(c && c.length)
      }
      if (mine) {
        const p = await promoteAdmin(chatId, userId)
        if (p.ok) {
          await db.from('tg_subscriptions').update({ promoted_at: now }).eq('id', row.id)
          row.promoted_at = now
          promotedNow = true
          out.actions.push('promoted')
        } else {
          // Release the claim so the next sync tries again.
          await db.from('tg_subscriptions').update({ promoted_at: null }).eq('id', row.id)
          row.promoted_at = null
          out.actions.push('promote_failed')
          out.promoteError = p.error
          if (p.transient) out.transientFailure = true
          console.warn('[tower] promote failed for', userId, p.error)
        }
      } else {
        out.actions.push('promote_in_progress')
      }
    }
  } else if (row.promoted_at) {
    // Switched Admin → Basic: remove the badge we gave.
    if (m.status === 'administrator') {
      const d = await demote(chatId, userId)
      if (!d.ok) {
        out.actions.push('demote_failed')
        out.demoteError = d.error
        if (d.transient) out.transientFailure = true
      }
      if (d.ok) {
        await db.from('tg_subscriptions').update({ promoted_at: null }).eq('id', row.id)
        row.promoted_at = null
        out.actions.push('demoted')
      }
    } else {
      await db.from('tg_subscriptions').update({ promoted_at: null }).eq('id', row.id)
      row.promoted_at = null
    }
  }

  if (!opts.silent) {
    if (out.firstActivation) {
      const lines = [
        'Оплата прошла ✅',
        approvedNow
          ? `Добро пожаловать в «${GROUP_NAME}»!`
          : `Подписка на «${GROUP_NAME}» активна — тариф <b>${planLabel(row.plan)}</b>.`,
      ]
      if (row.plan === 'admin') {
        lines.push(promotedNow
          ? `Вам выдан значок админа «${ADMIN_TITLE}» — можно публиковать вакансии и рекламу.`
          : `Значок админа «${ADMIN_TITLE}» появится чуть позже.`)
        lines.push(ADMIN_JOBS_LINE)
      }
      lines.push(
        '',
        '<b>🗼 Приложение группы</b> — работа, рейтинг, отзывы и команды. Как пользоваться:',
        '1. Открой его кнопкой ниже (или в закрепе группы, или командой /app).',
        '2. Вкладка «Работа»: размести вакансию или «ищу работу» — объявление висит 30 дней, его видят все.',
        '3. Вкладка «Я»: привяжи профиль Бести и заполни анкету — тогда сможешь оставлять отзывы.',
        '4. Поработал с человеком — найди его во вкладке «Люди» и нажми «Оставить отзыв».',
        '5. Вкладка «Команды»: собери свою команду или попросись в чужую.',
        '',
        'Управлять подпиской: /manage',
      )
      await dm(userId, lines.join('\n'), [
        [{ text: '👉 Открыть группу', url: GROUP_URL }],
        [{ text: '🗼 Открыть приложение', web_app: { url: appUrl('home') } }],
      ])
    } else if (promotedNow && hadApproved) {
      // Upgrade Basic → Admin later on. (If approved_at was just claimed by a
      // concurrent call, that call sends the welcome — no second message.)
      await dm(userId,
        `Тариф <b>Admin</b> активен ✅\nВам выдан значок админа «${ADMIN_TITLE}» — можно публиковать вакансии и рекламу в «${GROUP_NAME}».\n${ADMIN_JOBS_LINE}`,
        [[{ text: '👉 Открыть группу', url: GROUP_URL }]])
    }
  }
  // Webhook path: a transient Telegram failure → throw so Stripe retries the
  // event (the claims above make the retry safe and DM-free).
  if (opts.retry && out.transientFailure) {
    throw new Error('telegram unavailable: ' + (out.promoteError || out.demoteError || out.approveError || ''))
  }
  return out
}

// ENDED → demote what we gave; kick only people who joined through payment.
async function enforceRemove(row, out, opts: any = {}) {
  const db = getDb()
  const chatId = row.chat_id
  const userId = row.telegram_user_id
  const now = new Date().toISOString()

  const m = await memberStatus(chatId, userId)
  if (!m.ok) {
    if (m.transient && opts.retry) throw new Error('telegram unavailable: ' + m.error)
    out.actions.push('member_status_unknown') // the daily sweep will try again
    return out
  }

  const promotedBefore = !!row.promoted_at
  // A human (re)promoted them, or they are the creator → hands off entirely.
  const foreignAdmin = m.status === 'creator' ||
    (m.status === 'administrator' && (!promotedBefore || m.member?.can_be_edited === false))

  if (promotedBefore && !foreignAdmin) {
    if (m.status === 'administrator') {
      const d = await demote(chatId, userId)
      if (!d.ok) {
        out.actions.push('demote_failed')
        out.demoteError = d.error
        if (d.transient && opts.retry) throw new Error('telegram unavailable: ' + d.error)
        return out // keep promoted_at → retried by the sweep
      }
      out.actions.push('demoted')
    }
    await db.from('tg_subscriptions').update({ promoted_at: null }).eq('id', row.id)
    row.promoted_at = null
  } else if (promotedBefore && foreignAdmin) {
    await db.from('tg_subscriptions').update({ promoted_at: null }).eq('id', row.id)
    row.promoted_at = null
  }

  if (row.was_member_before) { out.actions.push('kept_existing_member'); return out }
  if (row.removed_at) { out.actions.push('already_removed'); return out }
  if (foreignAdmin) { out.actions.push('kept_admin'); return out }

  if (!m.isMember) {
    // Already out (left, never joined, or banned by a human admin) — just record it.
    await db.from('tg_subscriptions')
      .update({ removed_at: now, approved_at: null })
      .eq('id', row.id).is('removed_at', null)
    out.actions.push('already_out')
    return out
  }

  // Claim the removal once, then kick (ban + immediate unban = not permanent).
  const { data: claimed } = await db.from('tg_subscriptions')
    .update({ removed_at: now, approved_at: null })
    .eq('id', row.id).is('removed_at', null)
    .select('id')
  if (!claimed || !claimed.length) { out.actions.push('already_removed'); return out }

  const ban = await tg('banChatMember', {
    chat_id: chatId,
    user_id: userId,
    until_date: Math.floor(Date.now() / 1000) + 60,
    revoke_messages: false,
  })
  if (!ban.ok) {
    await db.from('tg_subscriptions')
      .update({ removed_at: null, approved_at: row.approved_at || null })
      .eq('id', row.id)
    out.actions.push('kick_failed')
    out.kickError = ban.description
    console.warn('[tower] kick failed for', userId, ban.description)
    if (isTransient(ban) && opts.retry) throw new Error('telegram unavailable: ' + ban.description)
    return out
  }
  const unban = await tg('unbanChatMember', { chat_id: chatId, user_id: userId, only_if_banned: true })
  if (!unban.ok) console.warn('[tower] unban after kick failed (ban expires in 60s anyway):', unban.description)
  out.actions.push('removed')

  let link = null
  try {
    link = payUrl({ u: userId, c: chatId, un: row.telegram_username || undefined })
  } catch {}
  await dm(userId,
    `Подписка на «${GROUP_NAME}» закончилась — доступ в группу закрыт.\nВернуться можно в любой момент:`,
    link ? [[{ text: '💳 Оформить подписку', url: link }]] : null)
  return out
}

// ── Stripe webhook hook ─────────────────────────────────────────────────────
export const TOWER_EVENT_TYPES = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]

// Returns true when the event belonged to the tower group (and was handled),
// false to let the existing Bestie webhook logic run unchanged. Throws → 500 → Stripe retries.
export async function handleTowerStripeEvent(event) {
  if (!event || !TOWER_EVENT_TYPES.includes(event.type)) return false
  const obj = event.data?.object || {}
  if (obj.metadata?.kind !== TOWER_KIND) return false

  const db = getDb()
  const { data: seen, error: seenErr } = await db.from('stripe_events')
    .select('processed_at').eq('event_id', event.id).maybeSingle()
  if (seenErr) throw new Error('stripe_events read: ' + seenErr.message)
  if (seen?.processed_at) return true
  if (!seen) {
    const { error } = await db.from('stripe_events')
      .upsert({ event_id: event.id, type: event.type }, { onConflict: 'event_id', ignoreDuplicates: true })
    if (error) throw new Error('stripe_events write: ' + error.message)
  }

  const s = getStripe()
  let result
  if (event.type === 'checkout.session.completed') {
    const subId = typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id
    result = subId
      ? await syncSubscription(await s.subscriptions.retrieve(subId), { retry: true })
      : { skipped: true, reason: 'no subscription on session' }
  } else {
    // Events can arrive out of order → reconcile against the current state.
    let sub = obj
    try {
      sub = await s.subscriptions.retrieve(obj.id)
    } catch (e) {
      if (e?.code !== 'resource_missing') throw e
    }
    result = await syncSubscription(sub, { retry: true })
  }

  await db.from('stripe_events').update({ processed_at: new Date().toISOString() }).eq('event_id', event.id)
  console.log('[tower] stripe', event.type, event.id, JSON.stringify({
    status: result?.status, plan: result?.plan, actions: result?.actions, stale: result?.stale, skipped: result?.skipped,
  }))
  return true
}

// ── Mini App migration probe (lib/migration_tower_miniapp.sql) ──────────────
// Every new feature checks this first and degrades safely without it.
const MISSING_CODES = ['42P01', '42703', 'PGRST200', 'PGRST204', 'PGRST205']
export const isMissingSchema = (e) => !!e && (MISSING_CODES.includes(e.code) ||
  /does not exist|schema cache/i.test(String(e.message || '')))
let schemaReady = false
let schemaMissingAt = 0
let schemaProbe = null

// true once the miniapp migration is applied (cached for good); false for 60 s
// when a table/column is missing; false WITHOUT caching on other DB errors. Never throws.
export async function miniappSchemaReady() {
  if (schemaReady) return true
  if (schemaMissingAt && Date.now() - schemaMissingAt < 60 * 1000) return false
  if (!schemaProbe) {
    const probe = (async () => {
      try {
        const db = getDb()
        const res = await Promise.all([
          db.from('tg_bestie_links').select('telegram_user_id, user_id').limit(1),
          db.from('tg_people').select('hidden_from_rating, skills, state').limit(1),
          db.from('tg_reviews').select('work_place, work_month, work_year, scores, would_work_again, confirmed_at, disputed_at').limit(1),
          db.from('tg_ephemeral_messages').select('message_id').limit(1),
          db.from('tg_bot_settings').select('key').limit(1),
        ])
        const errors = res.map((r) => r.error).filter(Boolean)
        if (!errors.length) {
          schemaReady = true
          return true
        }
        if (errors.some(isMissingSchema)) schemaMissingAt = Date.now()
        else console.warn('[tower] schema probe:', errors[0]?.message)
        return false
      } catch {
        return false
      }
    })()
    // One probe at a time per instance; cleared once it settled.
    schemaProbe = probe
    probe.then(() => { if (schemaProbe === probe) schemaProbe = null })
  }
  return schemaProbe
}

// ── Small key → value store (tg_bot_settings) ───────────────────────────────
export async function getSetting(key) {
  try {
    const { data, error } = await getDb().from('tg_bot_settings').select('value').eq('key', key).maybeSingle()
    if (error) return { ok: false, error: error.message }
    return { ok: true, value: data ? data.value : null }
  } catch (e) {
    return { ok: false, error: e?.message || 'error' }
  }
}

export async function setSetting(key, value) {
  try {
    const { error } = await getDb().from('tg_bot_settings')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
    return error ? { ok: false, error: error.message } : { ok: true }
  } catch (e) {
    return { ok: false, error: e?.message || 'error' }
  }
}

// ── Short-lived bot replies in the group ────────────────────────────────────
// The webhook is serverless, so «delete in 60 s» is a row in
// tg_ephemeral_messages; due rows are removed lazily on every incoming update
// (the bot gets every group message) and by the daily sweep. A bot may always
// delete its own messages (< 48 h) — no admin right needed for these.
export const EPHEMERAL_TTL_SEC = 60
const EPHEMERAL_THROTTLE_MS = 20 * 1000
let ephemeralDueAt = 0   // earliest due time of a reply THIS instance scheduled
let ephemeralRanAt = 0

// → true when scheduled. Never throws.
export async function rememberEphemeral(chatId, messageId, ttlSec = EPHEMERAL_TTL_SEC) {
  try {
    if (!chatId || !messageId) return false
    const due = Date.now() + Math.max(1, Number(ttlSec) || EPHEMERAL_TTL_SEC) * 1000
    const { error } = await getDb().from('tg_ephemeral_messages').upsert({
      chat_id: chatId,
      message_id: messageId,
      delete_after: new Date(due).toISOString(),
    }, { onConflict: 'chat_id,message_id' })
    if (error) {
      if (!isMissingSchema(error)) console.warn('[tower] ephemeral insert:', error.message)
      return false
    }
    if (!ephemeralDueAt || due < ephemeralDueAt) ephemeralDueAt = due
    return true
  } catch {
    return false
  }
}

// Deletes due bot replies. Throttled per instance: skips if it ran < 20 s ago, unless this
// instance scheduled a message that is now due; force = no throttle. Never throws.
export async function cleanupEphemeral({ max = 5, force = false }: any = {}) {
  try {
    const now = Date.now()
    const hinted = !!ephemeralDueAt && ephemeralDueAt <= now
    if (!force && !hinted && now - ephemeralRanAt < EPHEMERAL_THROTTLE_MS) {
      return { deleted: 0, dropped: 0, skipped: true }
    }
    ephemeralRanAt = now
    if (hinted) ephemeralDueAt = 0
    if (!(await miniappSchemaReady())) return { deleted: 0, dropped: 0, skipped: true }
    const db = getDb()
    const { data, error } = await db.from('tg_ephemeral_messages')
      .select('chat_id, message_id, delete_after')
      .lte('delete_after', new Date(now).toISOString())
      .order('delete_after', { ascending: true })
      .limit(Math.max(1, Math.min(100, Number(max) || 5)))
    if (error || !data || !data.length) return { deleted: 0, dropped: 0 }
    let deleted = 0
    let dropped = 0
    await Promise.all(data.map(async (r) => {
      // Telegram first: an instance frozen in between never loses a row it still
      // has to act on (a double delete is harmless).
      const d = await tg('deleteMessage', { chat_id: r.chat_id, message_id: r.message_id })
      if (d.ok) deleted += 1
      else if (isTransient(d)) return // Telegram down → keep the row for the next run
      const { error: e } = await db.from('tg_ephemeral_messages')
        .delete().eq('chat_id', r.chat_id).eq('message_id', r.message_id)
      if (!e && !d.ok) dropped += 1 // already gone / too old to delete
    }))
    return { deleted, dropped }
  } catch {
    return { deleted: 0, dropped: 0 }
  }
}

// ── What a newcomer pays for (join request DM, /start, reminders) ───────────
export const ABOUT_TEXT =
  `<b>Что внутри:</b>\n` +
  `💬 Группа монтажников вышек в США — общение, работа, вопросы по объектам.\n` +
  `🗼 Приложение группы — вакансии и «ищу работу» с контактами, рейтинг монтажников, отзывы коллег и команды. Видно, кто реально толковый и с кем стоит работать. ` +
  `Его можно посмотреть прямо сейчас — кнопка ниже.`
export const PLANS_TEXT =
  `<b>Тарифы:</b>\n` +
  `• <b>Basic — $${PLANS.basic.priceUsd}/мес</b> — группа и приложение: свои объявления на доске «Работа» (вакансии и «ищу работу»), рейтинг, отзывы коллегам, команды\n` +
  `• <b>Admin — $${PLANS.admin.priceUsd}/мес</b> — всё из Basic + вакансия публикуется и в группе и 7 дней первая на доске; можно публиковать вакансии и рекламу прямо в чате (без Admin бот их удаляет) и значок «${ADMIN_TITLE}»`

// Owner's own words (2026-12-22): why the group is paid. The event line drops off after the event.
const WHY_EVENT = () => Date.now() < Date.parse('2027-05-06T06:00:00Z') ? ', первый уже 5 мая 2027' : ''
export const whyPaidText = () =>
  `<b>Почему платно?</b>\n` +
  `Мы создаём комьюнити для русскоговорящих в этой индустрии и вообще в строительной. Деньги от подписки идут на это. ` +
  `На земле АГОРА ТЕХАС будем делать ивенты для ребят${WHY_EVENT()}. Это долгосрочный проект.`

// ── «Напомнить заявкам» (/admin/tower) ──────────────────────────────────────
// People whose join request is still pending (they never paid). Telegram lets
// the bot write to them only within 5 minutes of the request — after that, only
// if they pressed «Запустить» in the bot. Those get the current pitch once;
// ids already reminded are kept in tg_bot_settings, so a repeat press never
// sends a second message to the same person.
// → { ok, pending, reachable, sent, failed, already } | { ok:false, error }
export async function remindPendingJoins() {
  const st = await getSetting('pending_reminded')
  if (!st.ok) return { ok: false, error: 'Сначала выполните в Supabase lib/migration_tower_miniapp.sql' }
  const done = new Set(Array.isArray(st.value?.ids) ? st.value.ids.map(String) : [])
  const db = getDb()
  let chatId
  try {
    chatId = await resolveChatId()
  } catch (e) {
    return { ok: false, error: 'Группа не найдена: ' + (e?.message || 'unknown') }
  }
  const { data: pending, error } = await db.from('tg_join_requests')
    .select('telegram_user_id, username, first_name')
    .eq('chat_id', chatId).eq('status', 'pending').limit(1000)
  if (error) return { ok: false, error: 'tg_join_requests: ' + error.message }
  const ids = (pending || []).map((r) => r.telegram_user_id)
  const { data: started, error: bErr } = ids.length
    ? await db.from('tg_bot_users').select('telegram_user_id').in('telegram_user_id', ids).is('blocked_at', null)
    : { data: [], error: null }
  if (bErr) return { ok: false, error: 'tg_bot_users: ' + bErr.message }
  const reachable = new Set((started || []).map((r) => String(r.telegram_user_id)))
  let sent = 0
  let failed = 0
  let already = 0
  for (const r of pending || []) {
    const id = String(r.telegram_user_id)
    if (!reachable.has(id)) continue
    if (done.has(id)) { already += 1; continue }
    // Paid in the meantime (the row just wasn't flipped) → no pitch.
    const row = await loadRow(chatId, r.telegram_user_id)
    if (row && row.stripe_subscription_id && isActiveStatus(row.status)) continue
    const link = { u: r.telegram_user_id, c: chatId, n: r.first_name, un: r.username }
    const hello = r.first_name ? `👋 ${esc(r.first_name)}, привет!` : '👋 Привет!'
    const d = await dm(r.telegram_user_id,
      `${hello}\n\nТвоя заявка в группу <b>«${GROUP_NAME}»</b> ещё ждёт. Вступление у нас сейчас по подписке, от $${PLANS.basic.priceUsd} в месяц.\n\n` +
      `${ABOUT_TEXT}\n\n${PLANS_TEXT}\n\n${whyPaidText()}\n\nЧтобы вступить, нажми кнопку ниже и выбери тариф. После оплаты заявка одобрится сама.`,
      [
        [{ text: '💳 Выбрать тариф и оплатить', url: payUrl(link) }],
        [{ text: '🗼 Посмотреть приложение', web_app: { url: appUrl('home') } }],
      ])
    if (d.ok) { sent += 1; done.add(id) } else failed += 1
  }
  if (sent) {
    const w = await setSetting('pending_reminded', { ids: Array.from(done) })
    if (!w.ok) console.warn('[tower] pending_reminded not stored:', w.error)
  }
  console.log('[tower] remind pending joins: pending', ids.length, 'reachable', reachable.size, 'sent', sent, 'failed', failed)
  return { ok: true, pending: ids.length, reachable: reachable.size, sent, failed, already }
}

// ── «Пост для ожидающих» (/admin/tower) ─────────────────────────────────────
// Most pending people never started the bot, so it can't write to them. The
// group is public and they can read it → one group post whose button opens the
// bot (/start join: plans + a personal pay link). At most once per 14 days.
export const PENDING_POST_TEXT =
  `👋 <b>Подал заявку в группу и ждёшь ответа?</b>\n\n` +
  `Вступление у нас сейчас по подписке, от $${PLANS.basic.priceUsd} в месяц. Читать группу можно и без неё. ` +
  `С подпиской можно писать здесь самому, размещать объявления в приложении и оставлять отзывы коллегам.\n\n` +
  `Нажми кнопку ниже, и бот пришлёт тарифы и ссылку на оплату. После оплаты заявка одобрится сама.`
const PENDING_POST_EVERY_MS = 14 * 24 * 3600 * 1000

export async function postPendingNotice() {
  const st = await getSetting('pending_post')
  if (!st.ok) return { ok: false, error: 'Не удалось прочитать настройки: ' + st.error }
  const last = Date.parse(st.value?.at || '') || 0
  if (Date.now() - last < PENDING_POST_EVERY_MS) {
    return { ok: false, error: `Такой пост уже был ${fmtDate(st.value.at)}. Повторить можно через 14 дней.` }
  }
  const chatId = await resolveChatId()
  // Saved first: a double tap never posts twice.
  const w = await setSetting('pending_post', { at: new Date().toISOString() })
  if (!w.ok) return { ok: false, error: w.error }
  const r = await tg('sendMessage', {
    chat_id: chatId,
    text: PENDING_POST_TEXT,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [[{ text: '💳 Тарифы и вступление', url: `https://t.me/${await botUsername()}?start=join` }]] },
  })
  if (!r.ok) {
    await setSetting('pending_post', st.value || {})
    return { ok: false, error: 'Telegram: ' + r.description }
  }
  await setSetting('pending_post', { at: new Date().toISOString(), message_id: r.result.message_id })
  return { ok: true, message_id: r.result.message_id }
}

// ── Money (/admin/tower «Деньги и воронка») ──────────────────────────────────
// Live subscriptions only (test mode rows are left out).
// A join request without a payment stays 'pending' in our table for good:
// Telegram does not tell the bot when it is declined or withdrawn. So `pending`
// here = the last JOIN_FRESH_DAYS days, older unpaid ones are `stale`.
// → { mrr, active:{ basic, admin }, payingNow, everPaid, cancelled,
//     joins:{ total, paid, pending, stale, freshDays },
//     sourceReady, bySource:[{ source, total, paid, pending, stale }] }
export const JOIN_FRESH_DAYS = 7
export const joinFreshSince = () => new Date(Date.now() - JOIN_FRESH_DAYS * 86400000).toISOString()
export async function moneyStats() {
  const db = getDb()
  const [{ data: subs, error: sErr }, { data: joinsRaw, error: jErr }] = await Promise.all([
    db.from('tg_subscriptions')
      .select('telegram_user_id, plan, status, paid_until, approved_at, was_member_before, livemode, stripe_subscription_id')
      .eq('livemode', true).limit(10000),
    db.from('tg_join_requests').select('telegram_user_id, status, requested_at, source').limit(10000),
  ])
  if (sErr) throw new Error('tg_subscriptions: ' + sErr.message)
  let joins = joinsRaw
  let sourceReady = true
  if (jErr && isMissingSchema(jErr)) {
    // migration_tower_source.sql ещё не выполнен — считаем без меток
    sourceReady = false
    const r = await db.from('tg_join_requests').select('telegram_user_id, status, requested_at').limit(10000)
    if (r.error) throw new Error('tg_join_requests: ' + r.error.message)
    joins = r.data
  } else if (jErr) throw new Error('tg_join_requests: ' + jErr.message)
  const active = { basic: 0, admin: 0 }
  const everPaid = new Set()
  let cancelled = 0
  for (const s of subs || []) {
    if (!s.stripe_subscription_id) continue
    if (s.paid_until) everPaid.add(String(s.telegram_user_id))
    if (isActiveStatus(s.status)) active[s.plan === 'admin' ? 'admin' : 'basic'] += 1
    else if (s.status === 'canceled') cancelled += 1
  }
  const j = { total: 0, paid: 0, pending: 0, stale: 0, freshDays: JOIN_FRESH_DAYS }
  const by = {}
  const freshSince = Date.parse(joinFreshSince())
  for (const r of joins || []) {
    j.total += 1
    const src = sourceReady ? (r.source || 'unknown') : 'unknown'
    const b = by[src] || (by[src] = { source: src, total: 0, paid: 0, pending: 0, stale: 0 })
    b.total += 1
    if (r.status === 'approved') { j.paid += 1; b.paid += 1 }
    else if (r.status === 'pending' && Date.parse(r.requested_at) >= freshSince) { j.pending += 1; b.pending += 1 }
    else if (r.status === 'pending') { j.stale += 1; b.stale += 1 }
  }
  return {
    mrr: active.basic * PLANS.basic.priceUsd + active.admin * PLANS.admin.priceUsd,
    active,
    payingNow: active.basic + active.admin,
    everPaid: everPaid.size,
    cancelled,
    joins: j,
    sourceReady,
    bySource: Object.values(by).sort((a, b) => b.total - a.total),
  }
}

// ── «Закрепить кнопку приложения в группе» (/admin/tower) ───────────────────
// One message with the open-app url button, pinned without a notification.
// Pressed again → the stored message is edited, never a second one posted.
// Doubles as the group announcement of the app (plain text, no parse_mode).
export const PIN_TEXT = [
  '🗼 Мужики, в приложении группы теперь есть РАБОТА!',
  '',
  '💼 Работа — доска объявлений: кто ищет людей и кто ищет работу. С контактами: нашёл подходящее — жмёшь «Написать в Telegram» и договариваешься напрямую.',
  '⭐ Люди — рейтинг монтажников и отзывы коллег. Перед тем как брать человека на объект — посмотри, что о нём пишут.',
  '👷 Команды — собери свою или попросись в чужую.',
  '',
  'Смотреть объявления и писать авторам могут все. Разместить своё — вакансию или «ищу работу» — с подпиской от $10/мес. С тарифом Admin вакансия ещё и публикуется в группе и 7 дней висит на доске первой.',
  '',
  'Приложение открывается прямо поверх чата — кнопка всегда здесь, в закрепе 👇',
].join('\n')

// → { ok, message_id, edited, pinned, pinError, error? }
export async function pinAppMessage() {
  const st = await getSetting('pinned_app_message')
  if (!st.ok) return { ok: false, error: 'Сначала выполните в Supabase lib/migration_tower_miniapp.sql' }
  let chatId
  try {
    chatId = await resolveChatId()
  } catch (e) {
    return { ok: false, error: 'Группа не найдена: ' + (e?.message || 'unknown') }
  }
  const url = await appLink('home')
  const reply_markup = { inline_keyboard: [[{ text: '🗼 Открыть приложение', url }]] }
  const prev = st.value && typeof st.value === 'object' ? st.value : null
  let messageId = null
  let edited = false
  if (prev && Number(prev.chat_id) === Number(chatId) && Number(prev.message_id) > 0) {
    const e = await tg('editMessageText', {
      chat_id: chatId,
      message_id: Number(prev.message_id),
      text: PIN_TEXT,
      reply_markup,
      link_preview_options: { is_disabled: true },
    })
    if (e.ok || /not modified/i.test(e.description || '')) {
      messageId = Number(prev.message_id)
      edited = true
    }
  }
  if (!messageId) {
    const s = await tg('sendMessage', {
      chat_id: chatId,
      text: PIN_TEXT,
      reply_markup,
      link_preview_options: { is_disabled: true },
    })
    if (!s.ok || !s.result?.message_id) return { ok: false, error: s.description || 'sendMessage failed' }
    messageId = s.result.message_id
    const w = await setSetting('pinned_app_message', { chat_id: chatId, message_id: messageId })
    if (!w.ok) console.warn('[tower] pinned message not stored:', w.error)
  }
  const p = await tg('pinChatMessage', { chat_id: chatId, message_id: messageId, disable_notification: true })
  return { ok: true, message_id: messageId, edited, pinned: !!p.ok, pinError: p.ok ? null : (p.description || null) }
}
