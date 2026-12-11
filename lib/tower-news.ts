// @ts-nocheck
// ============================================================================
// «Вышки в США» — weekly news post. The site towerusajobs.com publishes its
// latest issue as /novosti/feed.json; the bot sends ONE post per issue to the
// group: headlines as links, a question, two buttons. Not pinned.
//
// When: netlify/functions/tower-news.mts calls /api/tower/news hourly in the
// daytime. An issue is sent only if
//  - the switch on /admin/tower is on (tg_bot_settings 'news_post');
//  - the issue has a question («ask») — older issues have none and stay off;
//  - it came out today … 2 days ago (Central time): an old issue never pops up
//    when the switch is turned on or the site is rebuilt;
//  - nobody sent it yet: the row 'news_post:<date>' is INSERTed before sending,
//    so two runs at once still give one post. The claim is released only when
//    Telegram clearly refused (4xx); after a timeout the post may be in the
//    group already, so the issue is left alone.
// ============================================================================
import { tg, esc, getDb, getSetting, setSetting, resolveChatId } from '@/lib/tower'

const NEWS_SITE = 'https://towerusajobs.com'
const FEED_URL = `${NEWS_SITE}/novosti/feed.json`
const MAX_AGE_DAYS = 2
const MAX_ITEMS = 6

export async function newsPostEnabled() {
  const s = await getSetting('news_post')
  if (!s.ok) throw new Error(s.error || 'setting not read')
  return s.value?.enabled !== false
}

export async function setNewsPost(enabled) {
  return setSetting('news_post', { enabled: !!enabled })
}

// → { date, ask, items:[{ title, url }] }. Throws when the feed is unusable.
async function loadIssue() {
  const res = await fetch(FEED_URL, { cache: 'no-store', signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`feed: HTTP ${res.status}`)
  const d = await res.json()
  const items = (Array.isArray(d?.items) ? d.items : [])
    .filter((n) => typeof n?.title === 'string' && n.title.trim() && String(n?.url || '').startsWith(`${NEWS_SITE}/novosti/`))
    .slice(0, MAX_ITEMS)
  if (!/^\d{4}-\d\d-\d\d$/.test(d?.date || '') || Number.isNaN(Date.parse(d.date)) || !items.length) throw new Error('feed: bad format')
  return { date: d.date, ask: String(d.ask || '').trim().slice(0, 300), items }
}

export function newsPostText(issue) {
  return [
    '<b>Новости вышек за неделю</b>',
    '',
    ...issue.items.map((n) => `• <a href="${esc(n.url)}">${esc(n.title.trim().slice(0, 200))}</a>`),
    '',
    'В каждой новости написано, что это значит для монтажника.',
    ...(issue.ask ? ['', esc(issue.ask)] : []),
  ].join('\n')
}

const BUTTONS = {
  inline_keyboard: [[
    { text: 'Читать на сайте', url: `${NEWS_SITE}/novosti/` },
    { text: 'Вакансии', url: `${NEWS_SITE}/#jobs` },
  ]],
}

// Why the issue must not be sent now, or '' if it may.
export function newsBlock(issue, now = Date.now()) {
  if (!issue.ask) return 'no_ask'
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now))
  const age = Math.round((Date.parse(today) - Date.parse(issue.date)) / 86400000)
  if (age < 0) return 'early'
  if (age > MAX_AGE_DAYS) return 'old'
  return ''
}

// → { ok, posted, reason? }. Never throws.
export async function postWeeklyNews() {
  try {
    if (!(await newsPostEnabled())) return { ok: true, posted: false, reason: 'off' }
    const issue = await loadIssue()
    const block = newsBlock(issue)
    if (block) return { ok: true, posted: false, reason: block, date: issue.date }

    const chatId = await resolveChatId()
    const db = getDb()
    const key = `news_post:${issue.date}`
    const claim = await db.from('tg_bot_settings').insert({ key, value: { state: 'sending' } })
    if (claim.error) {
      if (claim.error.code === '23505') return { ok: true, posted: false, reason: 'done', date: issue.date }
      throw new Error('claim: ' + claim.error.message)
    }

    const r = await tg('sendMessage', {
      chat_id: chatId,
      text: newsPostText(issue),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: BUTTONS,
    })
    if (!r.ok) {
      const refused = r.error_code >= 400 && r.error_code < 500
      if (refused) await db.from('tg_bot_settings').delete().eq('key', key)
      else await setSetting(key, { state: 'unknown', error: r.description || null })
      return { ok: false, posted: false, reason: refused ? 'refused' : 'unknown', date: issue.date, error: r.description }
    }
    const saved = await setSetting(key, {
      state: 'sent', at: new Date().toISOString(), chat_id: chatId, message_id: r.result?.message_id || null,
    })
    if (!saved.ok) console.warn('[tower/news] message id not stored:', saved.error)
    return { ok: true, posted: true, date: issue.date, message_id: r.result?.message_id || null }
  } catch (e) {
    return { ok: false, posted: false, reason: 'error', error: e?.message || 'error' }
  }
}

// For /admin/tower: the switch, the latest issue, its state and the post text.
export async function newsPostInfo() {
  const enabled = await newsPostEnabled()
  try {
    const issue = await loadIssue()
    const row = await getSetting(`news_post:${issue.date}`)
    return { enabled, date: issue.date, items: issue.items, ask: issue.ask, block: newsBlock(issue), row: row.ok ? row.value : null }
  } catch (e) {
    return { enabled, feedError: e?.message || 'error' }
  }
}
