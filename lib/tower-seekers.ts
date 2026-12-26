// @ts-nocheck
// ============================================================================
// «Ищу работу» written in the group → the «Работа» board and towerusajobs.com,
// only after the author's own tap.
//
// looksLikeSeeker() (lib/tower-seeker-text.ts) is a cheap text check on every
// group message. On a hit the bot answers that message with a preview and
// «Да, показать» / «Нет» — for the author only. The answer goes away after a
// day (tg_ephemeral_messages). Nothing is stored before the tap: the text is
// read from the message the bot replied to.
// Never shown: phones, links, e-mails (withoutContacts). Contact = the
// author's verified @username; without one the bot asks to set it first.
//
// Not asked: open seeking listing already on the board, one hidden by a
// moderator, asked in the last 7 days (tg_bot_settings 'seekers_asked').
// On/off on /admin/tower (tg_bot_settings 'seekers').
// ============================================================================
import { createHash } from 'crypto'
import { tg, dm, esc, getSetting, setSetting, rememberEphemeral, isTowerChat } from '@/lib/tower'
import { US_STATES } from '@/lib/tower-app-shared'
import { seekerListing } from '@/lib/tower-seeker-text'
import { seekerState, createSeekerListing, appJobAction } from '@/lib/tower-jobs'

const DAY = 24 * 3600 * 1000
const ASK_EVERY_MS = 7 * DAY
const ASK_TTL_SEC = 24 * 3600
const SETTING_TTL_MS = 60 * 1000
const SITE_URL = 'https://towerusajobs.com/#seekers'
const FAILED = '⚠️ Не получилось. Попробуй ещё раз.'

let enabledCache = null
export async function seekersEnabled() {
  if (enabledCache && Date.now() - enabledCache.at < SETTING_TTL_MS) return enabledCache.on
  const st = await getSetting('seekers')
  // Can't read the switch → don't write to the group.
  const on = st.ok && st.value?.enabled !== false
  enabledCache = { at: Date.now(), on }
  return on
}

export async function setSeekers(enabled) {
  const r = await setSetting('seekers', { enabled: !!enabled })
  enabledCache = null
  return r
}

const textOf = (msg) => String(msg?.text || msg?.caption || '')
const idOf = (msg) => {
  const h = createHash('sha256').update(`seeker:${msg.chat.id}:${msg.message_id}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const placeOf = (states) => (states.length
  ? states.map((c) => US_STATES.find((s) => s.code === c)?.name || c).join(', ')
  : 'Любой штат')

// The bot's question under the message.
export function askText(from, x) {
  const lines = [
    `${esc(from.first_name || 'Привет')}, показать твоё объявление на сайте towerusajobs.com и в приложении группы? Это бесплатно.`,
    '',
    `<b>${esc(x.title)}</b>`,
    `${esc(placeOf(x.states))} · ${esc(x.pay)}`,
    '',
    'Сайт открыт для всех, в приложении виден весь текст сообщения. Телефон не показываем, писать тебе будут в Telegram. Через 30 дней объявление исчезнет само.',
  ]
  if (!from.username) {
    lines.push('', 'Сначала заведи имя пользователя: Telegram → Настройки → Имя пользователя. Без него тебе не смогут написать.')
  }
  return lines.join('\n')
}

// Asked in the last 7 days? Remembers this time. Can't read → don't ask.
async function claimAsk(uid) {
  const st = await getSetting('seekers_asked')
  if (!st.ok) return false
  const now = Date.now()
  const kept = Object.fromEntries(Object.entries(st.value?.at || {}).filter(([, t]) => now - Number(t) < ASK_EVERY_MS))
  if (kept[uid]) return false
  kept[uid] = now
  return (await setSetting('seekers_asked', { at: kept })).ok
}

export async function handleSeekerMessage(msg) {
  const from = msg.from
  if (!(await seekersEnabled())) return { action: 'off' }
  const state = await seekerState(from.id)
  if (!state.ok || state.open || state.blocked) return { action: 'skip' }
  if (!(await claimAsk(from.id))) return { action: 'asked_before' }
  const params: any = {
    chat_id: msg.chat.id,
    text: askText(from, seekerListing(textOf(msg))),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    disable_notification: true,
    reply_parameters: { message_id: msg.message_id },
    reply_markup: { inline_keyboard: [[
      { text: '✅ Да, показать', callback_data: `sk:y:${from.id}` },
      { text: 'Нет', callback_data: `sk:n:${from.id}` },
    ]] },
  }
  if (msg.is_topic_message && msg.message_thread_id) params.message_thread_id = msg.message_thread_id
  const r = await tg('sendMessage', params)
  if (!r.ok) {
    console.warn('[tower/seekers] ask failed:', r.description)
    return { action: 'failed' }
  }
  await rememberEphemeral(msg.chat.id, r.result.message_id, ASK_TTL_SEC)
  return { action: 'asked' }
}

const shownText = (title) =>
  `✅ Объявление на сайте и в приложении:\n<b>${esc(title)}</b>\n\n` +
  'Нашёл работу? Убери его кнопкой ниже. Позже это можно сделать в приложении: «Я» → «Мои объявления».'
const shownButtons = (id) => [
  [{ text: '🌐 Посмотреть на сайте', url: SITE_URL }],
  [{ text: 'Убрать объявление', callback_data: `sk:x:${id}` }],
]

export const isSeekerCallback = (data) => /^sk:[ynx]:/.test(String(data || ''))

// 'sk:y:<uid>' | 'sk:n:<uid>' (group), 'sk:x:<listing id>' (group or DM).
// Always answered; alert = a window the person has to close.
export async function handleSeekerCallback(cq) {
  let answer = ''
  let alert = false
  try {
    const from = cq.from
    const m = cq.message
    const [, act, arg] = String(cq.data).split(':')
    const isGroup = m?.chat?.type === 'supergroup' || m?.chat?.type === 'group'
    if (!m?.chat || (isGroup && !(await isTowerChat(m.chat)))) return
    const edit = (text, buttons = []) => tg('editMessageText', {
      chat_id: m.chat.id, message_id: m.message_id, text, parse_mode: 'HTML',
      link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: buttons },
    })
    if (act === 'x') {
      const r = await appJobAction(from, { action: 'close', id: arg })
      if (r.ok) {
        answer = 'Объявление убрано'
        await edit('Объявление убрано с сайта и из приложения.')
      } else {
        answer = r.code === 'forbidden' ? 'Убрать может только автор' : r.error || FAILED
      }
      return
    }
    if (!isGroup) return
    if (String(from.id) !== arg) {
      answer = 'Эта кнопка для автора сообщения'
      return
    }
    if (act === 'n') {
      answer = 'Хорошо, не показываю'
      await tg('deleteMessage', { chat_id: m.chat.id, message_id: m.message_id })
      return
    }
    const src = m.reply_to_message
    if (!src || Number(src.from?.id) !== Number(from.id) || !textOf(src)) {
      answer = 'Сообщение удалено. Напиши его ещё раз.'
      alert = true
      return
    }
    if (!from.username) {
      answer = 'Сначала заведи имя пользователя: Настройки → Имя пользователя. Потом нажми кнопку ещё раз.'
      alert = true
      return
    }
    const id = idOf({ chat: m.chat, message_id: src.message_id })
    const state = await seekerState(from.id)
    if (!state.ok) { answer = FAILED; return }
    if (state.blocked) { answer = 'Админ скрыл твоё объявление. Напиши админу группы.'; alert = true; return }
    if (state.open && state.open.id !== id) {
      answer = 'Твоё объявление уже на сайте'
      await edit(shownText(state.open.title), shownButtons(state.open.id))
      return
    }
    const x = seekerListing(textOf(src))
    const r = await createSeekerListing(from, { id, ...x })
    if (!r.ok) { answer = r.error || FAILED; alert = true; return }
    answer = 'Готово! Объявление на сайте'
    await edit(shownText(x.title), shownButtons(id))
    // The group answer goes away in a day; the DM (if the bot may write) stays.
    if (!r.repeat) await dm(from.id, shownText(x.title), shownButtons(id))
  } catch (e) {
    console.error('[tower/seekers] callback:', e?.message || e)
    answer = FAILED
  } finally {
    const r = await tg('answerCallbackQuery', { callback_query_id: cq.id, ...(answer ? { text: answer, show_alert: alert } : {}) })
    if (!r.ok) console.warn('[tower/seekers] answerCallbackQuery:', r.description)
  }
}
