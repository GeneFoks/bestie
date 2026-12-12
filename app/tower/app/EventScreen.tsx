// @ts-nocheck
'use client'

// «Ивент» (start param `event`): free registration for the Tower USA event.
// Name, how many people, state and phone (both optional). The server
// (lib/tower-event.ts) checks everything again; phones are seen only by admins.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, MapPin, Ticket, Users, Minus, Plus, CheckCircle2, ChevronDown } from 'lucide-react'
import { useApp } from './ctx'
import { confirmTg } from './tg'
import {
  ActionBar, Btn, Card, ErrorBox, Section, Sheet, SkeletonList, StatePicker, TopBar, cx, fmtDate, plural, stateName,
} from './ui'
import s from './miniapp.module.css'

const GUESTS_MAX = 10
const peopleText = (n) => `${n} ${plural(n, ['человек', 'человека', 'человек'])}`

export default function EventScreen({ visible = true }) {
  const { api, back, toast, haptic } = useApp()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [guests, setGuests] = useState(1)
  const [st, setSt] = useState('')
  const [phone, setPhone] = useState('')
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

  const ev = data?.event
  const registered = data?.mine?.status === 'registered'
  const showForm = !!ev && !ev.closed && (!registered || editing)

  const save = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy('save')
    setErr(null)
    const r = await api.post('event', { action: 'save', name, guests, state: st, phone })
    busyRef.current = false
    setBusy('')
    if (r.ok) {
      haptic.ok?.()
      setData(r)
      fill(r)
      setEditing(false)
      toast(registered ? 'Сохранено' : 'Вы записаны 🎉', 'ok')
    } else if (r.code === 'invalid') {
      setErr({ field: r.field, error: r.error })
      haptic.err?.()
    } else toast(r.error, 'error')
  }

  const cancel = async () => {
    if (busyRef.current) return
    if (!(await confirmTg('Отменить запись на ивент?'))) return
    busyRef.current = true
    setBusy('cancel')
    const r = await api.post('event', { action: 'cancel' })
    busyRef.current = false
    setBusy('')
    if (r.ok) {
      setData(r)
      fill(r)
      setEditing(false)
      toast('Запись отменена', 'ok')
    } else toast(r.error, 'error')
  }

  const fieldErr = (f) => (err && err.field === f ? err.error : '')

  return (
    <div className={s.page}>
      <TopBar title="Ивент" onBack={back} />
      {error ? <ErrorBox text={error} onRetry={load} /> : !data ? <SkeletonList n={3} h={90} /> : (
        <>
          <Card>
            <div className={s.tabTitle} style={{ fontSize: 22, lineHeight: 1.25 }}>🎉 {ev.title}</div>
            <div className={s.tabSub} style={{ marginTop: 6 }}>{ev.about}</div>
            <div className={s.notice} style={{ margin: '12px 0 6px' }}><CalendarDays size={16} /><span>{ev.dateText}</span></div>
            <div className={s.notice} style={{ margin: '6px 0' }}><MapPin size={16} /><span>{ev.place}</span></div>
            <div className={s.notice} style={{ margin: '6px 0' }}><Ticket size={16} /><span>{ev.priceText}. Нужна только регистрация.</span></div>
            {ev.going > 0 && (
              <div className={s.notice} style={{ margin: '6px 0 0' }}><Users size={16} /><span>Уже записались: {peopleText(ev.going)}</span></div>
            )}
          </Card>

          {ev.closed && !registered && <div className={s.notice}>Запись на этот ивент закрыта.</div>}

          {registered && !editing && (
            <Section title="Ваша запись">
              <div className={s.banner}>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <CheckCircle2 size={18} />
                  <span>
                    Вы записаны: {data.mine.name}, {peopleText(data.mine.guests)}
                    {data.mine.state ? `, ${stateName(data.mine.state)}` : ''}.
                  </span>
                </span>
              </div>
              <div className={s.smallNote} style={{ marginBottom: 12 }}>
                Точный адрес и программу пришлём ближе к дате. Записались {fmtDate(data.mine.at)}.
              </div>
              {!ev.closed && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <Btn variant="outline" size="md" onClick={() => { setErr(null); setEditing(true) }}>Изменить</Btn>
                  <Btn variant="ghost" size="md" loading={busy === 'cancel'} onClick={cancel}>Отменить запись</Btn>
                </div>
              )}
            </Section>
          )}

          {showForm && (
            <Section title={registered ? 'Изменить запись' : 'Регистрация'}>
              <label className={s.label} htmlFor="ev-name">Имя</label>
              <input
                id="ev-name"
                className={cx(s.input, fieldErr('name') && s.inputBad)}
                value={name}
                maxLength={60}
                onChange={(e) => { setName(e.target.value); setErr(null) }}
                placeholder="Как вас записать"
                autoComplete="name"
                enterKeyHint="next"
              />
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('name')}</span></div>

              <label className={s.label}>Сколько человек, вместе с вами</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '6px 0' }}>
                <Btn variant="outline" size="md" icon={<Minus size={18} />} disabled={guests <= 1}
                  onClick={() => { haptic.select(); setGuests((g) => Math.max(1, g - 1)) }} />
                <span style={{ fontSize: 20, fontWeight: 700, minWidth: 28, textAlign: 'center' }} aria-live="polite">{guests}</span>
                <Btn variant="outline" size="md" icon={<Plus size={18} />} disabled={guests >= GUESTS_MAX}
                  onClick={() => { haptic.select(); setGuests((g) => Math.min(GUESTS_MAX, g + 1)) }} />
              </div>
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('guests')}</span></div>

              <label className={s.label}>Штат, откуда едете (необязательно)</label>
              <button type="button" className={cx(s.input, fieldErr('state') && s.inputBad)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', textAlign: 'left' }}
                onClick={() => setPick(true)}>
                <span>{st ? stateName(st) : 'Выбрать штат'}</span>
                <ChevronDown size={18} />
              </button>
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('state')}</span></div>

              <label className={s.label} htmlFor="ev-phone">Телефон (необязательно)</label>
              <input
                id="ev-phone"
                className={cx(s.input, fieldErr('phone') && s.inputBad)}
                value={phone}
                maxLength={30}
                inputMode="tel"
                onChange={(e) => { setPhone(e.target.value); setErr(null) }}
                placeholder="+1 512 555 0100"
                autoComplete="tel"
                enterKeyHint="done"
              />
              <div className={s.fieldFoot}><span className={s.fieldErrInline}>{fieldErr('phone')}</span></div>
              <div className={s.smallNote}>Телефон увидят только организаторы — чтобы связаться перед ивентом.</div>
              <div style={{ height: 90 }} />
            </Section>
          )}

          {showForm && (
            <ActionBar>
              {editing && <Btn variant="ghost" onClick={() => { setEditing(false); fill(data); setErr(null) }}>Отмена</Btn>}
              <Btn block loading={busy === 'save'} onClick={save}>{registered ? 'Сохранить' : 'Зарегистрироваться'}</Btn>
            </ActionBar>
          )}

          <Sheet open={pick} onClose={() => setPick(false)} title="Штат">
            <StatePicker value={st} allLabel="Не указывать" onPick={(c) => { setSt(c); setPick(false); setErr(null) }} />
          </Sheet>
        </>
      )}
    </div>
  )
}
