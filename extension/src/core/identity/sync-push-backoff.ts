/**
 * 增量 push 瞬时失败指数退避（持久化在 syncPrefs.pushBackoff）。
 * 5xx / 网络 / 超时：不进死信；闹钟与兜底触发须尊重 nextRetryAt。
 */

import { z } from 'zod'

/** 退避状态。 */
export const PushBackoffStateSchema = z.object({
  /** 下次允许发网络的时间（ISO） */
  nextRetryAt: z.string().datetime(),
  /** 连续瞬时失败次数（成功清零） */
  attemptCount: z.number().int().nonnegative(),
  /** 最近一次瞬时失败码（开发者可观测） */
  lastErrorCode: z.string().optional()
})

export type PushBackoffState = z.infer<typeof PushBackoffStateSchema>

/**
 * 退避基数 60s；上限 1h（封顶，避免永不开机）。
 * 理由：积压批整批 5xx 时避免原样高频刷；仍短于 15min 闹钟，到期后闹钟可推进。
 */
export const MEMORY_SYNC_PUSH_BACKOFF_BASE_MS = 60_000 as const
export const MEMORY_SYNC_PUSH_BACKOFF_MAX_MS = 60 * 60 * 1000

/** 计算下一次退避毫秒：min(max, base * 2^attempt)，attempt 从 0 起。 */
export function computePushBackoffDelayMs(attemptCount: number): number {
  const safeAttempt = Math.max(0, Math.floor(attemptCount))
  const raw = MEMORY_SYNC_PUSH_BACKOFF_BASE_MS * 2 ** safeAttempt
  return Math.min(MEMORY_SYNC_PUSH_BACKOFF_MAX_MS, raw)
}

/** 由当前失败构造下一版退避（支持服务端 Retry-After，否则按 attempt 指数退避）。 */
export function buildNextPushBackoff(input: {
  previous: PushBackoffState | undefined
  nowMs: number
  lastErrorCode?: string
  /** 服务端 Retry-After（毫秒）；存在且 > 0 时按 [1s, max] 钳位替代指数基数 */
  retryAfterMs?: number
}): PushBackoffState {
  const nextAttempt = (input.previous?.attemptCount ?? 0) + 1
  const delayMs =
    typeof input.retryAfterMs === 'number' &&
    Number.isFinite(input.retryAfterMs) &&
    input.retryAfterMs > 0
      ? Math.min(MEMORY_SYNC_PUSH_BACKOFF_MAX_MS, Math.max(1_000, Math.floor(input.retryAfterMs)))
      : computePushBackoffDelayMs(nextAttempt - 1)
  return {
    nextRetryAt: new Date(input.nowMs + delayMs).toISOString(),
    attemptCount: nextAttempt,
    ...(input.lastErrorCode ? { lastErrorCode: input.lastErrorCode } : {})
  }
}

/** 当前是否仍在退避窗内（须跳过网络）。 */
export function isPushBackoffActive(backoff: PushBackoffState | undefined, nowMs: number): boolean {
  if (!backoff?.nextRetryAt) {
    return false
  }
  const nextMs = Date.parse(backoff.nextRetryAt)
  if (!Number.isFinite(nextMs)) {
    return false
  }
  return nowMs < nextMs
}
