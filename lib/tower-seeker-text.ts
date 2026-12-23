// @ts-nocheck
// ============================================================================
// «Ищу работу» in the group: the text rules (pure, no DB or Telegram).
// Used by lib/tower-seekers.ts (the offer to show it on the site) and by
// lib/tower-ads.ts (a seeker with a rate and a phone is not a vacancy).
// JS \b only knows Latin letters → Russian words end with (?![а-я]).
// ============================================================================
import { US_STATES, LISTING_LIMITS } from '@/lib/tower-app-shared'

const SEEK_RE = new RegExp([
  '(?<![а-я])(ищу|искал бы|ищем)\\s+(\\S+\\s+){0,3}(работу|работенку|подработку|вакансию)(?![а-я])',
  '(?<![а-я])ищу\\s+(\\S+\\s+){0,2}(бригаду|команду)(?![а-я])',
  '(?<![а-я])(нужна|интересует)\\s+(\\S+\\s+){0,2}(работа|подработка)(?![а-я])',
  '(^|[.!?,\\n]\\s*|(?<![а-я])(я|нахожусь|сейчас)\\s+)в\\s+поиск(е|ах)\\s+(\\S+\\s+){0,2}работы(?![а-я])',
  '(?<![а-я])(парень|парня|парней|бригада|ребята|человека?)\\s+(\\S+\\s+){0,4}(ищет|ищут)\\s+(\\S+\\s+){0,2}работу(?![а-я])',
  '(?<![а-я])рассмотрю\\s+(\\S+\\s+){0,2}(предложени[ея]|вакансии|работу|варианты\\s+работы)(?![а-я])',
  "\\b(i'?m|i\\s+am|im)\\s+looking\\s+for\\s+(a\\s+|any\\s+|new\\s+|full[- ]time\\s+|tower\\s+){0,3}(job|work)\\b",
  '^\\s*looking\\s+for\\s+(a\\s+|any\\s+|new\\s+|full[- ]time\\s+|tower\\s+){0,3}(job|work)\\b',
].join('|'), 'i')
// «не ищу работу», «если ищу», «когда ищу» — talk, not an ad.
const NOT_RE = /(?<![а-я])(не|если|когда|пока|больше не|перестал)\s+(я\s+)?(ищу|нужна|интересует)(?![а-я])|(not|n't)\s+looking\s+for/i
// Someone who hires or offers a contract, not a seeker.
const EMPLOYER_RE = /(?<![а-я])ищу\s+((?!работу)\S+\s+){0,2}(людей|ребят|climbers?(?![а-я])|климбера|клаймбера|хелпера|хэлпера|helper(?![а-я])|готов(ую|ые)|tiger|топ)|(?<![а-я])беру\s+людей|обеспечим|требу[ею]тся|набираем|ищем\s+(людей|ребят|монтажник|климбер|клаймбер|хелпер)|(?<![а-я])на\s+(наш\s+)?(проект|объект)(?![а-я])|оплачу|плачу(?![а-я])|we('re|\s+are)\s+hiring/i

const PHONE_RE = /\+?\(?\d(?:[\s().‐-―-]*\d){8,14}/g
const LINKS_RE = /(https?:\/\/|www\.|t\.me\/|wa\.me\/)\S+|[^\s@]+@[^\s@]+\.[a-z]{2,}|(?<!\S)@[A-Za-z0-9_]{4,}/gi

const norm = (s) => String(s || '').replace(/[ё]/g, 'е').replace(/[Ё]/g, 'Е')

export function looksLikeSeeker(raw) {
  const t = norm(raw)
  if (t.length < 10 || t.length > 1500) return false
  return SEEK_RE.test(t) && !NOT_RE.test(t) && !EMPLOYER_RE.test(t)
}

// Phones, links, e-mails and @names out: the only contact shown is the
// author's own verified Telegram.
export function withoutContacts(raw) {
  return String(raw || '')
    .replace(LINKS_RE, '')
    .replace(PHONE_RE, '')
    .replace(/(тел(ефон)?|tel|phone|whats\s?app|ватсап|вотсап|вацап|viber|вайбер)[\s.:,–—-]*(?=$|\n|[,.;])/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/([,;:])(?=[.!?]|\s*$)/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Papers, immigration status and cash pay never leave the group, even when the
// author wrote them there: the whole clause goes.
const PRIVATE_RE = /(?<![а-я])(ссн|кеш|кэш|нал(ом|ичк\S*|ичны\S*)?(?![а-я])|убежищ|политубежищ|асайлум|азил|легал|нелегал|виз[аеуы](?![а-я])|статус|грин|паспорт|итин|границ|депорт|суд(?![а-я])|разрешени|документ|доки(?![а-я])|пермит)|\b(ssn|cash|asylum|visa|green\s?card|permit|ead|itin|undocumented|immigration)\b/i
export function withoutPrivate(raw) {
  return String(raw || '')
    .replace(/\s+(на|за)\s+(кеш|кэш|нал(ичку|ичные)?)(?![а-яё])/gi, '')
    .split('\n')
    .map((line) => (line.match(/[^.!?,;]+[.!?,;]*/g) || []).filter((c) => !PRIVATE_RE.test(norm(c))).join('').trim())
    .filter(Boolean).join('\n')
    .replace(/[,;]+(?=\n|$)/g, '')
}

// ── States ──────────────────────────────────────────────────────────────────
const STATE_RU = {
  AL: 'алабам', AK: 'аляск', AZ: 'аризон', AR: 'арканзас', CA: 'калифорни|лос-?\\s?ан[дж]+елес|сакраменто|сан-диего|сан-франциско', CO: 'колорадо|денвер',
  CT: 'коннектикут', DE: 'делавэр', FL: 'флорид|ма[йя]ами|орландо|тамп[аеуы]|джексонвил', GA: 'джорджи|атлант[аеуы]', HI: 'гава[йи]', ID: 'айдахо',
  IL: 'илл?инойс|чикаго', IN: 'индиан[аеуы]|индианаполис', IA: 'айов', KS: 'канзас', KY: 'кентукки', LA: 'луизиан', ME: 'штате?\\s+мэн',
  MD: 'мэриленд|мериленд|балтимор', MA: 'массачус', MI: 'мичиган|детройт', MN: 'мин+есот', MS: 'мис+ис+ип+и', MO: 'мис+ури',
  MT: 'монтан[аеуы]', NE: 'небраск', NV: 'невад|лас-вегас', NH: 'нью-?\\s?г[еэ]мпшир', NJ: 'нью-?\\s?джерси', NM: 'нью-?\\s?мексико',
  NY: 'нью-?\\s?йорк|бруклин|нй(?![а-я])', NC: 'северн\\S+\\s+каролин|шарлотт', ND: 'северн\\S+\\s+дакот', OH: 'огайо|кливленд|колумбус', OK: 'оклахом', OR: 'орегон|портленд',
  PA: 'пенсильвани|филадельфи', RI: 'род-?\\s?айленд', SC: 'южн\\S+\\s+каролин', SD: 'южн\\S+\\s+дакот', TN: 'тен+ес+и|нэшвил',
  TX: 'техас|даллас|хьюстон|остин[еау]?(?![а-я])|сан-антонио', UT: 'ют[аеуы](?![а-я])|солт-лейк', VT: 'вермонт', VA: '(?<!западн\\S+\\s)в[иё]рджини|(?<!западн\\S+\\s)виргини',
  WA: 'вашингтон|сиэтл', WV: 'западн\\S+\\s+вир[дг]', WI: 'висконсин', WY: 'вайоминг',
}
const ANYWHERE_RE = /люб(ой|ом|ые)\s+штат|штат\s+не\s+важ|не\s+важно\s+(какой\s+)?штат|вс(ем|ей|е|ем)\s+(штат|сша|стран|америк)|по\s+всей\s+стране|anywhere|all\s+states|any\s+state|nationwide/i
// Two-letter codes that are also words: only right after a comma («Tulsa, OK»).
const WORD_CODES = new Set(['IN', 'OR', 'ME', 'OK', 'HI', 'OH', 'AL', 'LA', 'MA', 'PA', 'DE', 'ID', 'CO', 'MS', 'MD', 'MO', 'MI'])

// → up to 5 codes; [] = any state / not said
export function statesIn(raw) {
  const t = norm(raw)
  if (ANYWHERE_RE.test(t)) return []
  const found = []
  for (const s of US_STATES) {
    const ru = STATE_RU[s.code]
    let hit = !!ru && new RegExp(`(?<![а-я])(${ru})`, 'i').test(t)
    if (!hit) {
      const before = s.name === 'Virginia' ? '(?<!West\\s)' : ''
      hit = new RegExp(`${before}\\b${s.name}\\b`, 'i').test(t)
    }
    if (!hit) hit = new RegExp(WORD_CODES.has(s.code) ? `,\\s?${s.code}\\b` : `(?<![A-Za-z])${s.code}(?![A-Za-z])`).test(t)
    if (hit) found.push(s.code)
  }
  return found.length > LISTING_LIMITS.MAX_STATES ? [] : found
}

// ── The listing, in the author's own words ──────────────────────────────────
const cut = (s, n) => {
  const a = Array.from(s)
  if (a.length <= n) return s
  return a.slice(0, n - 1).join('').replace(/\s+\S*$/, '').replace(/[\s,.;:–—-]+$/, '') + '…'
}
const NO_PAY = 'Ставка не указана'
const RATE_RE = /(от\s+)?(\$\s?\d{2,3}(\s?[-–]\s?\$?\d{2,3})?|\d{2,3}(\s?[-–]\s?\d{2,3})?\s?\$)\s*(\/|в|per|an?)\s*(час|день|hr|hour|day)(?![а-яa-z])/i

// → { title, states, pay, description }
export function seekerListing(raw) {
  const description = Array.from(withoutPrivate(withoutContacts(raw))).slice(0, LISTING_LIMITS.DESC_MAX).join('').trim()
  // The sentence that says it («Всем привет!» is skipped), plus the next one
  // while it fits.
  const parts = description.split(/(?<=[.!?…])\s+|(?<=[.!?…])(?=[А-ЯЁA-Z])|\n+/).map((x) => x.trim()).filter(Boolean)
  const at = Math.max(0, parts.findIndex((x) => SEEK_RE.test(norm(x))))
  let title = (parts[at] || '').replace(/[.!]+$/, '')
  const next = (parts[at + 1] || '').replace(/[.!]+$/, '')
  if (next && Array.from(title + '. ' + next).length <= LISTING_LIMITS.TITLE_MAX) title += '. ' + next
  title = title.replace(/^[^A-Za-zА-Яа-яЁё0-9$]+/, '')
  for (let k = 0; k < 4; k++) title = title.replace(/^(вс[её]м\s+|доброго\s+времени\s+суток|приветствую|привет|здравствуйте|добрый\s+(день|вечер)|доброе\s+утро|салам|hi|hello|everybody|everyone|вс[её]м|вас|ребята|друзья)(?![а-яёa-z])[\s,!.:)–—-]*/i, '')
  title = cut(title.replace(/\s+/g, ' ').trim(), LISTING_LIMITS.TITLE_MAX)
  if (Array.from(title).length < LISTING_LIMITS.TITLE_MIN) title = 'Ищу работу'
  title = title.charAt(0).toUpperCase() + title.slice(1)
  const rate = RATE_RE.exec(description)
  return { title, states: statesIn(raw), pay: rate ? cut(rate[0].trim(), LISTING_LIMITS.PAY_MAX) : NO_PAY, description }
}
