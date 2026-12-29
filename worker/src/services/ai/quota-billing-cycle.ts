/**
 * 额度周期绑定：Pro 跟订阅周期；Free 跟 UTC 自然月。
 *
 * 迁移：周期键未命中且周期并非「今天刚起」时，累加重叠自然月旧键（不清零已用量）；
 * 续订日当天新周期键从 0 起。写入只落周期键。
 */

/** 下个 UTC 自然月 1 日 00:00:00.000Z（Free 档周期界；12 月跨年）。 */
export function nextUtcMonthBoundaryIso(from: Date = new Date()): string {
  return new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1, 0, 0, 0, 0)
  ).toISOString()
}

/** UTC 日历日 YYYY-MM-DD；非法日期 → null。 */
export function utcYmd(isoOrDate: string | Date): string | null {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) {
    return null
  }
  const year = d.getUTCFullYear()
  const month = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** UTC 自然月 YYYY-MM。 */
export function utcYearMonth(isoOrDate: string | Date): string | null {
  const ymd = utcYmd(isoOrDate)
  return ymd ? ymd.slice(0, 7) : null
}

/**
 * 含端点的 UTC 自然月列表（YYYY-MM），自 periodStart 起至 now（含）。
 * 非法起点 → 仅 now 所在月（若合法）。
 */
export function listUtcMonthsInclusive(periodStartIso: string, now: Date): string[] {
  const startYm = utcYearMonth(periodStartIso)
  const endYm = utcYearMonth(now)
  if (!endYm) {
    return []
  }
  if (!startYm) {
    return [endYm]
  }
  const out: string[] = []
  let [y, m] = startYm.split('-').map(Number) as [number, number]
  const [endY, endM] = endYm.split('-').map(Number) as [number, number]
  // 防御：最多 36 个月
  for (let i = 0; i < 36; i += 1) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    if (y === endY && m === endM) {
      break
    }
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

export type QuotaPeriodBinding = {
  /**
   * 周期后缀：
   * - Free / 无订阅锚：`YYYY-MM`
   * - Pro：`p:YYYY-MM-DD`（周期起点 UTC 日）
   */
  cycleSuffix: string
  /** 周期终点 ISO；Free = 下月界；试用调用方自管 null */
  resetsAt: string | null
  /** 迁移时待累加的旧自然月后缀 YYYY-MM */
  legacyMonthSuffixes: string[]
  /**
   * 是否允许从旧自然月键浅承接：
   * 周期起点 UTC 日早于今天 → 中途迁键，不清零；
   * 周期起点即今天（新订/续订）→ 不承接，从 0。
   */
  seedFromLegacy: boolean
}

/**
 * 解析额度周期绑定。
 * Pro 须带合法 currentPeriodStart/End；缺/非法 → 退回自然月（与 Free 同形，记调用方应补齐）。
 */
export function resolveQuotaPeriodBinding(input: {
  isPro: boolean
  currentPeriodStart?: string | null | undefined
  currentPeriodEnd?: string | null | undefined
  now?: Date
}): QuotaPeriodBinding {
  const now = input.now ?? new Date()
  const calendarSuffix = utcYearMonth(now) ?? '1970-01'
  const freeBinding = (): QuotaPeriodBinding => ({
    cycleSuffix: calendarSuffix,
    resetsAt: nextUtcMonthBoundaryIso(now),
    legacyMonthSuffixes: [],
    seedFromLegacy: false
  })

  if (!input.isPro) {
    return freeBinding()
  }

  const start = input.currentPeriodStart?.trim() || ''
  const end = input.currentPeriodEnd?.trim() || ''
  const startYmd = start ? utcYmd(start) : null
  const endMs = end ? Date.parse(end) : Number.NaN
  if (!startYmd || !Number.isFinite(endMs)) {
    return freeBinding()
  }

  const nowYmd = utcYmd(now)
  const seedFromLegacy = Boolean(nowYmd && startYmd < nowYmd)

  return {
    cycleSuffix: `p:${startYmd}`,
    resetsAt: new Date(endMs).toISOString(),
    legacyMonthSuffixes: seedFromLegacy ? listUtcMonthsInclusive(start, now) : [],
    seedFromLegacy
  }
}

/** 自 KV 读周期用量；未命中且允许迁移时累加旧自然月键（不清零）。 */
export async function readPeriodUsageCount(input: {
  get: (key: string) => Promise<string | null>
  periodKey: string
  legacyKeys: string[]
  seedFromLegacy: boolean
}): Promise<number> {
  const periodRaw = await input.get(input.periodKey)
  if (periodRaw != null) {
    return Number.parseInt(periodRaw, 10) || 0
  }
  if (!input.seedFromLegacy || input.legacyKeys.length === 0) {
    return 0
  }
  let sum = 0
  for (const key of input.legacyKeys) {
    const raw = await input.get(key)
    sum += Number.parseInt(raw ?? '0', 10) || 0
  }
  return sum
}
