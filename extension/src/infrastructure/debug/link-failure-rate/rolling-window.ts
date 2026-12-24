/**
 * 滚动样本窗（纯函数）：四链路共用；触发条件 / 同 buildId 去重 / 恢复重置。
 */

import {
  LINK_FAILURE_RATE_CONSECUTIVE_FAILURES,
  LINK_FAILURE_RATE_MIN_FAILURES,
  LINK_FAILURE_RATE_MIN_RATIO,
  LINK_FAILURE_RATE_RECOVERY_SUCCESSES,
  LINK_FAILURE_RATE_WINDOW_SIZE,
  createEmptyLinkState,
  type LinkExpectedFailureFamily,
  type LinkFailureRateLinkState,
  type LinkFailureRateSample
} from '@/infrastructure/debug/link-failure-rate/types'

export type RecordLinkOutcomeInput = {
  /** 计入样本窗：成功或真失败 */
  counted: boolean
  ok: boolean
  cause: string | null
  httpStatus?: number
  /** 未计入时的预期族（备查） */
  excludedFamily?: LinkExpectedFailureFamily
  at?: number
}

export type LinkFailureRateTrigger = {
  sampleCount: number
  failureCount: number
  failureRate: number
  consecutiveFailures: number
  /** 窗内最常见失败 cause（无失败则 null） */
  dominantCause: string | null
}

export type RecordLinkOutcomeResult = {
  state: LinkFailureRateLinkState
  /** 本步是否应发 P1 聚合事件 */
  shouldEmit: boolean
  trigger: LinkFailureRateTrigger | null
}

function dominantCause(samples: readonly LinkFailureRateSample[]): string | null {
  const counts = new Map<string, number>()
  for (const s of samples) {
    if (!s.ok && s.cause) {
      counts.set(s.cause, (counts.get(s.cause) ?? 0) + 1)
    }
  }
  let best: string | null = null
  let bestN = 0
  for (const [c, n] of counts) {
    if (n > bestN) {
      best = c
      bestN = n
    }
  }
  return best
}

function evaluateTrigger(state: LinkFailureRateLinkState): LinkFailureRateTrigger | null {
  const samples = state.samples
  const sampleCount = samples.length
  if (sampleCount === 0) {
    return null
  }
  const failureCount = samples.filter(s => !s.ok).length
  const failureRate = failureCount / sampleCount
  const consecutive = state.consecutiveFailures

  const ratioHit =
    failureCount >= LINK_FAILURE_RATE_MIN_FAILURES && failureRate >= LINK_FAILURE_RATE_MIN_RATIO
  const streakHit = consecutive >= LINK_FAILURE_RATE_CONSECUTIVE_FAILURES

  if (!ratioHit && !streakHit) {
    return null
  }

  return {
    sampleCount,
    failureCount,
    failureRate,
    consecutiveFailures: consecutive,
    dominantCause: dominantCause(samples)
  }
}

/**
 * 写入一次结果；返回是否应 emit（同 buildId 已报过则不再 emit，直至恢复）。
 */
export function recordLinkOutcome(
  prev: LinkFailureRateLinkState | undefined,
  buildId: string,
  input: RecordLinkOutcomeInput
): RecordLinkOutcomeResult {
  const state: LinkFailureRateLinkState = prev
    ? {
        ...prev,
        samples: [...prev.samples],
        excludedByFamily: { ...prev.excludedByFamily }
      }
    : createEmptyLinkState()

  const at = input.at ?? Date.now()

  // 预期族：不进窗，只备查
  if (!input.counted && input.excludedFamily) {
    const fam = input.excludedFamily
    state.excludedByFamily[fam] = (state.excludedByFamily[fam] ?? 0) + 1
    return { state, shouldEmit: false, trigger: null }
  }

  if (!input.counted) {
    return { state, shouldEmit: false, trigger: null }
  }

  // 恢复：连续成功达阈值 → 清 reported，允许再报
  if (input.ok) {
    state.consecutiveSuccesses += 1
    state.consecutiveFailures = 0
    if (
      state.reportedForBuildId === buildId &&
      state.consecutiveSuccesses >= LINK_FAILURE_RATE_RECOVERY_SUCCESSES
    ) {
      state.reportedForBuildId = null
    }
  } else {
    state.consecutiveFailures += 1
    state.consecutiveSuccesses = 0
  }

  const sample: LinkFailureRateSample = {
    ok: input.ok,
    cause: input.ok ? null : (input.cause ?? 'unknown'),
    at,
    ...(input.httpStatus != null ? { httpStatus: input.httpStatus } : {})
  }
  state.samples.push(sample)
  while (state.samples.length > LINK_FAILURE_RATE_WINDOW_SIZE) {
    state.samples.shift()
  }

  const trigger = evaluateTrigger(state)
  if (!trigger) {
    return { state, shouldEmit: false, trigger: null }
  }

  // 仅在「本步为计入失败」时考虑 emit；成功样本即使窗内仍超阈也不报（避免恢复瞬间自激）
  if (input.ok) {
    return { state, shouldEmit: false, trigger }
  }

  // 同 buildId 已报过 → 不重复
  if (state.reportedForBuildId === buildId) {
    return { state, shouldEmit: false, trigger }
  }

  state.reportedForBuildId = buildId
  return { state, shouldEmit: true, trigger }
}
