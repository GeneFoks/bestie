// @ts-nocheck
// ============================================================================
// «Вышки в США» — shared rules for the Mini App, the bot and the server.
//
// CLIENT-SAFE: pure JS, no secrets, imports nothing. The only tower lib file a
// 'use client' component may import (lib/tower*.ts are server-only).
//
// The review wizard is checked with validateWizard() twice: in the Mini App
// (to enable «Далее») and on the server (lib/tower-teams.ts storeWizardReview),
// so the two never disagree. Job board listings: validateListing() — the form
// (app/tower/app/JobFormScreen.tsx) and the server (lib/tower-jobs.ts).
// ============================================================================

// ── Skills (Mini App «Я», filter chips in «Рейтинг») ────────────────────────
export const SKILLS = [
  { code: 'climbing', label: 'Climbing' },
  { code: 'rf', label: 'RF / Антенны' },
  { code: 'rigging', label: 'Rigging' },
  { code: 'fiber', label: 'Fiber' },
  { code: 'electrical', label: 'Электрика' },
  { code: 'rescue', label: 'Rescue' },
  { code: 'foreman', label: 'Foreman' },
  { code: 'safety', label: 'Инспекция / Safety' },
  { code: 'cdl', label: 'Водитель CDL' },
  { code: 'linesweep', label: 'Line Sweep / PIM' },
]
export const SKILL_CODES = SKILLS.map((s) => s.code)
export const MAX_SKILLS = 10

// ── US states (+ DC), alphabetical by name ──────────────────────────────────
export const US_STATES = [
  { code: 'AL', name: 'Alabama' },
  { code: 'AK', name: 'Alaska' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'CA', name: 'California' },
  { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'DE', name: 'Delaware' },
  { code: 'DC', name: 'District of Columbia' },
  { code: 'FL', name: 'Florida' },
  { code: 'GA', name: 'Georgia' },
  { code: 'HI', name: 'Hawaii' },
  { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' },
  { code: 'IN', name: 'Indiana' },
  { code: 'IA', name: 'Iowa' },
  { code: 'KS', name: 'Kansas' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'ME', name: 'Maine' },
  { code: 'MD', name: 'Maryland' },
  { code: 'MA', name: 'Massachusetts' },
  { code: 'MI', name: 'Michigan' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'MO', name: 'Missouri' },
  { code: 'MT', name: 'Montana' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'NV', name: 'Nevada' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'NJ', name: 'New Jersey' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'NY', name: 'New York' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'OR', name: 'Oregon' },
  { code: 'PA', name: 'Pennsylvania' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'TX', name: 'Texas' },
  { code: 'UT', name: 'Utah' },
  { code: 'VT', name: 'Vermont' },
  { code: 'VA', name: 'Virginia' },
  { code: 'WA', name: 'Washington' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'WY', name: 'Wyoming' },
]
export const STATE_CODES = US_STATES.map((s) => s.code)

// ── Review wizard ───────────────────────────────────────────────────────────
// Wizard order = this order (steps 2–6).
export const CRITERIA = [
  { key: 'safety', title: 'Безопасность', hint: 'Страховка всегда, проверяет снаряжение, готов помочь при спасении' },
  { key: 'quality', title: 'Качество работы', hint: 'Аккуратный монтаж, переделывать за ним не приходится' },
  { key: 'pace', title: 'Темп и сроки', hint: 'Держит темп, не срывает сроки' },
  { key: 'docs', title: 'Документы и фотоотчёт', hint: 'Closeout, фото и отчёты — вовремя и без напоминаний' },
  { key: 'team', title: 'Работа в команде', hint: 'Легко договориться, на него можно положиться' },
]
export const CRITERIA_KEYS = CRITERIA.map((c) => c.key)
export const SCORE_WORDS = ['', 'Плохо', 'Слабо', 'Нормально', 'Хорошо', 'Отлично']
export const MONTHS_RU = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
]
export const WORK_PLACE_MIN = 2
export const WORK_PLACE_MAX = 80
export const REVIEW_TEXT_MAX = 500
export const WORK_YEARS_BACK = 10
export const GATE_FIELD_LABELS = { full_name: 'имя', avatar_url: 'фото', city: 'город' }

// validateWizard() error texts. field ∈ targetId | workPlace | workDate |
// scores | wouldWorkAgain | text (the Mini App jumps to that step).
export const WIZARD_ERRORS = {
  targetId: 'Не выбран человек.',
  workPlace: 'Напиши объект или компанию (от 2 до 80 символов).',
  workDateMissing: 'Выбери месяц и год.',
  workDateFuture: 'Дата не может быть в будущем.',
  workDateOld: 'Можно указать работу не старше 10 лет.',
  scoresNone: 'Оцени хотя бы один пункт.',
  scoresKey: 'Неизвестный пункт оценки.',
  scoresValue: 'Оценка — от 1 до 5 звёзд.',
  wouldWorkAgain: 'Ответь: работал(а) бы с ним снова?',
  text: 'Комментарий — до 500 символов.',
}

// ── Start params (startapp=… / ?go=…) ───────────────────────────────────────
// Telegram allows only [A-Za-z0-9_-], ≤ 64 characters. job_<uuid> = 40.
export const START_PARAM_RE =
  /^(home|teams|me|jobs|jobs_seek|event|event_en|person_\d{1,15}|review_\d{1,15}|team_[0-9a-f-]{36}|job_[0-9a-f-]{36})$/

// → { screen: 'home'|'teams'|'me'|'jobs'|'person'|'review'|'team'|'job', id, kind? };
// invalid → home. jobs / jobs_seek → { screen:'jobs', kind:'hiring'|'seeking' }.
export function parseStartParam(s) {
  const p = String(s || '')
  if (!START_PARAM_RE.test(p)) return { screen: 'home', id: null }
  if (p === 'home' || p === 'teams' || p === 'me' || p === 'event') return { screen: p, id: null }
  if (p === 'event_en') return { screen: 'event', id: null, lang: 'en' }
  if (p === 'jobs' || p === 'jobs_seek') return { screen: 'jobs', id: null, kind: p === 'jobs_seek' ? 'seeking' : 'hiring' }
  const i = p.indexOf('_')
  const kind = p.slice(0, i)
  const rest = p.slice(i + 1)
  if (kind === 'team' || kind === 'job') return { screen: kind, id: rest }
  return { screen: kind, id: Number(rest) }
}

// ── Small helpers ───────────────────────────────────────────────────────────
const cpLen = (s) => Array.from(String(s || '')).length
// Zero-width / bidi / control characters (built at runtime: no regex flag
// support needed from the compiler target).
const INVISIBLE_RE = new RegExp('[\\p{Cf}\\p{Cc}]', 'gu')

// Same steps (and order) as cleanName in lib/tower-teams.ts.
export function cleanPlace(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .replace(INVISIBLE_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Month window for «когда работали вместе»: not in the future, not older than
// 10 years. ym = year * 12 + (month - 1). Uses LOCAL time getters.
export function wizardDateBounds(nowMs = Date.now()) {
  const d = new Date(nowMs)
  const y = d.getFullYear()
  const m = d.getMonth()
  return {
    minYear: y - WORK_YEARS_BACK,
    maxYear: y,
    minYm: y * 12 + m - WORK_YEARS_BACK * 12,
    maxYm: y * 12 + m,
  }
}

// Mean of the rated criteria, rounded, 1..5. Nothing rated → null.
export function ratingFromScores(scores) {
  if (!scores || typeof scores !== 'object') return null
  const vals = CRITERIA_KEYS
    .map((k) => scores[k])
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
  if (!vals.length) return null
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length
  return Math.max(1, Math.min(5, Math.round(avg)))
}

// 'март 2025' | ''
export function fmtWorkDate(month, year) {
  const m = Number(month)
  const y = Number(year)
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(y) || y <= 0) return ''
  return `${MONTHS_RU[m - 1]} ${y}`
}

function toInt(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : NaN
  if (typeof v === 'string' && /^\d{1,4}$/.test(v.trim())) return Number(v.trim())
  return NaN
}

// → { ok:true, value:{ targetId, workPlace, workMonth, workYear, scores, wouldWorkAgain, text, rating } }
//   | { ok:false, field, error }
// scores in value: all 5 keys, null = «Не применимо».
export function validateWizard(input, { nowMs = Date.now(), slackMonths = 0 } = {}) {
  const x = input && typeof input === 'object' ? input : {}
  const fail = (field, error) => ({ ok: false, field, error })

  const targetId = typeof x.targetId === 'string' && /^\d{1,15}$/.test(x.targetId) ? Number(x.targetId) : x.targetId
  if (!Number.isSafeInteger(targetId) || targetId <= 0) return fail('targetId', WIZARD_ERRORS.targetId)

  const workPlace = cleanPlace(x.workPlace)
  const placeLen = cpLen(workPlace)
  if (placeLen < WORK_PLACE_MIN || placeLen > WORK_PLACE_MAX) return fail('workPlace', WIZARD_ERRORS.workPlace)

  const workMonth = toInt(x.workMonth)
  const workYear = toInt(x.workYear)
  if (!Number.isInteger(workMonth) || workMonth < 1 || workMonth > 12 || !Number.isInteger(workYear) || workYear < 1) {
    return fail('workDate', WIZARD_ERRORS.workDateMissing)
  }
  const b = wizardDateBounds(nowMs)
  const ym = workYear * 12 + workMonth - 1
  if (ym > b.maxYm) return fail('workDate', WIZARD_ERRORS.workDateFuture)
  if (ym < b.minYm - (Number(slackMonths) || 0)) return fail('workDate', WIZARD_ERRORS.workDateOld)

  const rawScores = x.scores && typeof x.scores === 'object' && !Array.isArray(x.scores) ? x.scores : {}
  for (const k of Object.keys(rawScores)) {
    if (!CRITERIA_KEYS.includes(k)) return fail('scores', WIZARD_ERRORS.scoresKey)
  }
  const scores = {}
  for (const k of CRITERIA_KEYS) {
    const v = rawScores[k]
    if (v === null || v === undefined || v === '') {
      scores[k] = null
      continue
    }
    const n = typeof v === 'string' && /^[1-5]$/.test(v) ? Number(v) : v
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 5) return fail('scores', WIZARD_ERRORS.scoresValue)
    scores[k] = n
  }
  const rating = ratingFromScores(scores)
  if (rating == null) return fail('scores', WIZARD_ERRORS.scoresNone)

  if (typeof x.wouldWorkAgain !== 'boolean') return fail('wouldWorkAgain', WIZARD_ERRORS.wouldWorkAgain)

  const text = x.text == null ? '' : String(x.text).trim()
  if (cpLen(text) > REVIEW_TEXT_MAX) return fail('text', WIZARD_ERRORS.text)

  return {
    ok: true,
    value: {
      targetId,
      workPlace,
      workMonth,
      workYear,
      scores,
      wouldWorkAgain: x.wouldWorkAgain,
      text: text || null,
      rating,
    },
  }
}

// ── Job board «Работа» ──────────────────────────────────────────────────────
// Listings: vacancies (hiring) and «ищу работу» (seeking). Same limits as the
// CHECKs in lib/migration_tower_jobs.sql.
export const LISTING_KINDS = ['hiring', 'seeking']
export const LISTING_KIND_LABELS = { hiring: 'Ищут людей', seeking: 'Ищут работу' }
// status as the server reports it ('expired' = open but past expires_at).
export const LISTING_STATUS_LABELS = { open: 'открыто', expired: 'истекло', closed: 'закрыто', hidden: 'скрыто' }
export const LISTING_LIMITS = {
  TITLE_MIN: 3,
  TITLE_MAX: 80,
  COMPANY_MAX: 80,
  CITY_MAX: 60,
  PAY_MAX: 60,
  PER_DIEM_MAX: 40,
  DURATION_MAX: 60,
  DESC_MAX: 1500,
  PHONE_MAX: 30,
  PHONE_DIGITS_MIN: 7,
  PHONE_DIGITS_MAX: 15,
  MAX_STATES: 5,
  MAX_SKILLS: 6,
  MAX_OPEN: 3,        // open (not expired) listings per author
  MAX_PER_DAY: 5,     // created per 24 h per author
  RENEW_DAYS: 3,      // «Продлить» at most once per 3 days
  LIFETIME_DAYS: 30,  // expires_at = created / renewed + 30 days
  BOOST_DAYS: 7,      // Admin vacancies: 📢 on top of the board for 7 days
}

// validateListing() error texts. field ∈ kind | title | company | states | city |
// skills | pay | perDiem | duration | description | phone.
export const JOB_ERRORS = {
  kind: 'Выбери, что публикуешь: вакансию или «ищу работу».',
  title: `Заголовок — от ${LISTING_LIMITS.TITLE_MIN} до ${LISTING_LIMITS.TITLE_MAX} символов.`,
  company: `Компания — до ${LISTING_LIMITS.COMPANY_MAX} символов.`,
  states: `Можно выбрать до ${LISTING_LIMITS.MAX_STATES} штатов.`,
  stateUnknown: 'Неизвестный штат.',
  cityState: 'Выбери штат, в котором этот город.',
  city: `Город — до ${LISTING_LIMITS.CITY_MAX} символов.`,
  skills: `Можно выбрать до ${LISTING_LIMITS.MAX_SKILLS} навыков.`,
  skillUnknown: 'Неизвестный навык.',
  pay: `Укажи оплату — до ${LISTING_LIMITS.PAY_MAX} символов (например, «$30–35/час»).`,
  perDiem: `Суточные — до ${LISTING_LIMITS.PER_DIEM_MAX} символов.`,
  duration: `Срок — до ${LISTING_LIMITS.DURATION_MAX} символов.`,
  description: `Описание — до ${LISTING_LIMITS.DESC_MAX} символов.`,
  phone: `Телефон — только цифры, +, скобки, дефис и пробелы (до ${LISTING_LIMITS.PHONE_MAX} символов).`,
  contact: 'Укажи телефон или заведи username в Telegram (Настройки → Имя пользователя)',
}

// Zero-width / bidi / control characters except \t and \n.
const INVISIBLE_ML_RE = new RegExp('[\\p{Cf}\\u0000-\\u0008\\u000B-\\u001F\\u007F-\\u009F]', 'gu')

// Multi-line text (descriptions): NFKC, \r\n → \n, tabs → spaces, invisible
// characters out (line breaks stay), at most one empty line in a row.
export function cleanMultiline(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(INVISIBLE_ML_RE, '')
    .replace(/[  ]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// A phone as typed, tidied: NFKC (full-width digits → ASCII), no invisible
// characters, single spaces, dots and long dashes → «-» (469.555.0123).
export function cleanPhone(s) {
  return String(s ?? '').normalize('NFKC').replace(INVISIBLE_RE, '').replace(/[.\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim()
}

// 'tel:' link for a stored phone ('+1 (469) 555-0123' → 'tel:+14695550123'); '' when none.
export function telHref(phone) {
  const p = String(phone || '').replace(/[^\d+]/g, '')
  return p ? 'tel:' + p : ''
}

// → { ok:true, value:{ kind, title, company, states, city, skills, pay, perDiem,
//                      duration, description, phone } }
//   | { ok:false, field, error }
// opts.username: the poster's VERIFIED Telegram username (server: initData;
// the app: the server's answer). No username and no phone → field 'phone'.
// company is kept for hiring only (seeking → null). No states = any state.
export function validateListing(input, { username = null } = {}) {
  const x = input && typeof input === 'object' ? input : {}
  const L = LISTING_LIMITS
  const fail = (field, error) => ({ ok: false, field, error })
  const line = (v) => (v == null ? '' : cleanPlace(v))

  const kind = String(x.kind || '')
  if (!LISTING_KINDS.includes(kind)) return fail('kind', JOB_ERRORS.kind)

  const title = line(x.title)
  const titleLen = cpLen(title)
  if (titleLen < L.TITLE_MIN || titleLen > L.TITLE_MAX) return fail('title', JOB_ERRORS.title)

  const company = kind === 'hiring' ? line(x.company) : ''
  if (cpLen(company) > L.COMPANY_MAX) return fail('company', JOB_ERRORS.company)

  const rawStates = x.states == null ? [] : x.states
  if (!Array.isArray(rawStates) || rawStates.length > 60) return fail('states', JOB_ERRORS.stateUnknown)
  const states = Array.from(new Set(rawStates.map((v) => String(v ?? '').trim().toUpperCase())))
  if (states.some((c) => !STATE_CODES.includes(c))) return fail('states', JOB_ERRORS.stateUnknown)
  if (states.length > L.MAX_STATES) return fail('states', JOB_ERRORS.states)

  const city = line(x.city)
  if (cpLen(city) > L.CITY_MAX) return fail('city', JOB_ERRORS.city)
  // No states = «любой штат» on the board, so a city needs its state.
  if (city && !states.length) return fail('states', JOB_ERRORS.cityState)

  const rawSkills = x.skills == null ? [] : x.skills
  if (!Array.isArray(rawSkills) || rawSkills.length > 60) return fail('skills', JOB_ERRORS.skillUnknown)
  const skills = Array.from(new Set(rawSkills.map((v) => String(v ?? '').trim())))
  if (skills.some((c) => !SKILL_CODES.includes(c))) return fail('skills', JOB_ERRORS.skillUnknown)
  if (skills.length > L.MAX_SKILLS) return fail('skills', JOB_ERRORS.skills)

  const pay = line(x.pay)
  const payLen = cpLen(pay)
  if (payLen < 1 || payLen > L.PAY_MAX) return fail('pay', JOB_ERRORS.pay)

  const perDiem = line(x.perDiem)
  if (cpLen(perDiem) > L.PER_DIEM_MAX) return fail('perDiem', JOB_ERRORS.perDiem)

  const duration = line(x.duration)
  if (cpLen(duration) > L.DURATION_MAX) return fail('duration', JOB_ERRORS.duration)

  const description = x.description == null ? '' : cleanMultiline(x.description)
  if (cpLen(description) > L.DESC_MAX) return fail('description', JOB_ERRORS.description)

  const phone = x.phone == null ? '' : cleanPhone(x.phone)
  if (phone) {
    const digits = phone.replace(/\D/g, '').length
    if (cpLen(phone) > L.PHONE_MAX || !/^\+?[0-9() -]+$/.test(phone) ||
        digits < L.PHONE_DIGITS_MIN || digits > L.PHONE_DIGITS_MAX) {
      return fail('phone', JOB_ERRORS.phone)
    }
  }
  const un = typeof username === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(username) ? username : null
  if (!un && !phone) return fail('phone', JOB_ERRORS.contact)

  return {
    ok: true,
    value: {
      kind,
      title,
      company: company || null,
      states,
      city: city || null,
      skills,
      pay,
      perDiem: perDiem || null,
      duration: duration || null,
      description: description || null,
      phone: phone || null,
    },
  }
}
