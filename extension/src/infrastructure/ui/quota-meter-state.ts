/**
 * Settings 额度条展示态：由 used/limit（及可选日上限）推导比例、语气与耗尽归因。
 * 纯函数；不读网络 / 存储。
 */

export type QuotaMeterTone = 'accent' | 'warning' | 'danger'

/** 耗尽归因：月额度 / 日额度 / 试用终身；未耗尽为 null。 */
export type QuotaMeterExhaustedBy = 'monthly' | 'daily' | 'trial' | null

export type QuotaMeterStateInput = {
  used: number
  limit: number
  dailyUsed: number
  dailyLimit: number
  /** 试用终身额度口径：忽略日上限。 */
  lifetime: boolean
}

export type QuotaMeterState = {
  ratio: number
  remaining: number
  tone: QuotaMeterTone
  showDaily: boolean
  exhaustedBy: QuotaMeterExhaustedBy
}

function clamp01(value: number): number {
  if (value <= 0) {
    return 0
  }
  if (value >= 1) {
    return 1
  }
  return value
}

/**
 * 解析额度条展示态。
 * - limit≤0：空态（ratio/remaining=0，accent，不展示日行，未耗尽）
 * - tone：撞月/日上限 → danger；≥80% → warning；否则 accent
 * - showDaily：非 lifetime 且日上限接近或已撞
 * - exhaustedBy：优先月（lifetime 时为 trial），否则日
 */
export function resolveQuotaMeterState(input: QuotaMeterStateInput): QuotaMeterState {
  const { used, limit, dailyUsed, dailyLimit, lifetime } = input

  if (limit <= 0) {
    return {
      ratio: 0,
      remaining: 0,
      tone: 'accent',
      showDaily: false,
      exhaustedBy: null
    }
  }

  const remaining = Math.max(0, limit - used)
  const ratio = clamp01(used / limit)
  const dailyRatio = dailyLimit > 0 ? dailyUsed / dailyLimit : 0
  const monthlyExhausted = used >= limit
  const dailyExhausted = !lifetime && dailyLimit > 0 && dailyUsed >= dailyLimit
  const monthlyWarn = ratio >= 0.8
  const dailyWarn = !lifetime && dailyLimit > 0 && dailyRatio >= 0.8

  let tone: QuotaMeterTone = 'accent'
  if (monthlyExhausted || dailyExhausted) {
    tone = 'danger'
  } else if (monthlyWarn || dailyWarn) {
    tone = 'warning'
  }

  const showDaily = !lifetime && dailyLimit > 0 && (dailyRatio >= 0.8 || dailyUsed >= dailyLimit)

  let exhaustedBy: QuotaMeterExhaustedBy = null
  if (monthlyExhausted) {
    exhaustedBy = lifetime ? 'trial' : 'monthly'
  } else if (dailyExhausted) {
    exhaustedBy = 'daily'
  }

  return {
    ratio,
    remaining,
    tone,
    showDaily,
    exhaustedBy
  }
}

/**
 * 已用比例百分比文案（与进度条 used/limit 同口径）。
 * 大于 0 且小于 1% →「小于号 1%」；大于 99% 且未满 →「大于号 99%」；禁四舍五入成 0% / 100%。
 */
export function formatUsedQuotaPercentLabel(used: number, limit: number): string | null {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) {
    return null
  }
  if (used <= 0) {
    return '0%'
  }
  if (used >= limit) {
    return '100%'
  }
  const pct = (used / limit) * 100
  if (pct < 1) {
    return '<1%'
  }
  if (pct > 99) {
    return '>99%'
  }
  return `${Math.round(pct)}%`
}
