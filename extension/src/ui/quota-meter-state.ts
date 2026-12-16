/**
 * Settings 额度条展示态：由 used/limit（及可选日上限）推导**剩余比例**、语气与耗尽归因。
 * 纯函数；不读网络 / 存储。
 * 电池语义：条长 = 剩余/上限；满额满条绿，随剩余减少缩短并向红。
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
  /** 剩余比例 remaining/limit（0–1）；驱动条长。 */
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
 * 解析额度条展示态（剩余量语义）。
 * - limit≤0：空态（ratio/remaining=0，accent，不展示日行，未耗尽）
 * - ratio：remaining/limit（条长）
 * - tone（电池四态）：满/近满 accent；近空（剩余≤20%）warning；耗尽 danger；日撞线同 danger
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
  const ratio = clamp01(remaining / limit)
  const dailyRatio = dailyLimit > 0 ? dailyUsed / dailyLimit : 0
  const monthlyExhausted = used >= limit
  const dailyExhausted = !lifetime && dailyLimit > 0 && dailyUsed >= dailyLimit
  /** 近空：剩余 ≤20%（等价已用 ≥80%） */
  const remainingLow = ratio <= 0.2 && remaining > 0
  const dailyWarn = !lifetime && dailyLimit > 0 && dailyRatio >= 0.8

  let tone: QuotaMeterTone = 'accent'
  if (monthlyExhausted || dailyExhausted) {
    tone = 'danger'
  } else if (remainingLow || dailyWarn) {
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
 * 剩余占比百分比文案（与进度条 remaining/limit 同口径）。
 * 例：已用 8/60、剩余 52 → 87%。
 * 大于 0 且小于 1% →「小于号 1%」；大于 99% 且未满 →「大于号 99%」；禁四舍五入成 0% / 100%。
 */
export function formatRemainingQuotaPercentLabel(used: number, limit: number): string | null {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) {
    return null
  }
  const remaining = Math.max(0, limit - used)
  if (remaining <= 0) {
    return '0%'
  }
  if (remaining >= limit) {
    return '100%'
  }
  const pct = (remaining / limit) * 100
  if (pct < 1) {
    return '<1%'
  }
  if (pct > 99) {
    return '>99%'
  }
  return `${Math.round(pct)}%`
}
