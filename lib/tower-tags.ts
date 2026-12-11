// @ts-nocheck
// ============================================================================
// «Вышки в США» — the «Подписчик» tag next to the names of paying members
// (Bot API setChatMemberTag). The Admin plan has its own badge («Реклама»,
// lib/tower.ts) and those people are administrators — a tag is for regular
// members only.
//
// A separate hourly reconcile (netlify/functions/tower-tags.mts), so nothing in
// the payment / access code depends on it. Rules:
//  - only a paid, live subscription gets the tag; nobody is marked «not paid»;
//  - someone's own tag is never overwritten, only an empty one is filled;
//  - when the subscription ends, the tag goes — only if it still says MEMBER_TAG.
// Needs the bot's can_manage_tags right; without it nothing is sent.
// tg_bot_settings: 'member_tags_on' = { enabled }, 'member_tags' = { ids } —
// people we tagged, i.e. whose tag has to be taken off one day.
// ============================================================================
import { tg, getDb, getBot, getSetting, setSetting, resolveChatId, memberStatus, isMembershipRow } from '@/lib/tower'

export const MEMBER_TAG = 'Подписчик' // 0–16 characters, no emoji
const TIME_BUDGET_MS = 7000
const CONCURRENCY = 4

export async function memberTagsEnabled() {
  const s = await getSetting('member_tags_on')
  if (!s.ok) throw new Error(s.error || 'setting not read')
  return s.value?.enabled !== false
}

export async function setMemberTagsEnabled(enabled) {
  return setSetting('member_tags_on', { enabled: !!enabled })
}

async function taggedIds() {
  const s = await getSetting('member_tags')
  if (!s.ok) throw new Error(s.error || 'setting not read')
  return (Array.isArray(s.value?.ids) ? s.value.ids : []).map(Number).filter(Boolean)
}

async function botCanTag(chatId) {
  const me = await getBot()
  if (!me?.id) return null
  const r = await tg('getChatMember', { chat_id: chatId, user_id: me.id })
  return r.ok ? !!r.result?.can_manage_tags : null // null = couldn't check
}

// Off → every tag we gave is taken back. → { ok, added, removed, … }. Never throws.
export async function syncMemberTags() {
  const out: any = { ok: true, added: 0, removed: 0, kept_own: 0, errors: 0 }
  try {
    const enabled = await memberTagsEnabled()
    const before = await taggedIds()
    if (!enabled && !before.length) return { ...out, reason: 'off' }

    const chatId = await resolveChatId()
    const can = await botCanTag(chatId)
    if (!can) return { ...out, ok: can === false, reason: can === false ? 'no_right' : 'unknown' }

    const { data, error } = await getDb().from('tg_subscriptions')
      .select('telegram_user_id, plan, status, paid_until, removed_at, stripe_subscription_id, livemode')
      .eq('chat_id', chatId)
      .not('stripe_subscription_id', 'is', null)
      .is('removed_at', null)
      .limit(2000)
    // Never take tags off because the list could not be read.
    if (error) throw new Error('subscriptions: ' + error.message)

    const paid = new Set(enabled
      ? (data || []).filter((r) => r.livemode !== false && isMembershipRow(r)).map((r) => Number(r.telegram_user_id))
      : [])
    const tagged = new Set(before)
    // To take off first, then people without our tag yet, then the re-check.
    const todo = [
      ...before.filter((id) => !paid.has(id)),
      ...[...paid].filter((id) => !tagged.has(id)),
      ...before.filter((id) => paid.has(id)),
    ]

    const started = Date.now()
    for (let i = 0; i < todo.length; i += CONCURRENCY) {
      if (Date.now() - started > TIME_BUDGET_MS) { out.skipped_time = todo.length - i; break }
      await Promise.all(todo.slice(i, i + CONCURRENCY).map(async (id) => {
        const m = await memberStatus(chatId, id)
        if (!m.ok) { out.errors += 1; return }
        const regular = m.isMember && (m.status === 'member' || m.status === 'restricted')
        const tag = m.member?.tag || ''
        if (paid.has(id)) {
          if (!regular) { tagged.delete(id); return } // an admin, or not in the group
          if (tag === MEMBER_TAG) { tagged.add(id); return }
          if (tag) { tagged.delete(id); out.kept_own += 1; return }
          const r = await tg('setChatMemberTag', { chat_id: chatId, user_id: id, tag: MEMBER_TAG })
          if (r.ok) { tagged.add(id); out.added += 1 } else { out.errors += 1; out.error = r.description }
          return
        }
        if (regular && tag === MEMBER_TAG) {
          const r = await tg('setChatMemberTag', { chat_id: chatId, user_id: id, tag: '' })
          if (!r.ok) { out.errors += 1; out.error = r.description; return } // kept in the list → next hour
          out.removed += 1
        }
        tagged.delete(id)
      }))
    }

    const after = [...tagged].sort((a, b) => a - b)
    if (after.join() !== [...before].sort((a, b) => a - b).join()) {
      const s = await setSetting('member_tags', { ids: after })
      if (!s.ok) { out.ok = false; out.error = 'list not saved: ' + s.error }
    }
    out.tagged = after.length
    if (out.errors) out.ok = false
    return out
  } catch (e) {
    return { ...out, ok: false, error: e?.message || 'error' }
  }
}

// For /admin/tower. membersCanEdit: people may write any tag themselves,
// «Подписчик» included — Telegram: omitted means «same as can_pin_messages».
export async function memberTagsInfo() {
  const [enabled, ids, chatId] = await Promise.all([memberTagsEnabled(), taggedIds(), resolveChatId()])
  const [botCan, chat] = await Promise.all([botCanTag(chatId), tg('getChat', { chat_id: chatId })])
  const p = chat.ok ? chat.result?.permissions : null
  return {
    enabled, tag: MEMBER_TAG, tagged: ids.length, botCan,
    membersCanEdit: p ? !!(p.can_edit_tag ?? p.can_pin_messages) : null,
  }
}
