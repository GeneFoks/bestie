// @ts-nocheck
'use client'

// «Ивент» (start params `event`, `event_en`): free registration for the Tower
// USA event, in Russian or English.
// Name, how many people, a phone or an e-mail (one is required), state
// (optional). The server (lib/tower-event.ts) checks everything again;
// contacts are seen only by admins.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, MapPin, Ticket, Users, Minus, Plus, CheckCircle2, ChevronDown } from 'lucide-react'
import { useApp } from './ctx'
import { askWriteAccess, confirmTg } from './tg'
import {
  ActionBar, Btn, Card, ErrorBox, Section, Segmented, Sheet, SkeletonList, StatePicker, TopBar, cx, fmtDate, plural, stateName,
} from './ui'
import s from './miniapp.module.css'

const GUESTS_MAX = 10
const LANG_KEY = 'tower_event_lang'
const LANGS = [{ value: 'ru', label: 'Русский' }, { value: 'en', label: 'English' }]

const T = {
  ru: {
    top: 'Ивент',
    people: (n) => `${n} ${plural(n, ['человек', 'человека', 'человек'])}`,
    free: 'Бесплатно. Нужна только регистрация.',
    going: 'Уже записались',
    closed: 'Запись на этот ивент закрыта.',
    early: (d) => `Запись откроется ${d}. Напишем об этом в группе.`,
    mine: 'Ваша запись',
    youAre: 'Вы записаны',
    later: 'Точный адрес и программу пришлём ближе к дате.',
    since: (iso) => `Записались ${fmtDate(iso)}.`,
    addContact: 'Нажмите «Изменить» и добавьте телефон или e-mail, чтобы мы могли связаться с вами.',
    edit: 'Изменить', cancel: 'Отменить запись', cancelAsk: 'Отменить запись на ивент?', cancelled: 'Запись отменена',
    saved: 'Сохранено', done: 'Вы записаны 🎉',
    form: 'Регистрация', formEdit: 'Изменить запись',
    name: 'Имя', namePh: 'Как вас записать',
    guests: 'Сколько человек, вместе с вами',
    phone: 'Телефон', email: 'Или e-mail',
    contactNote: 'Нужно что-то одно: телефон или e-mail. Их увидят только организаторы, чтобы связаться перед ивентом.',
    state: 'Штат, откуда едете (необязательно)', pick: 'Выбрать штат', stateTitle: 'Штат', noState: 'Не указывать',
    back: 'Отмена', save: 'Сохранить', go: 'Зарегистрироваться',
  },
  en: {
    top: 'Event',
    people: (n) => `${n} ${n === 1 ? 'person' : 'people'}`,
    free: 'Free. You only need to register.',
    going: 'Already registered',
    closed: 'Registration for this event is closed.',
    early: (d) => `Registration opens ${d}. We will post about it in the group.`,
    mine: 'Your registration',
    youAre: 'You are registered',
    later: 'We will send the exact address and program closer to the date.',
    since: (iso) => `Registered ${new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`,
    addContact: 'Tap “Edit” and add a phone or an email so we can reach you.',
    edit: 'Edit', cancel: 'Cancel registration', cancelAsk: 'Cancel your registration?', cancelled: 'Registration canceled',
    saved: 'Saved', done: 'You are registered 🎉',
    form: 'Registration', formEdit: 'Edit registration',
    name: 'Name', namePh: 'Your name',
    guests: 'How many people, including you',
    phone: 'Phone', email: 'Or email',
    contactNote: 'We need one of the two: a phone or an email. Only the organizers will see it, to reach you before the event.',
    state: 'State you are coming from (optional)', pick: 'Pick a state', stateTitle: 'State', noState: 'Skip',
    back: 'Cancel', save: 'Save', go: 'Register',
  },
}

function savedLang() {
  try { return window.localStorage.getItem(LANG_KEY) } catch { return null }
}

export default function EventScreen({ visible = true, lang: startLang = null }) {
  const { api, back, toast, haptic } = useApp()
  const [lang, setLang] = useState(() => startLang || (savedLang() === 'en' ? 'en' : 'ru'))
  const t = T[lang]
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [guests, setGuests] = useState(1)
  const [st, setSt] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [pick, setPick] = useState(false)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState(null) // { field, error }
  const busyRef = useRef(false)

  const fill = (r) => {
    const m = r.mine && r.mine.status === 'registered' ? r.mine : null
    setName(m?.name || r.mine?.name || r.suggestName || '')
    setGuests(m?.guests || r.mine?.guests || 1)
    setSt(m?.state || r.mine?.state || '')
    setPhone(m?.phone || r.mine?.phone || '')
    setEmail(m?.email || r.mine?.email || '')
  }

  const load = useCallback(async () => {
    setError('')
    const r = await api.get('event')
    if (r.ok) {
      setData(r)
      fill(r)
    } else setError(r.error)
  }, [api])

  useEffect(() => { load() }, [load])

  const changeLang = (v) => {
    haptic.select()
    setLang(v)
    setErr(null)
    try { window.localStorage.setItem(LANG_KEY, v) } catch {}
  }

  const ev = data?.event
  const evText = ev && (lang === 'en' ? { ...ev, ...ev.en } : ev)
  const registered = data?.mine?.status === 'registered'
  const showForm = !!ev && !ev.closed && (registered ? editing : ev.opened)

  const save = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy('save')
    setErr(null)
    const r = await api.post('event', { action: 'save', lang, name, guests, state: st, phone, email })
    busyRef.current = false
    setBusy('')
    if (r.ok) {
      haptic.ok?.()
      setData(r)
      fill(r)
      setEditing(false)
      toast(registered ? t.saved : t.done, 'ok')
      // Without this permission the bot cannot send the reminders.
      askWriteAccess()
    } else if (r.code === 'invalid') {
      setErr({ field: r.field, error: r.error })
      haptic.err?.()
    } else toast(r.error, 'error')
  }

  const cancel = async () => {
    if (busyRef.current) return
    if (!(await confirmTg(t.cancelAsk))) return
    busyRef.current = true
    setBusy('cancel')
    const r = await api.post('event', { action: 'cancel', lang })
    busyRef.current = false
    setBusy('')
    if (r.ok) {
      setData(r)
      fill(r)
      setEditing(false)
      toast(t.cancelled, 'ok')
    } else toast(r.error, 'error')
  }

  const fieldErr = (f) => (err && err.field === f ? err.error : '')

  return (
    <div className={s.page} lang={lang}>
      <TopBar title={t.top} onBack={back} />
      <Segmented options={LANGS} value={lang} onChange={changeLang} />
      {error ? <ErrorBox text={error} onRetry={load} /> : !data ? <SkeletonList n={3} h={90} /> : (
        <>
          <Card>
            <div className={s.tabTitle} style={{ fontSize: 22, lineHeight: 1.25 }}>🎉 {ev.title}</div>
            <div className={s.tabSub} style={{ marginTop: 6 }}>{evText.about}</div>
            <div className={s.notice} style={{ margin: '12px 0 6px' }}><CalendarDays size={16} /><span>{evText.dateText}</span></div>
            <div className={s.notice} style={{ margin: '6px 0' }}><MapPin size={16} /><span>{evText.place}</span></div>
            <div className={s.notice} style={{ margin: '6px 0' }}><Ticket size={16} /><span>{t.free}</span></div>
            {ev.going > 0 && (
              <div className={s.notice} style={{ margin: '6px 0 0' }}><Users size={16} /><span>{t.going}: {t.people(ev.going)}</span></div>
            )}
          </Card>

          {ev.closed && !registered && <div className={s.notice}>{t.closed}</div>}
          {!ev.closed && !ev.opened && !registered && <div className={s.banner} style={{ marginTop: 12 }}><b>{t.early(evText.opensText)}</b></div>}

          {registered && !editing && (
            <Section title={t.mine}>
              <div className={s.banner}>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <CheckCircle2 size={18} />
                  <span>
                    {t.youAre}: {data.mine.name}, {t.people(data.mine.guests)}
                    {data.mine.state ? `, ${stateName(data.mine.state)}` : ''}.
                  </span>
                </span>
              </div>
              <div className={s.smallNote} style={{ marginBottom: 12 }}>
                {t.later} {t.since(data.mine.at)}
              </div>
              {!ev.closed && !data.mine.phone && !data.mine.email && (
                <div className={s.notice}>{t.addContact}</div>
              )}
              {!ev.closed && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <Btn variant="outline" size="md" onClick={() => { setErr(null); setEditing(true) }}>{t.edit}</Btn>
                  <Btn variant="ghost" size="md" loading={busy === 'cancel'} onClick={cancel}>{t.cancel}</Btn>
                </div>
              )}
            </Section>
          )}

          {showForm && (
            <Section title={registered ? t.formEdit : t.form}>
              <label className={s.label} htmlFor="ev-name">{t.name}</label>
              <input
                id="ev-name"
                className={cx(s.input, fieldErr('name') && s.inputBad)}
                value={name}
                maxLength={60}
                onChange={(e) => { setName(e.target.value); setErr(null) }}
                placeholder={t.namePh}
                autoComplete="name"
                enterKeyHint="next"
              />
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('name')}</span></div>

              <label className={s.label}>{t.guests}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '6px 0' }}>
                <Btn variant="outline" size="md" icon={<Minus size={18} />} disabled={guests <= 1}
                  onClick={() => { haptic.select(); setGuests((g) => Math.max(1, g - 1)) }} />
                <span style={{ fontSize: 20, fontWeight: 700, minWidth: 28, textAlign: 'center' }} aria-live="polite">{guests}</span>
                <Btn variant="outline" size="md" icon={<Plus size={18} />} disabled={guests >= GUESTS_MAX}
                  onClick={() => { haptic.select(); setGuests((g) => Math.min(GUESTS_MAX, g + 1)) }} />
              </div>
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('guests')}</span></div>

              <label className={s.label} htmlFor="ev-phone">{t.phone}</label>
              <input
                id="ev-phone"
                className={cx(s.input, fieldErr('phone') && s.inputBad)}
                value={phone}
                maxLength={30}
                inputMode="tel"
                onChange={(e) => { setPhone(e.target.value); setErr(null) }}
                placeholder="+1 512 555 0100"
                autoComplete="tel"
                enterKeyHint="next"
              />
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('phone')}</span></div>

              <label className={s.label} htmlFor="ev-email">{t.email}</label>
              <input
                id="ev-email"
                className={cx(s.input, fieldErr('email') && s.inputBad)}
                value={email}
                maxLength={120}
                inputMode="email"
                onChange={(e) => { setEmail(e.target.value); setErr(null) }}
                placeholder="name@gmail.com"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
              />
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('email')}</span></div>
              <div className={s.smallNote}>{t.contactNote}</div>

              <label className={s.label} style={{ marginTop: 14 }}>{t.state}</label>
              <button type="button" className={cx(s.input, fieldErr('state') && s.inputBad)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', textAlign: 'left' }}
                onClick={() => setPick(true)}>
                <span>{st ? stateName(st) : t.pick}</span>
                <ChevronDown size={18} />
              </button>
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('state')}</span></div>
              <div style={{ height: 90 }} />
            </Section>
          )}

          {showForm && (
            <ActionBar>
              {editing && <Btn variant="ghost" onClick={() => { setEditing(false); fill(data); setErr(null) }}>{t.back}</Btn>}
              <Btn block loading={busy === 'save'} onClick={save}>{registered ? t.save : t.go}</Btn>
            </ActionBar>
          )}

          <Sheet open={pick} onClose={() => setPick(false)} title={t.stateTitle}>
            <StatePicker value={st} allLabel={t.noState} findLabel={lang === 'en' ? 'Find a state' : undefined}
              noneLabel={lang === 'en' ? 'No such state' : undefined} onPick={(c) => { setSt(c); setPick(false); setErr(null) }} />
          </Sheet>
        </>
      )}
    </div>
  )
}
