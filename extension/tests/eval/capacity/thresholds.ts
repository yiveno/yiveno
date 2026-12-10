/**
 * 设计点对齐态相对 1k 基线的预注册阈值（绝对百分点口径）。
 * 冻结于 2026-12-10 批 1；跑完禁止改阈值迁就结果。
 */

/** 入池率 / R@5 / P0 Top-1：相对基线跌幅上限（百分点，如 0.05 = 5pp）。 */
export const CAPACITY_MAX_DROP_PP = 0.05 as const

/** negFH 绝对上限。 */
export const CAPACITY_NEGFH_ABS_MAX = 0.18 as const

/** negFH 相对基线增幅上限。 */
export const CAPACITY_NEGFH_DELTA_MAX = 0.05 as const

/** P0 回响误打扰率上限（novel 子集）。 */
export const CAPACITY_ECHO_FALSE_DISTURB_MAX = 0.15 as const

/** P0 回响本地 P95 上限（ms）。 */
export const CAPACITY_ECHO_P95_MS_MAX = 100 as const

/** Recall 本地延迟（ms）。 */
export const CAPACITY_RECALL_P50_MS_MAX = 60 as const
export const CAPACITY_RECALL_P95_MS_MAX = 150 as const

/** 峰值堆内存上限（MB）；0 OOM 另计。 */
export const CAPACITY_PEAK_HEAP_MB_MAX = 150 as const

export type CapacityGateId =
  | 'pool_rate_drop' // 入池率跌幅
  | 'r5_drop' // R@5 跌幅
  | 'negfh_abs' // negFH 绝对
  | 'negfh_delta' // negFH 相对增幅
  | 'echo_top1_drop' // P0 Top-1 跌幅
  | 'echo_false_disturb' // 误打扰率
  | 'echo_p95' // P0 P95
  | 'recall_p50' // Recall p50
  | 'recall_p95' // Recall p95
  | 'peak_heap' // 峰值堆
  | 'oom' // OOM 计数

export type CapacityGateResult = {
  id: CapacityGateId
  /** 中文说明 */
  label: string
  passed: boolean
  /** 实测值（百分点或 ms 或 MB，见 label） */
  actual: number | null
  /** 阈值 */
  threshold: number
  detail: string
}

/** 百分点跌幅：baseline - current；正数=变差。 */
export function dropPp(baseline: number | null, current: number | null): number | null {
  if (baseline == null || current == null) return null
  return baseline - current
}

/** 增幅：current - baseline；正数=变差（negFH）。 */
export function riseDelta(baseline: number | null, current: number | null): number | null {
  if (baseline == null || current == null) return null
  return current - baseline
}

/**
 * 对照两态指标判闸（设计点相对基线）。
 * 传入已聚合标量；不改阈值。
 */
export function evaluateDesignGates(input: {
  baselinePoolRate: number | null
  designPoolRate: number | null
  baselineR5: number | null
  designR5: number | null
  baselineNegFh: number | null
  designNegFh: number | null
  baselineEchoTop1: number | null
  designEchoTop1: number | null
  designEchoFalseDisturb: number | null
  designEchoP95Ms: number | null
  designRecallP50Ms: number | null
  designRecallP95Ms: number | null
  designPeakHeapMb: number | null
  oomCount: number
}): CapacityGateResult[] {
  const poolDrop = dropPp(input.baselinePoolRate, input.designPoolRate)
  const r5Drop = dropPp(input.baselineR5, input.designR5)
  const negRise = riseDelta(input.baselineNegFh, input.designNegFh)
  const echoDrop = dropPp(input.baselineEchoTop1, input.designEchoTop1)

  const gates: CapacityGateResult[] = [
    {
      id: 'pool_rate_drop',
      label: '入池率跌幅 ≤ 5pp',
      passed: poolDrop != null && poolDrop <= CAPACITY_MAX_DROP_PP + 1e-12,
      actual: poolDrop,
      threshold: CAPACITY_MAX_DROP_PP,
      detail: `基线=${fmt(input.baselinePoolRate)} 设计点=${fmt(input.designPoolRate)} Δpp=${fmt(poolDrop)}`
    },
    {
      id: 'r5_drop',
      label: 'R@5 跌幅 ≤ 5pp',
      passed: r5Drop != null && r5Drop <= CAPACITY_MAX_DROP_PP + 1e-12,
      actual: r5Drop,
      threshold: CAPACITY_MAX_DROP_PP,
      detail: `基线=${fmt(input.baselineR5)} 设计点=${fmt(input.designR5)} Δpp=${fmt(r5Drop)}`
    },
    {
      id: 'negfh_abs',
      label: `negFH ≤ ${CAPACITY_NEGFH_ABS_MAX}`,
      passed: input.designNegFh != null && input.designNegFh <= CAPACITY_NEGFH_ABS_MAX + 1e-12,
      actual: input.designNegFh,
      threshold: CAPACITY_NEGFH_ABS_MAX,
      detail: `设计点 negFH=${fmt(input.designNegFh)}`
    },
    {
      id: 'negfh_delta',
      label: `negFH 增幅 ≤ ${CAPACITY_NEGFH_DELTA_MAX}`,
      passed: negRise != null && negRise <= CAPACITY_NEGFH_DELTA_MAX + 1e-12,
      actual: negRise,
      threshold: CAPACITY_NEGFH_DELTA_MAX,
      detail: `基线=${fmt(input.baselineNegFh)} 设计点=${fmt(input.designNegFh)} Δ=${fmt(negRise)}`
    },
    {
      id: 'echo_top1_drop',
      label: 'P0 回响 Top-1 跌幅 ≤ 5pp',
      passed: echoDrop != null && echoDrop <= CAPACITY_MAX_DROP_PP + 1e-12,
      actual: echoDrop,
      threshold: CAPACITY_MAX_DROP_PP,
      detail: `基线=${fmt(input.baselineEchoTop1)} 设计点=${fmt(input.designEchoTop1)} Δpp=${fmt(echoDrop)}`
    },
    {
      id: 'echo_false_disturb',
      label: `误打扰率 ≤ ${CAPACITY_ECHO_FALSE_DISTURB_MAX}`,
      passed:
        input.designEchoFalseDisturb != null &&
        input.designEchoFalseDisturb <= CAPACITY_ECHO_FALSE_DISTURB_MAX + 1e-12,
      actual: input.designEchoFalseDisturb,
      threshold: CAPACITY_ECHO_FALSE_DISTURB_MAX,
      detail: `设计点误打扰=${fmt(input.designEchoFalseDisturb)}`
    },
    {
      id: 'echo_p95',
      label: `P0 回响 P95 < ${CAPACITY_ECHO_P95_MS_MAX}ms`,
      passed: input.designEchoP95Ms != null && input.designEchoP95Ms < CAPACITY_ECHO_P95_MS_MAX,
      actual: input.designEchoP95Ms,
      threshold: CAPACITY_ECHO_P95_MS_MAX,
      detail: `设计点 echo P95=${fmt(input.designEchoP95Ms)}ms`
    },
    {
      id: 'recall_p50',
      label: `Recall p50 < ${CAPACITY_RECALL_P50_MS_MAX}ms`,
      passed:
        input.designRecallP50Ms != null && input.designRecallP50Ms < CAPACITY_RECALL_P50_MS_MAX,
      actual: input.designRecallP50Ms,
      threshold: CAPACITY_RECALL_P50_MS_MAX,
      detail: `设计点 Recall p50=${fmt(input.designRecallP50Ms)}ms`
    },
    {
      id: 'recall_p95',
      label: `Recall p95 < ${CAPACITY_RECALL_P95_MS_MAX}ms`,
      passed:
        input.designRecallP95Ms != null && input.designRecallP95Ms < CAPACITY_RECALL_P95_MS_MAX,
      actual: input.designRecallP95Ms,
      threshold: CAPACITY_RECALL_P95_MS_MAX,
      detail: `设计点 Recall p95=${fmt(input.designRecallP95Ms)}ms`
    },
    {
      id: 'peak_heap',
      label: `峰值堆 < ${CAPACITY_PEAK_HEAP_MB_MAX}MB`,
      passed: input.designPeakHeapMb != null && input.designPeakHeapMb < CAPACITY_PEAK_HEAP_MB_MAX,
      actual: input.designPeakHeapMb,
      threshold: CAPACITY_PEAK_HEAP_MB_MAX,
      detail: `设计点峰值堆=${fmt(input.designPeakHeapMb)}MB`
    },
    {
      id: 'oom',
      label: '0 OOM',
      passed: input.oomCount === 0,
      actual: input.oomCount,
      threshold: 0,
      detail: `oomCount=${input.oomCount}`
    }
  ]

  return gates
}

function fmt(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return 'n/a'
  return n.toFixed(4)
}
