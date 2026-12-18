// @ts-nocheck
'use client'

// «Работа»: the job board — «Ищут людей» (vacancies) / «Ищут работу». Search,
// US state, one skill. Admin vacancies (📢) sit on top for 7 days (the server
// orders). A card opens the listing (JobScreen) with the contacts.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, X, MapPin, ChevronDown, Plus, Briefcase, Hourglass } from 'lucide-react'
import { SKILLS, LISTING_KIND_LABELS } from '@/lib/tower-app-shared'
import { useApp } from './ctx'
import {
  Btn, Chip, Empty, ErrorBox, JobCard, Segmented, Sheet, SkeletonList, StatePicker, stateName,
} from './ui'
import s from './miniapp.module.css'

// The event banner disappears when the event day is over (lib/tower-event.ts closesAt; opensAt = EVENT_OPENS).
const EVENT_OPENS = Date.parse('2027-02-01T06:00:00Z')
const EVENT_ENDS = Date.parse('2027-05-06T05:00:00Z')

const PAGE = 30
const KINDS = [
  { value: 'hiring', label: LISTING_KIND_LABELS.hiring },
  { value: 'seeking', label: LISTING_KIND_LABELS.seeking },
]

export default function JobsTab({ visible, kind = 'hiring', onKind }) {
  const { api, push, haptic, toast } = useApp()
  const [q, setQ] = useState('')
  const [qd, setQd] = useState('')
  const [skill, setSkill] = useState('')
  const [st, setSt] = useState('')
  const [list, setList] = useState([])
  const [total, setTotal] = useState(null)
  const [more, setMore] = useState(false)
  const [ready, setReady] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState(false)
  const seq = useRef(0)
  const wasVisible = useRef(visible)
  const sizeRef = useRef(0)
  sizeRef.current = list.length

  useEffect(() => {
    const t = setTimeout(() => setQd(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  // offset 0 = a new list; silent = refresh without the skeleton.
  const load = useCallback(async (offset = 0, silent = false) => {
    const my = ++seq.current
    if (offset === 0 && !silent) {
      setLoading(true)
      setError('')
    }
    if (offset > 0) setLoadingMore(true)
    const r = await api.get('jobs', { kind, q: qd, skill, state: st, offset: offset || undefined })
    if (my !== seq.current) return
    setLoading(false)
    setLoadingMore(false)
    if (!r.ok) {
      if (offset === 0 && !silent) setError(r.error)
      else toast(r.error, 'error')
      return
    }
    setReady(r.ready !== false)
    const items = Array.isArray(r.listings) ? r.listings : []
    setList((prev) => {
      if (offset === 0) return items
      const seen = new Set(prev.map((x) => x.id))
      return prev.concat(items.filter((x) => !seen.has(x.id)))
    })
    setTotal(typeof r.total === 'number' ? r.total : null)
    setMore(!!r.more)
  }, [api, kind, qd, skill, st])

  useEffect(() => { load(0) }, [load])

  // Back on this tab (after posting / a listing) → quiet refresh, but only
  // while one page is shown (a longer list would lose its scroll place).
  useEffect(() => {
    if (visible && !wasVisible.current && sizeRef.current <= PAGE) load(0, true)
    wasVisible.current = visible
  }, [visible])

  const pickSkill = (code) => {
    haptic.select()
    setSkill((cur) => (cur === code ? '' : code))
  }
  const filtered = !!(qd || skill || st)
  const reset = () => {
    setQ('')
    setQd('')
    setSkill('')
    setSt('')
  }
  const post = () => {
    haptic.tap()
    push('jobForm', { kind })
  }
  const hiring = kind === 'hiring'

  return (
    <div className={s.page}>
      <div className={s.jobsHead}>
        <div className={s.tabTitle}>Работа</div>
        {ready && (
          <Btn size="sm" variant="outline" icon={<Plus size={16} />} onClick={post} track="tower_jobs_post_open">
            Разместить
          </Btn>
        )}
      </div>
      <div className={s.tabSub}>Вакансии и «ищу работу» — с контактами, пиши напрямую</div>
      {Date.now() < EVENT_ENDS && (
        <button type="button" className={s.banner} style={{ width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}
          onClick={() => { haptic.tap(); push('event') }} data-track="tower_event_banner">
          <span>🎉 <b>5 мая 2027</b> — Tower Technician Appreciation Day в Техасе. Бесплатно, {Date.now() < EVENT_OPENS ? 'запись с 1 февраля' : 'нужна регистрация'}.</span>
          <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{Date.now() < EVENT_OPENS ? 'Подробнее' : 'Записаться'} ›</span>
        </button>
      )}

      <Segmented options={KINDS} value={kind} onChange={(v) => { haptic.select(); onKind?.(v) }} />

      {ready && (
        <>
          <div className={s.searchBox}>
            <Search size={18} className={s.searchIcon} />
            <input
              className={s.searchInput}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              placeholder="Должность, компания, город"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              maxLength={64}
              aria-label="Поиск по объявлениям"
            />
            {q && (
              <button type="button" className={s.clearBtn} onClick={() => setQ('')} aria-label="Очистить">
                <X size={18} />
              </button>
            )}
          </div>

          <div className={s.chipRow}>
            <Chip
              active={!!st}
              icon={<MapPin size={15} />}
              onClick={() => { haptic.select(); setSheet(true) }}
              track="tower_jobs_state_filter"
            >
              {st ? `${st} · ${stateName(st)}` : 'Все штаты'}
              <ChevronDown size={14} className={s.chipChevron} />
            </Chip>
            <span className={s.chipSep} aria-hidden="true" />
            <Chip active={!skill} onClick={() => { haptic.select(); setSkill('') }}>Все</Chip>
            {SKILLS.map((k) => (
              <Chip key={k.code} active={skill === k.code} onClick={() => pickSkill(k.code)}>{k.label}</Chip>
            ))}
          </div>
        </>
      )}

      {loading ? (
        <SkeletonList n={5} h={128} />
      ) : error ? (
        <ErrorBox text={error} onRetry={() => load(0)} />
      ) : !ready ? (
        <Empty
          icon={<Hourglass size={30} />}
          title="Раздел скоро откроется"
          text="Доска объявлений почти готова — загляни чуть позже."
        />
      ) : list.length === 0 ? (
        <Empty
          icon={<Briefcase size={30} />}
          title={filtered ? 'Ничего не нашли' : hiring ? 'Вакансий пока нет' : 'Пока никто не ищет работу'}
          text={filtered
            ? 'Попробуй другой запрос или убери фильтры.'
            : hiring
              ? 'Ищешь людей на объект? Размести вакансию — её увидят все в группе.'
              : 'Ищешь работу? Размести объявление — работодатели напишут тебе сами.'}
          action={filtered
            ? <Btn variant="soft" size="md" onClick={reset}>Сбросить фильтры</Btn>
            : <Btn size="md" icon={<Plus size={16} />} onClick={post}>Разместить объявление</Btn>}
        />
      ) : (
        <>
          {filtered && total != null && <div className={s.listMeta}>Найдено: {total}</div>}
          <div className={s.list}>
            {list.map((l) => (
              <JobCard key={l.id} l={l} onClick={() => push('job', { id: l.id })} />
            ))}
          </div>
          {more && (
            <Btn variant="soft" block loading={loadingMore} onClick={() => load(list.length)} style={{ marginTop: 12 }}>
              Показать ещё
            </Btn>
          )}
        </>
      )}

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Штат">
        <StatePicker
          value={st}
          onPick={(code) => { haptic.select(); setSt(code); setSheet(false) }}
        />
      </Sheet>
    </div>
  )
}
