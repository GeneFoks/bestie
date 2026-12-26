// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import {
  getDb, dm, esc, fmtDate, webhookSecret, safeEqual, payUrl, portalUrl, tg, getBot, appUrl, cleanupEphemeral,
  resolveChatId, isTowerChat, botUsername, memberStatus, isBannedByAdmin, loadRow, enforceActive,
  isActiveStatus, isLiveStatus, PLANS, joinSource, isMissingSchema, GROUP_NAME, GROUP_URL, ADMIN_TITLE, BANNED_TEXT, ABOUT_TEXT, PLANS_TEXT, whyPaidText,
} from '@/lib/tower'
import {
  handleTeamsPrivate, handleGroupCommand, handleCallback, parseGroupCommand, profileAfterStart,
  upsertPerson, HELP_TEXT, TEAMS_ERROR_TEXT,
} from '@/lib/tower-teams'
import { looksLikeAd, handleAdMessage, sendAdsInfo } from '@/lib/tower-ads'
import { looksLikeSeeker } from '@/lib/tower-seeker-text'
import { handleSeekerMessage, handleSeekerCallback, isSeekerCallback } from '@/lib/tower-seekers'

// Webhook for @TowerCrewBot («Вышки в США»). Registered from /admin/tower.
export const dynamic = 'force-dynamic'

const ok = () => NextResponse.json({ ok: true })

// ── chat_join_request ───────────────────────────────────────────────────────
async function onJoinRequest(jr) {
  const db = getDb()
  const from = jr.from
  const chatId = jr.chat.id
  const userId = from.id
  const dmTo = jr.user_chat_id || userId
  const now = new Date().toISOString()

  // For @username → id lookups (/review @username). Never throws.
  await upsertPerson(from)

  const jrow = {
    chat_id: chatId,
    telegram_user_id: userId,
    user_chat_id: jr.user_chat_id || null,
    username: from.username || null,
    first_name: from.first_name || null,
    status: 'pending',
    requested_at: now,
    resolved_at: null,
    source: joinSource(jr),
  }
  const up = await db.from('tg_join_requests').upsert(jrow, { onConflict: 'chat_id,telegram_user_id' })
  if (up.error && isMissingSchema(up.error)) {
    // колонки source ещё нет (lib/migration_tower_source.sql) — пишем заявку без метки
    delete jrow.source
    await db.from('tg_join_requests').upsert(jrow, { onConflict: 'chat_id,telegram_user_id' })
  }

  const row = await loadRow(chatId, userId)

  // Already paying → let them straight in. DM first: user_chat_id only works
  // while the request is still pending.
  if (row && row.stripe_subscription_id && isActiveStatus(row.status)) {
    await dm(dmTo, row.approved_at
      ? `С возвращением! ✅ Подписка активна — заявка в «${GROUP_NAME}» одобрена.`
      : `Подписка активна ✅ Заявка одобрена — добро пожаловать в «${GROUP_NAME}»!`,
      [[{ text: '👉 Открыть группу', url: GROUP_URL }]])
    const out = await enforceActive(row, { actions: [] }, { silent: true })
    console.log('[tower/telegram] join (active sub)', userId, JSON.stringify(out.actions))
    return
  }

  const link = { u: userId, c: chatId, n: from.first_name, un: from.username }
  const bot = await botUsername()
  const hello = from.first_name ? `👋 ${esc(from.first_name)}, привет!` : '👋 Привет!'

  if (row && row.stripe_subscription_id && row.status === 'past_due') {
    await dm(dmTo,
      `${hello}\n\n⚠️ Не удалось списать оплату за подписку на «${GROUP_NAME}». ` +
      `Обновите карту — и заявку одобрим автоматически.`,
      [[{ text: '⚙️ Управлять подпиской', url: portalUrl(link) }]])
    return
  }

  await dm(dmTo,
    `${hello}\n\n` +
    `Группа <b>«${GROUP_NAME}»</b> — по подписке.\n\n` +
    `${ABOUT_TEXT}\n\n` +
    `${PLANS_TEXT}\n\n${whyPaidText()}\n\n` +
    `После оплаты заявка одобрится автоматически — ничего ждать не нужно.`,
    [
      [{ text: '💳 Выбрать тариф и оплатить', url: payUrl(link) }],
      [{ text: '🗼 Посмотреть приложение', web_app: { url: appUrl('home') } }],
      [{ text: '▶️ Запустить бота (чтобы получать уведомления)', url: `https://t.me/${bot}?start=join` }],
    ])
}

// ── Private chat: /start, /status, /manage ──────────────────────────────────
async function upsertBotUser(from) {
  await getDb().from('tg_bot_users').upsert({
    telegram_user_id: from.id,
    username: from.username || null,
    first_name: from.first_name || null,
    blocked_at: null,
  }, { onConflict: 'telegram_user_id' })
}

// Returns { isMember } — /start then adds the profile card for group members.
async function onStatus(from) {
  const chatId = await resolveChatId()
  const row = await loadRow(chatId, from.id)
  const link = { u: from.id, c: chatId, n: from.first_name, un: from.username }
  const m = await memberStatus(chatId, from.id)
  const banned = isBannedByAdmin(m)
  const res = { isMember: !!(m.ok && m.isMember) }

  if (row && row.stripe_subscription_id && isLiveStatus(row.status)) {
    const label = PLANS[row.plan]?.label || 'Basic'
    const until = fmtDate(row.paid_until)
    let text = row.cancel_at_period_end
      ? `Подписка <b>${label}</b> отменена — доступ сохранится до <b>${until}</b>.`
      : `✅ Подписка активна: <b>${label}</b>, оплачено до <b>${until}</b>.`
    if (row.status === 'past_due') {
      text = `⚠️ Не удалось списать оплату за <b>${label}</b>. Обновите карту — иначе доступ в группу закроется.`
    }
    const buttons = [[{ text: '⚙️ Управлять подпиской', url: portalUrl(link) }]]

    if (banned) {
      text += `\n\n${BANNED_TEXT}\nОтменить подписку можно кнопкой ниже.`
    } else if (m.ok && !m.isMember && isActiveStatus(row.status)) {
      // Paid but not inside yet → approve a pending request; otherwise they
      // apply via the group link and the bot approves it instantly.
      // (No invite links — those would let anyone in without paying.)
      const out = await enforceActive(row, { actions: [] }, { silent: true })
      if (out.inGroup) {
        res.isMember = true
        text += `\n\nЗаявка в группу одобрена 🎉`
        buttons.unshift([{ text: '👉 Открыть группу', url: GROUP_URL }])
      } else {
        text += `\n\nПодайте заявку в группу — одобрим автоматически.`
        buttons.unshift([{ text: '👉 Подать заявку в группу', url: GROUP_URL }])
      }
    } else {
      buttons.unshift([{ text: '👉 Открыть группу', url: GROUP_URL }])
    }
    await dm(from.id, text, buttons)
    return res
  }

  if (banned) {
    await dm(from.id, BANNED_TEXT)
    return res
  }

  // In the group without a plan (an old member): both plans are offered. Paying
  // never risks their place — checkout records was_member_before, so when the
  // subscription ends they are at most demoted, never removed.
  if (m.ok && m.isMember) {
    await dm(from.id,
      `Вы в группе «${GROUP_NAME}» ✅\n\n` +
      `Подписка нужна, чтобы оставлять отзывы коллегам:\n` +
      `• <b>Basic — $${PLANS.basic.priceUsd}/мес</b> — отзывы коллегам\n` +
      `• <b>Admin — $${PLANS.admin.priceUsd}/мес</b> — отзывы + можно публиковать вакансии и рекламу (без Admin бот их удаляет) и значок «${ADMIN_TITLE}»\n\n` +
      `Из группы никого не удаляем — оформить можно когда удобно.`,
      [
        [{ text: '💳 Оформить подписку', url: payUrl(link) }],
        [{ text: '🗼 Открыть приложение', web_app: { url: appUrl('me') } }],
      ])
    return res
  }

  await dm(from.id,
    `Группа <b>«${GROUP_NAME}»</b> — по подписке.\n\n` +
    `${ABOUT_TEXT}\n\n` +
    `${PLANS_TEXT}\n\n${whyPaidText()}\n\n` +
    `Подайте заявку в группу и оплатите — заявка одобрится автоматически.`,
    [
      [{ text: '💳 Выбрать тариф и оплатить', url: payUrl(link) }],
      [{ text: '🗼 Посмотреть приложение', web_app: { url: appUrl('home') } }],
      [{ text: '👥 Открыть группу', url: GROUP_URL }],
    ])
  return res
}

async function onManage(from) {
  const chatId = await resolveChatId()
  const row = await loadRow(chatId, from.id)
  const link = { u: from.id, c: chatId, n: from.first_name, un: from.username }
  if (row?.stripe_customer_id && row?.stripe_subscription_id) {
    // Ended → the portal alone is a dead end (nothing to manage): a new one too.
    if (!isLiveStatus(row.status)) {
      await dm(from.id,
        `Подписка на «${GROUP_NAME}» закончилась. Оформить новую — кнопкой ниже; счета и карта — в управлении.`,
        [
          [{ text: '💳 Оформить подписку заново', url: payUrl(link) }],
          [{ text: '⚙️ Управлять подпиской', url: portalUrl(link) }],
        ])
      return
    }
    await dm(from.id,
      `⚙️ Управление подпиской: смена тарифа (Basic ↔ Admin), карта, счета, отмена.`,
      [[{ text: '⚙️ Управлять подпиской', url: portalUrl(link) }]])
    return
  }
  await dm(from.id,
    `У вас пока нет подписки на «${GROUP_NAME}».\n\n${PLANS_TEXT}\n\n${whyPaidText()}`,
    [[{ text: '💳 Выбрать тариф и оплатить', url: payUrl(link) }]])
}

async function onPrivateMessage(msg) {
  const from = msg.from
  const text = String(msg.text || '').trim()
  const words = text.split(/\s+/)
  const cmd = words[0].split('@')[0].toLowerCase()
  await upsertBotUser(from)
  // Teams, profiles, reviews (lib/tower-teams.ts): their commands, deep links
  // (/start review_<id>) and multi-step answers. false = not theirs → the
  // subscription flow below runs exactly as before.
  try {
    if (await handleTeamsPrivate(msg, cmd, words)) return
  } catch (e) {
    console.error('[tower/telegram] teams failed:', e?.message || e)
    await dm(from.id, TEAMS_ERROR_TEXT)
    return
  }
  // Never leave the person without a reply (e.g. the group cannot be found
  // right now). dm() never throws.
  let status = null
  try {
    // t.me/<bot>?start=manage (from the web pages) arrives as "/start manage".
    if (cmd === '/manage' || (cmd === '/start' && words[1] === 'manage')) return await onManage(from)
    // From the group reply «Как разместить объявление» (lib/tower-ads.ts).
    if (cmd === '/start' && words[1] === 'ads') { await sendAdsInfo(from); return }
    if (cmd === '/start' || cmd === '/status') status = await onStatus(from)
  } catch (e) {
    console.error('[tower/telegram] status/manage failed:', e?.message || e)
    await dm(from.id,
      `⚠️ Бот сейчас не может проверить подписку на «${GROUP_NAME}». ` +
      `Мы уже чиним — попробуйте чуть позже или напишите админу.`)
    return
  }
  if (status) {
    // /start for a group member: the profile card right after the subscription message.
    if (cmd === '/start' && status.isMember) await profileAfterStart(from)
    return
  }
  await dm(from.id, HELP_TEXT, [[{ text: '🗼 Открыть приложение', web_app: { url: appUrl('home') } }]])
}

// ── Entry ───────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const expected = webhookSecret()
  const got = req.headers.get('x-telegram-bot-api-secret-token') || ''
  if (!expected || !safeEqual(got, expected)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  // The bot's short group replies are deleted after ~60 s: due ones go away on
  // every update (the bot gets every group message, chatter included).
  // Throttled inside, never throws; waited for at most 3 s at the end.
  const sweep = cleanupEphemeral().catch(() => null)
  try {
    return await handleUpdate(req)
  } finally {
    let timer
    await Promise.race([sweep, new Promise((r) => { timer = setTimeout(r, 3000) })])
    clearTimeout(timer)
  }
}

async function handleUpdate(req: NextRequest) {
  let update
  try {
    update = await req.json()
  } catch {
    return ok()
  }

  try {
    // Classify first — group chatter, channel posts etc. are dropped with no DB writes.
    let kind = null
    let adReason = ''
    if (update.chat_join_request) {
      if (await isTowerChat(update.chat_join_request.chat)) kind = 'join'
    } else if (update.edited_message) {
      // An innocent message edited into an ad goes the same way.
      const msg = update.edited_message
      const type = msg.chat?.type
      if ((type === 'supergroup' || type === 'group') && !(msg.from?.is_bot && !msg.sender_chat)) {
        const v = looksLikeAd(msg.text || msg.caption)
        if (v.ad && await isTowerChat(msg.chat)) { kind = 'ad'; adReason = v.reason }
      }
    } else if (update.message) {
      const msg = update.message
      const type = msg.chat?.type
      if (type === 'private' && msg.from && !msg.from.is_bot && typeof msg.text === 'string') {
        kind = 'private'
      } else if ((type === 'supergroup' || type === 'group') && msg.pinned_message && msg.from?.is_bot) {
        // «TowerCrew Bot закрепил(а) …» after «Закрепить кнопку приложения» —
        // the service message is removed (needs «Удаление сообщений»).
        const me = await getBot()
        if (me && msg.from.id === me.id && await isTowerChat(msg.chat)) {
          const d = await tg('deleteMessage', { chat_id: msg.chat.id, message_id: msg.message_id })
          if (!d.ok) console.warn('[tower/telegram] pin notice not deleted:', d.description)
        }
        return ok()
      } else if ((type === 'supergroup' || type === 'group') && msg.from && !msg.from.is_bot && !msg.sender_chat) {
        // The bot is an admin → it gets EVERY group message. Fast path: only our
        // commands (/review /profile /app /jobs … optionally @<this bot>) do any work;
        // everything else returns here with no DB call.
        const gc = parseGroupCommand(msg.text)
        if (gc && (!gc.bot || gc.bot.toLowerCase() === String(await botUsername()).toLowerCase()) &&
            await isTowerChat(msg.chat)) {
          kind = 'group'
        }
      }
      // Vacancies / ads without the Admin plan (lib/tower-ads.ts). A cheap text
      // check first; only a hit touches Telegram or the DB. Posts «as a channel»
      // come from a service bot account with sender_chat set — checked too.
      // The bot's own vacancy posts (the «Работа» board, lib/tower-jobs.ts) never
      // get here: Telegram doesn't send a bot its own messages, bot senders are
      // skipped below, and handleAdMessage allows them (forwards too).
      if (!kind && (type === 'supergroup' || type === 'group') && !(msg.from?.is_bot && !msg.sender_chat)) {
        const v = looksLikeAd(msg.text || msg.caption)
        if (v.ad && await isTowerChat(msg.chat)) { kind = 'ad'; adReason = v.reason }
        // «Ищу работу»: the bot offers to show it on the site (lib/tower-seekers.ts).
        // Only the person's own words — no forwards, no posts «as a channel».
        else if (!v.ad && !msg.sender_chat && !msg.forward_origin && msg.from &&
                 looksLikeSeeker(msg.text || msg.caption) && await isTowerChat(msg.chat)) kind = 'seeker'
      }
    } else if (update.callback_query) {
      const cq = update.callback_query
      if (cq.id && cq.from && !cq.from.is_bot) kind = 'callback'
    } else if (update.my_chat_member) {
      const mcm = update.my_chat_member
      console.log('[tower/telegram] my_chat_member', mcm.chat?.id, mcm.chat?.title || '', mcm.new_chat_member?.status)
      return ok()
    }
    if (!kind) return ok()

    // Dedupe (Telegram may redeliver to several instances).
    if (typeof update.update_id === 'number') {
      const { error } = await getDb().from('tg_bot_updates').insert({ update_id: update.update_id })
      if (error && error.code === '23505') return ok()
      if (error) console.warn('[tower/telegram] dedupe insert failed:', error.message)
    }

    if (kind === 'join') await onJoinRequest(update.chat_join_request)
    else if (kind === 'private') await onPrivateMessage(update.message)
    else if (kind === 'group') await handleGroupCommand(update.message)
    else if (kind === 'ad') await handleAdMessage(update.message || update.edited_message, adReason)
    else if (kind === 'seeker') await handleSeekerMessage(update.message)
    else if (kind === 'callback' && isSeekerCallback(update.callback_query.data)) await handleSeekerCallback(update.callback_query)
    else if (kind === 'callback') await handleCallback(update.callback_query)
  } catch (e) {
    console.error('[tower/telegram] error:', e?.message || e)
  }
  return ok()
}
