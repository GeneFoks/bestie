// @ts-nocheck
'use client'

// New / edit listing («Работа») — one screen, not a wizard. Every check is
// validateListing from lib/tower-app-shared — the server runs the same one.
// Before the form the server answers GET jobs?view=post: no paid plan →
// JobPostGate (personal pay link), at the limit → a note and no «Опубликовать».
// Telegram contact = the person's own @username (the server takes it from
// Telegram, never from the form); the phone is optional.
import { useEffect, useRef, useState } from 'react'
import { MapPin, ChevronDown, Check, Send, Megaphone, Globe } from 'lucide-react'
import { SKILLS, LISTING_LIMITS, validateListing, cleanPlace } from '@/lib/tower-app-shared'
import { useApp } from './ctx'
import { closingConfirm, confirmTg } from './tg'
import JobPostGate from './JobPostGate'
import {
  ActionBar, Btn, Chip, ErrorBox, JobCard, Segmented, Sheet, SkeletonList, StateMultiPicker, TopBar,
  cx, cpLen, stateName,
} from './ui'
import s from './miniapp.module.css'

const L = LISTING_LIMITS
const KIND_OPTIONS = [
  { value: 'hiring', label: 'Ищу людей' },
  { value: 'seeking', label: 'Ищу работу' },
]
// Fields with their own place on the form; any other error shows at the bottom.
const SHOWN = ['title', 'company', 'states', 'city', 'skills', 'pay', 'perDiem', 'duration', 'description', 'phone']
const fid = (f) => 'tw-job-' + f
// The listing's id, made once per form: pressing «Опубликовать» twice (or again
// after a lost answer) never makes a second listing. Old webviews have no
// crypto.randomUUID.
function newId() {
  try { if (crypto.randomUUID) return crypto.randomUUID() } catch {}
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-')
}
const blurOnEnter = (e) => { if (e.key === 'Enter') e.currentTarget.blur() }

export default function JobFormScreen({ id = null, kind: startKind = 'hiring', screenKey = '', visible = true }) {
  const { api, me, pop, back, replaceTop, registerBack, toast, haptic, resumeTick, openTg } = useApp()
  const editing = !!id
  const [post, setPost] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [loadErr, setLoadErr] = useState('')
  const [checking, setChecking] = useState(false)
  const [kind, setKind] = useState(startKind === 'seeking' ? 'seeking' : 'hiring')
  const [title, setTitle] = useState('')
  const [company, setCompany] = useState('')
  const [states, setStates] = useState([])
  const [city, setCity] = useState('')
  const [skills, setSkills] = useState([])
  const [pay, setPay] = useState('')
  const [perDiem, setPerDiem] = useState('')
  const [duration, setDuration] = useState('')
  const [description, setDescription] = useState('')
  const [phone, setPhone] = useState('')
  const [orig, setOrig] = useState(null) // editing: { boosted, inGroup } of the listing
  const [err, setErr] = useState(null) // { field, text }
  const [sheet, setSheet] = useState(false)
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const clientId = useRef('')
  const firstSent = useRef('') // the first create we sent, to notice edits made before a retry
  const cleanForm = useRef('') // the form as it was opened, to notice unsaved changes
  const askingRef = useRef(false)
  const checkingRef = useRef(false)
  const lastTick = useRef(resumeTick)

  const fill = (l) => {
    setKind(l.kind === 'seeking' ? 'seeking' : 'hiring')
    setTitle(l.title || '')
    setCompany(l.company || '')
    setStates(Array.isArray(l.states) ? l.states : [])
    setCity(l.city || '')
    setSkills(Array.isArray(l.skills) ? l.skills : [])
    setPay(l.pay || '')
    setPerDiem(l.perDiem || '')
    setDuration(l.duration || '')
    setDescription(l.description || '')
    setPhone(l.contact?.phone || '')
    setOrig({ boosted: !!l.boosted, inGroup: !!l.inGroup })
  }

  const load = async () => {
    setLoadErr('')
    const [p, j] = await Promise.all([
      api.get('jobs', { view: 'post' }),
      editing ? api.get('jobs', { id }) : Promise.resolve(null),
    ])
    if (!p.ok) { setLoadErr(p.error); return }
    if (j && !j.ok) { setLoadErr(j.error); return }
    if (j && !j.viewer?.canEdit) { setLoadErr('Это объявление изменить нельзя.'); return }
    if (j) fill(j.listing)
    cleanForm.current = ''
    setPost(p.post)
    setLoaded(true)
  }

  useEffect(() => { load() }, [])

  const recheck = async () => {
    if (checkingRef.current) return
    checkingRef.current = true
    setChecking(true)
    const r = await api.get('jobs', { view: 'post' })
    checkingRef.current = false
    setChecking(false)
    if (r.ok) {
      setPost(r.post)
      if (r.post?.allowed) haptic.ok()
    } else {
      toast(r.error, 'error')
    }
  }

  // Back from the browser after paying → check by itself.
  useEffect(() => {
    if (resumeTick === lastTick.current) return
    lastTick.current = resumeTick
    if (visible && post && !post.allowed) recheck()
  }, [resumeTick, visible])

  // «Закрыть приложение? Изменения не сохранятся» while the form is shown.
  const formOn = loaded && !!post?.allowed
  useEffect(() => {
    closingConfirm(formOn)
    return () => closingConfirm(false)
  }, [formOn])

  const username = post?.username || null
  const hiring = kind === 'hiring'
  const input = { kind, title, company, states, city, skills, pay, perDiem, duration, description, phone }
  const formNow = JSON.stringify({ ...input, kind: '' })
  if (loaded && !cleanForm.current) cleanForm.current = formNow
  const dirty = formOn && formNow !== cleanForm.current

  // «Назад» with a half-filled form → ask first.
  useEffect(() => {
    if (!dirty || !screenKey) return undefined
    registerBack(screenKey, () => {
      if (sendingRef.current || askingRef.current) return true
      askingRef.current = true
      confirmTg('Выйти без сохранения? Всё, что ты написал, пропадёт.').then((ok) => {
        askingRef.current = false
        if (ok) pop()
      })
      return true
    })
    return () => registerBack(screenKey, null)
  }, [dirty, screenKey])

  const use = post?.usage || null
  const atOpen = !!use && use.open >= L.MAX_OPEN
  const atDay = !!use && use.today >= L.MAX_PER_DAY
  const atLimit = !editing && !post?.moderator && (atOpen || atDay)
  const limitText = atOpen
    ? `У тебя уже ${L.MAX_OPEN} открытых объявления — закрой одно из них, чтобы разместить новое.`
    : `За сутки можно разместить не больше ${L.MAX_PER_DAY} объявлений — попробуй завтра.`
  const screenTitle = editing ? 'Изменить объявление' : 'Новое объявление'

  const change = (setter, field) => (e) => {
    setter(e.target.value)
    if (err?.field === field) setErr(null)
  }
  const fieldErr = (f) => (err?.field === f ? err.text : '')

  const toggleSkill = (code) => {
    haptic.select()
    const has = skills.includes(code)
    if (!has && skills.length >= L.MAX_SKILLS) {
      toast(`Можно выбрать до ${L.MAX_SKILLS} навыков.`)
      return
    }
    setSkills(has ? skills.filter((x) => x !== code) : [...skills, code])
    if (err?.field === 'skills') setErr(null)
  }
  const toggleState = (code) => {
    haptic.select()
    const has = states.includes(code)
    if (!has && states.length >= L.MAX_STATES) {
      toast(`Можно выбрать до ${L.MAX_STATES} штатов.`)
      return
    }
    setStates(has ? states.filter((x) => x !== code) : [...states, code])
    if (err?.field === 'states') setErr(null)
  }

  const showErr = (field, text) => {
    haptic.err()
    const f = SHOWN.includes(field) ? field : 'form'
    setErr({ field: f, text })
    setTimeout(() => {
      try {
        const el = document.getElementById(fid(f))
        if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } catch {}
    }, 60)
  }

  const submit = async () => {
    if (sendingRef.current || atLimit) return
    const val = validateListing(input, { username })
    if (!val.ok) {
      showErr(val.field, val.error)
      return
    }
    sendingRef.current = true
    setSending(true)
    let r
    if (editing) {
      r = await api.post('jobs', { action: 'update', id, ...val.value })
    } else {
      if (!clientId.current) clientId.current = newId()
      const sent = JSON.stringify(val.value)
      if (!firstSent.current) firstSent.current = sent
      r = await api.post('jobs', { action: 'create', clientId: clientId.current, ...val.value })
      // The server refused → nothing was created, the next try is the first one.
      if (!r.ok && r.code !== 'network' && r.code !== 'error') firstSent.current = ''
      // Already created by an earlier try whose answer got lost, and the form was
      // changed since → save the changes into that listing.
      if (r.ok && r.repeat && sent !== firstSent.current) {
        const u = await api.post('jobs', { action: 'update', id: r.id, ...val.value })
        if (!u.ok) r = u
      }
    }
    sendingRef.current = false
    setSending(false)
    if (r.ok) {
      haptic.ok()
      closingConfirm(false)
      if (editing) {
        toast('Сохранено ✅', 'ok')
        pop()
      } else {
        toast(r.groupPosted
          ? 'Опубликовано ✅ Вакансия ушла и в группу.'
          : r.groupPosted === false
            ? 'Опубликовано ✅ В группу отправить не получилось — нажми «Опубликовать в группе» на этой странице.'
            : 'Объявление опубликовано ✅', 'ok')
        replaceTop('job', { id: r.id })
      }
      return
    }
    if (r.code === 'gate' && r.post) {
      haptic.err()
      setPost(r.post)
      return
    }
    if (r.code === 'invalid') {
      showErr(r.field || 'form', r.error)
      return
    }
    showErr('form', r.error)
  }

  // ── Loading / gate ──
  if (!loaded) {
    return (
      <>
        <TopBar title={screenTitle} onBack={back} />
        <div className={s.pageNoBar}>
          {loadErr ? (
            <ErrorBox text={loadErr} onRetry={load} />
          ) : (
            <>
              <div className={s.skel} style={{ height: 52, marginBottom: 12 }} />
              <SkeletonList n={5} h={64} />
            </>
          )}
        </div>
      </>
    )
  }
  if (!post?.allowed) {
    return (
      <>
        <TopBar title={screenTitle} onBack={back} />
        <div className={s.pageNoBar}>
          <JobPostGate post={post} onRecheck={recheck} checking={checking} />
        </div>
      </>
    )
  }

  const preview = {
    id: 'preview',
    kind,
    title: cleanPlace(title) || 'Заголовок объявления',
    company: hiring ? cleanPlace(company) || null : null,
    states,
    city: cleanPlace(city) || null,
    skills,
    pay: cleanPlace(pay) || '—',
    perDiem: cleanPlace(perDiem) || null,
    boosted: editing ? !!orig?.boosted : hiring && !!post.groupPost,
    bumpedAt: new Date().toISOString(),
    author: {
      id: me?.id || 0,
      name: me?.name || 'Ты',
      avg: me?.rating?.avg ?? null,
      count: me?.rating?.count || 0,
    },
  }

  // ── The form ──
  return (
    <>
      <TopBar title={screenTitle} onBack={back} />
      <div className={s.pageScreen}>
        {editing ? (
          <div className={s.stepKicker}>{hiring ? 'Вакансия' : 'Ищу работу'}</div>
        ) : (
          <>
            <div className={s.label} style={{ marginTop: 6 }}>Что публикуешь</div>
            <Segmented
              options={KIND_OPTIONS}
              value={kind}
              onChange={(val) => { haptic.select(); setKind(val); setErr(null) }}
            />
          </>
        )}
        {atLimit && <div className={s.notice}>{limitText}</div>}
        <div className={s.notice}>
          <Globe size={16} />
          <span>
            Объявление будет видно и на открытом сайте «Вышки США»: заголовок, оплата, место, срок
            {username ? ' и твой Telegram' : ''}. Если у тебя есть подписка, рядом будет отметка «подписчик группы».
            Телефон и описание — только в приложении.
          </span>
        </div>

        <label className={s.label} htmlFor={fid('title')}>Заголовок</label>
        <input
          id={fid('title')}
          className={cx(s.input, fieldErr('title') && s.inputBad)}
          value={title}
          maxLength={L.TITLE_MAX}
          onChange={change(setTitle, 'title')}
          onKeyDown={blurOnEnter}
          placeholder={hiring ? 'Например: Climber на 5G, Даллас' : 'Например: Climber, 3 года опыта, своя машина'}
          autoComplete="off"
          enterKeyHint="next"
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('title')}</span>
          <span className={s.counter}>{cpLen(title)}/{L.TITLE_MAX}</span>
        </div>

        {hiring && (
          <>
            <label className={s.label} htmlFor={fid('company')}>Компания (необязательно)</label>
            <input
              id={fid('company')}
              className={cx(s.input, fieldErr('company') && s.inputBad)}
              value={company}
              maxLength={L.COMPANY_MAX}
              onChange={change(setCompany, 'company')}
              onKeyDown={blurOnEnter}
              placeholder="Например: ABC Towers LLC"
              autoComplete="off"
              enterKeyHint="next"
            />
            <div className={s.fieldFoot}>
              <span className={s.fieldErrInline}>{fieldErr('company')}</span>
              <span className={s.counter}>{cpLen(company)}/{L.COMPANY_MAX}</span>
            </div>
          </>
        )}

        <div className={s.labelRow} style={{ marginTop: 16 }}>
          <span className={s.label}>{hiring ? 'Где работа' : 'Где готов работать'}</span>
          <span className={s.counter}>{states.length}/{L.MAX_STATES}</span>
        </div>
        <button
          type="button"
          id={fid('states')}
          className={s.selectBtn}
          onClick={() => setSheet(true)}
          data-track="tower_job_states"
        >
          <MapPin size={18} className={s.mutedIcon} />
          <span className={s.selectText}>
            {states.length ? states.map((c) => `${stateName(c)} (${c})`).join(', ') : hiring ? 'Любой штат — или выбери, где именно' : 'Любой штат — или выбери, куда готов ехать'}
          </span>
          <ChevronDown size={18} className={s.mutedIcon} />
        </button>
        {fieldErr('states') && (
          <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('states')}</span></div>
        )}

        <label className={s.label} htmlFor={fid('city')}>Город (необязательно)</label>
        <input
          id={fid('city')}
          className={cx(s.input, fieldErr('city') && s.inputBad)}
          value={city}
          maxLength={L.CITY_MAX}
          onChange={change(setCity, 'city')}
          onKeyDown={blurOnEnter}
          placeholder="Например: Dallas"
          autoComplete="off"
          enterKeyHint="next"
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('city')}</span>
          <span className={s.counter}>{cpLen(city)}/{L.CITY_MAX}</span>
        </div>

        <div className={s.labelRow} id={fid('skills')} style={{ marginTop: 16 }}>
          <span className={s.label}>Навыки</span>
          <span className={s.counter}>{skills.length}/{L.MAX_SKILLS}</span>
        </div>
        <div className={s.chipWrap}>
          {SKILLS.map((k) => (
            <Chip key={k.code} active={skills.includes(k.code)} onClick={() => toggleSkill(k.code)}>{k.label}</Chip>
          ))}
        </div>
        {fieldErr('skills') && (
          <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('skills')}</span></div>
        )}

        <label className={s.label} htmlFor={fid('pay')}>{hiring ? 'Оплата' : 'Желаемая оплата'}</label>
        <input
          id={fid('pay')}
          className={cx(s.input, fieldErr('pay') && s.inputBad)}
          value={pay}
          maxLength={L.PAY_MAX}
          onChange={change(setPay, 'pay')}
          onKeyDown={blurOnEnter}
          placeholder={hiring ? 'Например: $30–35/час' : 'Например: от $28/час или договорная'}
          autoComplete="off"
          enterKeyHint="next"
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('pay')}</span>
          <span className={s.counter}>{cpLen(pay)}/{L.PAY_MAX}</span>
        </div>

        <label className={s.label} htmlFor={fid('perDiem')}>Суточные — per diem (необязательно)</label>
        <input
          id={fid('perDiem')}
          className={cx(s.input, fieldErr('perDiem') && s.inputBad)}
          value={perDiem}
          maxLength={L.PER_DIEM_MAX}
          onChange={change(setPerDiem, 'perDiem')}
          onKeyDown={blurOnEnter}
          placeholder="Например: $50/день"
          autoComplete="off"
          enterKeyHint="next"
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('perDiem')}</span>
          <span className={s.counter}>{cpLen(perDiem)}/{L.PER_DIEM_MAX}</span>
        </div>

        <label className={s.label} htmlFor={fid('duration')}>Срок (необязательно)</label>
        <input
          id={fid('duration')}
          className={cx(s.input, fieldErr('duration') && s.inputBad)}
          value={duration}
          maxLength={L.DURATION_MAX}
          onChange={change(setDuration, 'duration')}
          onKeyDown={blurOnEnter}
          placeholder={hiring ? 'Например: 2 месяца или постоянно' : 'Например: с января, на сезон'}
          autoComplete="off"
          enterKeyHint="next"
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('duration')}</span>
          <span className={s.counter}>{cpLen(duration)}/{L.DURATION_MAX}</span>
        </div>

        <label className={s.label} htmlFor={fid('description')}>Описание (необязательно)</label>
        <textarea
          id={fid('description')}
          className={cx(s.textarea, fieldErr('description') && s.inputBad)}
          rows={6}
          maxLength={L.DESC_MAX}
          value={description}
          onChange={change(setDescription, 'description')}
          placeholder={hiring
            ? 'Что за работа, требования, условия, когда старт'
            : 'Опыт, сертификаты, есть ли машина и инструмент, когда готов выйти'}
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('description')}</span>
          <span className={s.counter}>{cpLen(description)}/{L.DESC_MAX}</span>
        </div>

        <div className={s.label}>Контакты</div>
        {username ? (
          <div className={s.notice}>
            <Send size={16} className={s.goldIcon} />
            <span>Telegram: <b>@{username}</b> — сюда тебе напишут. Другой Telegram указать нельзя.</span>
          </div>
        ) : (
          <div className={s.notice}>
            <Send size={16} />
            <span>У тебя нет username в Telegram — напишут только по телефону. Завести: Настройки → Имя пользователя.</span>
          </div>
        )}
        <label className={s.label} htmlFor={fid('phone')}>{username ? 'Телефон (необязательно)' : 'Телефон'}</label>
        <input
          id={fid('phone')}
          type="tel"
          inputMode="tel"
          className={cx(s.input, fieldErr('phone') && s.inputBad)}
          value={phone}
          maxLength={L.PHONE_MAX}
          onChange={change(setPhone, 'phone')}
          onKeyDown={blurOnEnter}
          placeholder="Например: +1 (469) 555-0123"
          autoComplete="tel"
          enterKeyHint="done"
        />
        <div className={s.fieldFoot}>
          <span className={s.fieldErrInline}>{fieldErr('phone')}</span>
          <span className={s.counter}>{cpLen(phone)}/{L.PHONE_MAX}</span>
        </div>

        {hiring && !editing && (post.groupPost ? (
          <div className={s.banner}>
            <span>📢 Вакансия появится и в группе, а на доске будет наверху {L.BOOST_DAYS} дней.</span>
          </div>
        ) : (
          <div className={s.notice}>
            <Megaphone size={16} />
            <span>
              С тарифом Admin вакансия появится и в группе.{' '}
              <button type="button" className={s.inlineLink} onClick={() => openTg(post.manage)}>Сменить тариф</button>
            </span>
          </div>
        ))}
        {editing && orig?.inGroup && (
          <div className={s.notice}><Megaphone size={16} /><span>Пост бота в группе обновится вместе с объявлением.</span></div>
        )}

        <div className={s.label}>Так увидят на доске</div>
        <JobCard l={preview} preview />
        {!editing && (
          <div className={s.smallNote}>Объявление будет на доске {L.LIFETIME_DAYS} дней — потом его можно продлить.</div>
        )}

        {err?.field === 'form' && (
          <div className={s.fieldErr} id={fid('form')} role="alert">{err.text}</div>
        )}
      </div>

      <ActionBar>
        <Btn
          block
          loading={sending}
          disabled={atLimit}
          onClick={submit}
          icon={<Check size={18} />}
          track={editing ? 'tower_job_save' : 'tower_job_publish'}
        >
          {editing ? 'Сохранить' : 'Опубликовать'}
        </Btn>
      </ActionBar>

      <Sheet open={sheet} onClose={() => setSheet(false)} title={`Штаты — до ${L.MAX_STATES}`}>
        <StateMultiPicker value={states} onToggle={toggleState} />
        <Btn block onClick={() => setSheet(false)} style={{ marginTop: 12 }}>Готово</Btn>
      </Sheet>
    </>
  )
}
