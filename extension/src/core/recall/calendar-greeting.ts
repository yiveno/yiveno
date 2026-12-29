/**
 * Side Panel 空态日历问候（纯函数；文案经注入的 translate）。
 * 节日 / 周末节律 / 时段三级判定 + 文案池轮换；零网络、零 LLM。
 */
import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import { resolveTimeOfDayPeriod } from '@/core/recall/time-of-day-greeting'

/** 问候场景（节日 → 周末节律 → 时段兜底）。 */
export type GreetingScene =
  | 'new_year'
  | 'valentines'
  | 'mothers_day'
  | 'fathers_day'
  | 'canada_day'
  | 'independence_day'
  | 'halloween'
  | 'thanksgiving_ca'
  | 'thanksgiving_us'
  | 'christmas_eve'
  | 'christmas'
  | 'new_year_eve'
  | 'lunar_new_year_eve'
  | 'lunar_new_year'
  | 'mid_autumn'
  | 'friday_afternoon'
  | 'saturday'
  | 'sunday'
  | 'monday_morning'
  | 'morning'
  | 'afternoon'
  | 'evening'
  | 'night'

/** 单条文案池元数据。 */
export type GreetingVariantMeta = {
  key: MessageKey
  /** 中英任一文案含 {name} 则为 true；无名时不抽。 */
  named: boolean
}

/**
 * 农历日期表（公历 Y-M-D）。
 * 来源：香港天文台「农历与公历对照表」常用对照；到期（2030 后）须续表，表外年份不触发。
 */
const LUNAR_NEW_YEAR_EVE_DATES = [
  '2026-02-16',
  '2027-02-05',
  '2028-01-25',
  '2029-02-12',
  '2030-02-02'
] as const
const LUNAR_NEW_YEAR_DATES = [
  '2026-02-17',
  '2027-02-06',
  '2028-01-26',
  '2029-02-13',
  '2030-02-03'
] as const
const MID_AUTUMN_DATES = [
  '2026-09-25',
  '2027-09-15',
  '2028-10-03',
  '2029-09-22',
  '2030-09-12'
] as const

/**
 * 每场景 3 条文案元数据（与 messages.json popup_greeting_<scene>_<n> 逐条对应）。
 * night_3：中英均无名，named=false（无名兜底）。
 */
export const GREETING_POOL: Readonly<Record<GreetingScene, readonly GreetingVariantMeta[]>> = {
  new_year: [
    { key: 'popup_greeting_new_year_1', named: true },
    { key: 'popup_greeting_new_year_2', named: false },
    { key: 'popup_greeting_new_year_3', named: true }
  ],
  valentines: [
    { key: 'popup_greeting_valentines_1', named: false },
    { key: 'popup_greeting_valentines_2', named: true },
    { key: 'popup_greeting_valentines_3', named: false }
  ],
  mothers_day: [
    { key: 'popup_greeting_mothers_day_1', named: false },
    { key: 'popup_greeting_mothers_day_2', named: false },
    { key: 'popup_greeting_mothers_day_3', named: true }
  ],
  fathers_day: [
    { key: 'popup_greeting_fathers_day_1', named: false },
    { key: 'popup_greeting_fathers_day_2', named: false },
    { key: 'popup_greeting_fathers_day_3', named: true }
  ],
  canada_day: [
    { key: 'popup_greeting_canada_day_1', named: false },
    { key: 'popup_greeting_canada_day_2', named: true },
    { key: 'popup_greeting_canada_day_3', named: false }
  ],
  independence_day: [
    { key: 'popup_greeting_independence_day_1', named: false },
    { key: 'popup_greeting_independence_day_2', named: true },
    { key: 'popup_greeting_independence_day_3', named: false }
  ],
  halloween: [
    { key: 'popup_greeting_halloween_1', named: false },
    { key: 'popup_greeting_halloween_2', named: true },
    { key: 'popup_greeting_halloween_3', named: false }
  ],
  thanksgiving_ca: [
    { key: 'popup_greeting_thanksgiving_ca_1', named: false },
    { key: 'popup_greeting_thanksgiving_ca_2', named: true },
    { key: 'popup_greeting_thanksgiving_ca_3', named: false }
  ],
  thanksgiving_us: [
    { key: 'popup_greeting_thanksgiving_us_1', named: false },
    { key: 'popup_greeting_thanksgiving_us_2', named: true },
    { key: 'popup_greeting_thanksgiving_us_3', named: false }
  ],
  christmas_eve: [
    { key: 'popup_greeting_christmas_eve_1', named: false },
    { key: 'popup_greeting_christmas_eve_2', named: true },
    { key: 'popup_greeting_christmas_eve_3', named: false }
  ],
  christmas: [
    { key: 'popup_greeting_christmas_1', named: true },
    { key: 'popup_greeting_christmas_2', named: false },
    { key: 'popup_greeting_christmas_3', named: true }
  ],
  new_year_eve: [
    { key: 'popup_greeting_new_year_eve_1', named: true },
    { key: 'popup_greeting_new_year_eve_2', named: false },
    { key: 'popup_greeting_new_year_eve_3', named: true }
  ],
  lunar_new_year_eve: [
    { key: 'popup_greeting_lunar_new_year_eve_1', named: true },
    { key: 'popup_greeting_lunar_new_year_eve_2', named: false },
    { key: 'popup_greeting_lunar_new_year_eve_3', named: true }
  ],
  lunar_new_year: [
    { key: 'popup_greeting_lunar_new_year_1', named: true },
    { key: 'popup_greeting_lunar_new_year_2', named: false },
    { key: 'popup_greeting_lunar_new_year_3', named: true }
  ],
  mid_autumn: [
    { key: 'popup_greeting_mid_autumn_1', named: true },
    { key: 'popup_greeting_mid_autumn_2', named: false },
    { key: 'popup_greeting_mid_autumn_3', named: true }
  ],
  friday_afternoon: [
    { key: 'popup_greeting_friday_afternoon_1', named: false },
    { key: 'popup_greeting_friday_afternoon_2', named: true },
    { key: 'popup_greeting_friday_afternoon_3', named: true }
  ],
  saturday: [
    { key: 'popup_greeting_saturday_1', named: true },
    { key: 'popup_greeting_saturday_2', named: false },
    { key: 'popup_greeting_saturday_3', named: true }
  ],
  sunday: [
    { key: 'popup_greeting_sunday_1', named: true },
    { key: 'popup_greeting_sunday_2', named: false },
    { key: 'popup_greeting_sunday_3', named: true }
  ],
  monday_morning: [
    { key: 'popup_greeting_monday_morning_1', named: true },
    { key: 'popup_greeting_monday_morning_2', named: false },
    { key: 'popup_greeting_monday_morning_3', named: true }
  ],
  morning: [
    { key: 'popup_greeting_morning_1', named: true },
    { key: 'popup_greeting_morning_2', named: true },
    { key: 'popup_greeting_morning_3', named: false }
  ],
  afternoon: [
    { key: 'popup_greeting_afternoon_1', named: true },
    { key: 'popup_greeting_afternoon_2', named: true },
    { key: 'popup_greeting_afternoon_3', named: false }
  ],
  evening: [
    { key: 'popup_greeting_evening_1', named: true },
    { key: 'popup_greeting_evening_2', named: true },
    { key: 'popup_greeting_evening_3', named: false }
  ],
  night: [
    { key: 'popup_greeting_night_1', named: true },
    { key: 'popup_greeting_night_2', named: true },
    { key: 'popup_greeting_night_3', named: false }
  ]
}

/** 全部场景（测试 / 守卫用）。 */
export const GREETING_SCENES = Object.keys(GREETING_POOL) as GreetingScene[]

/** 规范化 locale：小写、下划线改连字符。 */
function normalizeLocaleTag(locale: string): string {
  return locale.trim().toLowerCase().replace(/_/g, '-')
}

/**
 * 从 locale 后缀解析地区码（如 en-CA → CA）。
 * 解析不出则返回 null，绝不猜地区。
 */
export function parseLocaleRegion(locale: string): string | null {
  const normalized = normalizeLocaleTag(locale)
  const parts = normalized.split('-').filter(Boolean)
  if (parts.length < 2) {
    return null
  }
  const region = parts[parts.length - 1]
  if (!region || region.length !== 2) {
    return null
  }
  return region.toUpperCase()
}

/** locale 是否中文界面（农历场景门）。 */
function isZhGreetingLocale(locale: string): boolean {
  return normalizeLocaleTag(locale).startsWith('zh')
}

/**
 * 组装问候用 locale：界面语言为准 + 浏览器地区后缀。
 * uiLanguage：产品 UI（getUILanguage / zh-CN|en）；browserLanguage：chrome.i18n.getUILanguage() 原串。
 */
export function resolveGreetingLocale(uiLanguage: string, browserLanguage: string): string {
  const ui = normalizeLocaleTag(uiLanguage)
  const browser = normalizeLocaleTag(browserLanguage)
  const lang = ui.startsWith('zh') ? 'zh' : ui.split('-')[0] || 'en'
  const region = parseLocaleRegion(browser)
  if (region) {
    return `${lang}-${region}`
  }
  if (ui.startsWith('zh')) {
    return ui.includes('-') ? ui : 'zh'
  }
  return lang
}

/** 本地年月日 → YYYY-MM-DD。 */
function toLocalYmd(now: Date): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * 某月第 n 个星期 w（0=周日 … 6=周六）的本地日期。
 * month 为 1–12。
 */
export function nthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): Date {
  const first = new Date(year, month - 1, 1)
  const firstDow = first.getDay()
  const day = 1 + ((weekday - firstDow + 7) % 7) + (n - 1) * 7
  return new Date(year, month - 1, day)
}

function isSameLocalDay(now: Date, target: Date): boolean {
  return (
    now.getFullYear() === target.getFullYear() &&
    now.getMonth() === target.getMonth() &&
    now.getDate() === target.getDate()
  )
}

function ymdInTable(now: Date, table: readonly string[]): boolean {
  return table.includes(toLocalYmd(now))
}

/**
 * 场景判定：节日当天 > 节日前夕 > 周末节律 > 时段兜底。
 * 本地时区语义；地区场景无地区码则跳过。
 */
export function resolveGreetingScene(now: Date, locale: string): GreetingScene {
  const region = parseLocaleRegion(locale)
  const zh = isZhGreetingLocale(locale)
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const day = now.getDate()
  const dow = now.getDay()
  const hour = now.getHours()

  // —— 节日当天（含农历）——
  if (month === 1 && day === 1) {
    return 'new_year'
  }
  if (month === 2 && day === 14) {
    return 'valentines'
  }
  if (isSameLocalDay(now, nthWeekdayOfMonth(year, 5, 0, 2))) {
    return 'mothers_day'
  }
  if (isSameLocalDay(now, nthWeekdayOfMonth(year, 6, 0, 3))) {
    return 'fathers_day'
  }
  if (region === 'CA' && month === 7 && day === 1) {
    return 'canada_day'
  }
  if (region === 'US' && month === 7 && day === 4) {
    return 'independence_day'
  }
  if (month === 10 && day === 31) {
    return 'halloween'
  }
  if (region === 'CA' && isSameLocalDay(now, nthWeekdayOfMonth(year, 10, 1, 2))) {
    return 'thanksgiving_ca'
  }
  if (region === 'US' && isSameLocalDay(now, nthWeekdayOfMonth(year, 11, 4, 4))) {
    return 'thanksgiving_us'
  }
  if (month === 12 && day === 25) {
    return 'christmas'
  }
  if (zh && ymdInTable(now, LUNAR_NEW_YEAR_DATES)) {
    return 'lunar_new_year'
  }
  if (zh && ymdInTable(now, MID_AUTUMN_DATES)) {
    return 'mid_autumn'
  }
  if (zh && ymdInTable(now, LUNAR_NEW_YEAR_EVE_DATES)) {
    return 'lunar_new_year_eve'
  }

  // —— 节日前夕 ——
  if (month === 12 && day === 24) {
    return 'christmas_eve'
  }
  if (month === 12 && day === 31) {
    return 'new_year_eve'
  }

  // —— 周末节律 ——
  if (dow === 5 && hour >= 12) {
    return 'friday_afternoon'
  }
  if (dow === 6) {
    return 'saturday'
  }
  if (dow === 0) {
    return 'sunday'
  }
  if (dow === 1 && hour < 12) {
    return 'monday_morning'
  }

  // —— 时段兜底（复用既有划段，不复制）——
  return resolveTimeOfDayPeriod(now)
}

/**
 * 从场景文案池抽一条。randomIndex 由调用方注入（可测）；函数内不调 Math.random。
 * hasName=false 只抽 named=false；候选 >1 时排除 lastKey。
 */
export function pickGreetingVariant(
  scene: GreetingScene,
  options: { hasName: boolean; lastKey?: string | null; randomIndex: number }
): MessageKey {
  const pool = GREETING_POOL[scene]
  let candidates = options.hasName ? [...pool] : pool.filter(entry => !entry.named)
  if (candidates.length === 0) {
    candidates = [...pool]
  }
  if (candidates.length > 1 && options.lastKey) {
    const withoutLast = candidates.filter(entry => entry.key !== options.lastKey)
    if (withoutLast.length > 0) {
      candidates = withoutLast
    }
  }
  const index = Math.abs(Math.floor(options.randomIndex)) % candidates.length
  return candidates[index]!.key
}

export type GetCalendarGreetingOptions = {
  now?: Date
  locale: string
  preferredName?: string
  lastKey?: string | null
  randomIndex: number
}

/**
 * 组装日历问候。空白称呼视为无名；禁止 displayName 兜底（调用方勿传入）。
 * named 条目传入称呼 substitution；不带名条目不传。
 */
export function getCalendarGreeting(
  translate: TranslateFn,
  options: GetCalendarGreetingOptions
): { text: string; key: MessageKey } {
  const now = options.now ?? new Date()
  const scene = resolveGreetingScene(now, options.locale)
  const name = options.preferredName?.trim() ?? ''
  const hasName = name.length > 0
  const key = pickGreetingVariant(scene, {
    hasName,
    lastKey: options.lastKey ?? null,
    randomIndex: options.randomIndex
  })
  const meta = GREETING_POOL[scene].find(entry => entry.key === key)
  const named = meta?.named ?? false
  if (named && hasName) {
    return { text: translate(key, name), key }
  }
  return { text: translate(key), key }
}
