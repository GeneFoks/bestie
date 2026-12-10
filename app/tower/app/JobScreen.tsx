// @ts-nocheck
'use client'

// One listing («Работа»): every field, contacts («Написать в Telegram» → the
// author's chat; the phone: call / copy), the author (→ their reviews).
// The author: «Изменить», «Продлить» (+30 days, once per 3 days), «Закрыть».
// A vacancy posted on Basic: «Опубликовать в группе» once, after the upgrade
// to Admin (viewer.canBoost; without Admin the server answers 'gate_admin').
// Group admins: «Скрыть». The server decides every permission (viewer.*) and
// checks it again on POST.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Send, Phone, Copy, Pencil, RefreshCw, XCircle, EyeOff, Lock, Megaphone } from 'lucide-react'
import { telHref, LISTING_LIMITS } from '@/lib/tower-app-shared'
import { useApp } from './ctx'
import { confirmTg } from './tg'
import {
  Avatar, Btn, Card, ErrorBox, ListingStatusTag, RatingMini, Section, SkeletonList, TopBar,
  copyText, cx, fmtDate, placeText, skillLabel, timeAgo,
} from './ui'
import s from './miniapp.module.css'

const L = LISTING_LIMITS

export default function JobScreen({ id, visible = true }) {
  const { api, push, back, toast, haptic, openTg } = useApp()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [needAdmin, setNeedAdmin] = useState(null) // the 'gate_admin' answer: { price, manage }
  const busyRef = useRef(false)
  const wasVisible = useRef(visible)
  const hasData = useRef(false)

  const load = useCallback(async (silent = false) => {
    if (!silent) setError('')
    const r = await api.get('jobs', { id })
    if (r.ok) {
      hasData.current = true
      setData(r)
      setError('')
    } else if (!silent || !hasData.current) {
      setError(r.error)
    }
    return r
  }, [api, id])

  useEffect(() => { load(false) }, [load])

  // Back from «Изменить» → fresh data.
  useEffect(() => {
    if (visible && !wasVisible.current) load(true)
    wasVisible.current = visible
  }, [visible])

  const act = async (action, confirmMsg = '', okText = '') => {
    if (busyRef.current) return
    if (confirmMsg && !(await confirmTg(confirmMsg))) return
    busyRef.current = true
    setBusy(action)
    const r = await api.post('jobs', { action, id })
    busyRef.current = false
    setBusy('')
    if (r.ok) {
      haptic.ok()
      if (okText) toast(okText, 'ok')
      if (action === 'boost') setNeedAdmin(null)
    } else if (r.code === 'gate_admin') {
      haptic.err()
      setNeedAdmin({ price: r.post?.prices?.admin ?? 30, manage: r.post?.manage || '' })
    } else {
      toast(r.error, 'error')
    }
    load(true)
  }

  const l = data?.listing
  const v = data?.viewer || {}
  const c = l?.contact || {}
  const hiring = l?.kind === 'hiring'
  const tgUrl = c.username ? 'https://t.me/' + c.username : ''
  const tel = telHref(c.phone)

  const write = () => {
    if (!tgUrl) return
    haptic.tap()
    openTg(tgUrl)
  }
  const copyPhone = async () => {
    if (await copyText(c.phone)) {
      haptic.ok()
      toast('Номер скопирован', 'ok')
    } else {
      toast(c.phone)
    }
  }

  const facts = l ? [
    ['Где', placeText(l, true)],
    [hiring ? 'Оплата' : 'Желаемая оплата', l.pay],
    ['Суточные', l.perDiem],
    ['Срок', l.duration],
  ].filter((f) => !!f[1]) : []

  return (
    <>
      <TopBar title={l ? (hiring ? 'Вакансия' : 'Ищу работу') : 'Объявление'} onBack={back} />
      <div className={s.pageNoBar}>
        {!data && !error && (
          <>
            <div className={s.skel} style={{ height: 240, marginBottom: 12 }} />
            <SkeletonList n={2} h={80} />
          </>
        )}
        {!data && error && <ErrorBox text={error} onRetry={() => load(false)} />}

        {l && (
          <>
            {l.status === 'expired' && (
              <div className={s.notice}>
                <Lock size={16} />
                {v.owner
                  ? 'Объявление истекло — его нет на доске. Продли, чтобы оно снова появилось.'
                  : 'Объявление истекло — его нет на доске.'}
              </div>
            )}
            {l.status === 'closed' && (
              <div className={s.notice}><Lock size={16} />Объявление закрыто — его нет на доске.</div>
            )}
            {l.status === 'hidden' && (
              <div className={s.notice}><EyeOff size={16} />Скрыто модератором — объявления нет на доске.</div>
            )}

            <Card className={s.jobHero}>
              <div className={s.jobKicker}>
                <span>{hiring ? 'Ищут людей' : 'Ищет работу'}</span>
                {l.boosted && <span className={cx(s.pill, s.pillGold)}>📢 Admin</span>}
                {(v.owner || v.moderator) && <ListingStatusTag status={l.status} />}
              </div>
              <h1 className={s.jobH1}>{l.title}</h1>
              {l.company && <div className={s.jobCompanyBig}>{l.company}</div>}
              <div className={s.jobFacts}>
                {facts.map(([k, val]) => (
                  <div key={k} className={s.jobFact}>
                    <span className={s.jobFactLabel}>{k}</span>
                    <span className={s.jobFactValue}>{val}</span>
                  </div>
                ))}
              </div>
              {l.skills?.length > 0 && (
                <div className={s.jobSkills}>
                  {l.skills.map((code) => <span key={code} className={s.miniTag}>{skillLabel(code)}</span>)}
                </div>
              )}
              {l.description && <div className={s.jobDesc}>{l.description}</div>}
              <div className={s.jobDates}>
                Размещено {fmtDate(l.createdAt)}
                {l.bumpedAt && l.bumpedAt !== l.createdAt ? ` · продлено ${timeAgo(l.bumpedAt)}` : ''}
                {v.owner && l.status === 'open' ? ` · на доске до ${fmtDate(l.expiresAt)}` : ''}
                {v.owner && l.inGroup ? ' · есть в группе' : ''}
              </div>
            </Card>

            <Section title="Контакты">
              <Card>
                {tgUrl && (
                  <>
                    <Btn block icon={<Send size={18} />} onClick={write} track="tower_job_write">
                      Написать в Telegram
                    </Btn>
                    <div className={s.contactUser}>@{c.username}</div>
                  </>
                )}
                {c.phone && (
                  <div className={s.phoneRow}>
                    <a className={s.phoneLink} href={tel} data-track="tower_job_call">
                      <Phone size={18} />
                      <span>{c.phone}</span>
                    </a>
                    <Btn size="md" variant="soft" icon={<Copy size={16} />} onClick={copyPhone} track="tower_job_copy">
                      Копировать
                    </Btn>
                  </div>
                )}
              </Card>
            </Section>

            <Section title="Автор">
              <button
                type="button"
                className={s.personRow}
                onClick={() => push('person', { id: l.author.id })}
                data-track="tower_job_author"
              >
                <Avatar id={l.author.id} name={l.author.name} size={44} />
                <span className={s.personMid}>
                  <span className={s.personName}>
                    <span className={s.personNameText}>{l.author.name}</span>
                    {v.owner && <span className={s.youTag}>это ты</span>}
                  </span>
                  <span className={s.personSub}>Отзывы и рейтинг — нажми</span>
                </span>
                <RatingMini avg={l.author.avg} count={l.author.count} />
              </button>
            </Section>

            {v.canBoost && (
              <Section title="Показать в группе">
                <Card>
                  <div className={s.planText}>
                    Вакансия уйдёт в группу «Вышки в США» и поднимется наверх доски на {L.BOOST_DAYS} дней. Один раз, с тарифом Admin.
                  </div>
                  {needAdmin ? (
                    <>
                      <div className={s.notice} style={{ marginTop: 12 }}>
                        <Lock size={16} />
                        <span>Сейчас у тебя нет тарифа Admin — он стоит ${needAdmin.price}/мес. После смены вернись сюда и нажми ещё раз.</span>
                      </div>
                      <Btn block size="md" onClick={() => openTg(needAdmin.manage)} style={{ marginTop: 12 }} track="tower_job_boost_plan">
                        Сменить тариф
                      </Btn>
                    </>
                  ) : null}
                  <Btn
                    block
                    size="md"
                    variant={needAdmin ? 'soft' : 'primary'}
                    icon={<Megaphone size={16} />}
                    loading={busy === 'boost'}
                    disabled={!!busy && busy !== 'boost'}
                    onClick={() => act('boost', '', 'Вакансия опубликована в группе ✅')}
                    style={{ marginTop: 12 }}
                    track="tower_job_boost"
                  >
                    {needAdmin ? 'Проверить снова' : 'Опубликовать в группе'}
                  </Btn>
                </Card>
              </Section>
            )}

            {v.owner && (v.canEdit || v.canClose) && (
              <Section title="Управление">
                <div className={s.twoBtns}>
                  <Btn
                    size="md"
                    variant="soft"
                    icon={<Pencil size={16} />}
                    disabled={!v.canEdit || !!busy}
                    onClick={() => push('jobForm', { id: l.id })}
                    track="tower_job_edit"
                  >
                    Изменить
                  </Btn>
                  <Btn
                    size="md"
                    variant="outline"
                    icon={<RefreshCw size={16} />}
                    loading={busy === 'renew'}
                    disabled={!v.canRenew || !!busy}
                    onClick={() => act('renew', '', `Продлено на ${L.LIFETIME_DAYS} дней ✅`)}
                    track="tower_job_renew"
                  >
                    Продлить
                  </Btn>
                </div>
                {v.canRenew ? (
                  <div className={s.smallNote}>«Продлить» — ещё {L.LIFETIME_DAYS} дней на доске, объявление поднимется наверх.</div>
                ) : v.renewAt ? (
                  <div className={s.smallNote}>
                    Продлить можно с {fmtDate(v.renewAt)} — раз в {L.RENEW_DAYS} дня, на {L.LIFETIME_DAYS} дней.
                  </div>
                ) : null}
                <Btn
                  variant="danger"
                  size="md"
                  block
                  icon={<XCircle size={16} />}
                  loading={busy === 'close'}
                  disabled={!v.canClose || (!!busy && busy !== 'close')}
                  onClick={() => act('close', 'Закрыть объявление? Оно пропадёт с доски, открыть его снова будет нельзя.', 'Объявление закрыто')}
                  style={{ marginTop: 12 }}
                  track="tower_job_close"
                >
                  Закрыть объявление
                </Btn>
              </Section>
            )}

            {v.canHide && (
              <Section title="Модерация">
                <Btn
                  variant="danger"
                  size="md"
                  block
                  icon={<EyeOff size={16} />}
                  loading={busy === 'hide'}
                  disabled={!!busy && busy !== 'hide'}
                  onClick={() => act('hide', 'Скрыть объявление с доски? Автор увидит «Скрыто модератором».', 'Объявление скрыто')}
                  track="tower_job_hide"
                >
                  Скрыть объявление
                </Btn>
              </Section>
            )}
          </>
        )}
      </div>
    </>
  )
}
