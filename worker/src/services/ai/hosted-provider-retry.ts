/**
 * hosted/complete 对可重试上游错误自动重试至多 1 次（deadline 制）。
 * 放在 Worker 层：扩展 client 不感知；配额仍 peek-then-commit（成功才扣）。
 */

import type { AiChatCompleteResult } from './ai-chat-provider'
import { AiProviderError, type AiProviderErrorKind } from './ai-provider-error'
import {
  HOSTED_PROVIDER_MAX_ATTEMPTS,
  HOSTED_RETRY_AFTER_CAP_MS,
  HOSTED_RETRY_BACKOFF_BASE_MS,
  HOSTED_RETRY_BACKOFF_JITTER_MS,
  HOSTED_RETRY_MIN_REMAINING_MS,
  HOSTED_WORKER_DEADLINE_MS,
  clampHostedRetryDelayMs,
  resolveHostedRemainingMs
} from './hosted-provider-budget'
import { info as logInfo } from '../../utils/logger'

/** 可自动重试的上游 kind（429 分钟限流 / 5xx / 网络瞬断 / 上游超时）。 */
const RETRYABLE_KINDS = new Set<AiProviderErrorKind>([
  'rate_limit_minute',
  'upstream_5xx',
  'timeout',
  'network'
])

/**
 * 是否允许对本 kind 再打一次上游（仍须过剩余预算时间门）。
 * 401/403/400/厂商日配额耗尽/校验类绝不重试。
 * timeout 仍属可重试 kind，但挂满 deadline 后剩余通常 ≤ 时间门 → 自然不重试。
 */
export function isRetryableAiProviderKind(kind: AiProviderErrorKind): boolean {
  return RETRYABLE_KINDS.has(kind)
}

/**
 * 计算重试前等待：优先 Retry-After（有上限），否则 base+抖动。
 * 调用方须再用 clampHostedRetryDelayMs 钳到剩余预算。
 */
export function resolveHostedRetryDelayMs(
  err: AiProviderError,
  random: () => number = Math.random
): number {
  if (err.retryAfterMs !== undefined && Number.isFinite(err.retryAfterMs)) {
    return Math.min(Math.max(0, Math.floor(err.retryAfterMs)), HOSTED_RETRY_AFTER_CAP_MS)
  }
  const jitter = Math.floor(Math.max(0, random()) * HOSTED_RETRY_BACKOFF_JITTER_MS)
  return HOSTED_RETRY_BACKOFF_BASE_MS + jitter
}

/** 单次上游调用：入参为本次 attempt 的 Abort 超时（= deadline 剩余）。 */
export type HostedCompleteOnce = (attemptTimeoutMs: number) => Promise<AiChatCompleteResult>

export type HostedProviderRetryDeps = {
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  random?: () => number
  /** 可注入时钟（单测用；默认 Date.now） */
  nowMs?: () => number
  /**
   * 绝对截止时刻（ms，与 nowMs 同轴）。
   * 由 handler 传入 startedAt+HOSTED_WORKER_DEADLINE_MS，含鉴权/校验/Pro/peek 前置。
   * 缺省则 nowMs()+deadlineMs（兼容旧测）。
   */
  deadlineAt?: number
  /** 覆盖总时长（仅当未传 deadlineAt；默认 HOSTED_WORKER_DEADLINE_MS） */
  deadlineMs?: number
  /** IncomingRequest.signal：abort 后不再二次上游 */
  signal?: AbortSignal
  /** 观测：第几次 attempt（1-based）与本次超时 */
  onAttempt?: (attempt: number, attemptTimeoutMs: number) => void
}

function clientAbortedError(): AiProviderError {
  return new AiProviderError({
    kind: 'timeout',
    providerId: 'hosted-retry',
    causeMessage: 'hosted_complete_client_aborted'
  })
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw clientAbortedError()
  }
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return
  throwIfAborted(signal)
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(clientAbortedError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 执行 complete；retryable 且剩余预算充足则退避后至多再试 1 次。
 * 每次 attempt 超时 = 当时 deadline 剩余；client abort 立即退出且不扣配额（调用方未 commit）。
 */
export async function completeWithHostedRetry(
  completeOnce: HostedCompleteOnce,
  meta: { taskKind: string; model: string; subjectId: string; isTrial?: boolean },
  deps: HostedProviderRetryDeps = {}
): Promise<AiChatCompleteResult> {
  const sleep = deps.sleep ?? defaultSleep
  const random = deps.random ?? Math.random
  const nowMs = deps.nowMs ?? Date.now
  const deadlineAt = deps.deadlineAt ?? nowMs() + (deps.deadlineMs ?? HOSTED_WORKER_DEADLINE_MS)
  const signal = deps.signal
  let lastError: AiProviderError | undefined

  for (let attempt = 1; attempt <= HOSTED_PROVIDER_MAX_ATTEMPTS; attempt += 1) {
    throwIfAborted(signal)
    const attemptTimeoutMs = resolveHostedRemainingMs(deadlineAt, nowMs())
    if (attemptTimeoutMs <= 0) {
      throw (
        lastError ??
        new AiProviderError({
          kind: 'timeout',
          providerId: 'hosted-retry',
          causeMessage: 'hosted_complete_deadline_exhausted'
        })
      )
    }
    deps.onAttempt?.(attempt, attemptTimeoutMs)
    try {
      return await completeOnce(attemptTimeoutMs)
    } catch (err) {
      if (!(err instanceof AiProviderError)) {
        throw err
      }
      lastError = err
      if (attempt >= HOSTED_PROVIDER_MAX_ATTEMPTS || !isRetryableAiProviderKind(err.kind)) {
        throw err
      }

      throwIfAborted(signal)

      const remainingMs = resolveHostedRemainingMs(deadlineAt, nowMs())
      // 时间门：剩余不足则不重试（timeout 挂满后通常走此分支）
      if (remainingMs <= HOSTED_RETRY_MIN_REMAINING_MS) {
        throw err
      }

      const rawDelay = resolveHostedRetryDelayMs(err, random)
      const delayMs = clampHostedRetryDelayMs(rawDelay, remainingMs)
      if (delayMs === null) {
        throw err
      }

      logInfo('hosted_complete_retry', {
        taskKind: meta.taskKind,
        model: meta.model,
        ...(meta.isTrial
          ? { installId: meta.subjectId, isTrial: true }
          : { userId: meta.subjectId }),
        attempt,
        nextAttempt: attempt + 1,
        kind: err.kind,
        status: err.status ?? null,
        vendorCode: err.vendorCode ?? null,
        retryable: true,
        delayMs,
        remainingMs,
        attemptTimeoutMs
        // 不含 prompt / key / 用户正文
      })
      await sleep(delayMs, signal)
    }
  }

  throw (
    lastError ??
    new AiProviderError({
      kind: 'unknown',
      providerId: 'hosted-retry',
      causeMessage: 'hosted_complete_retry_exhausted'
    })
  )
}

/** 从 AiProviderError 抽出可对外/可记日志的结构化失败字段（无 secret）。 */
export function toHostedCompleteFailureFields(err: unknown): {
  failureKind: AiProviderErrorKind
  retryable: boolean
  providerStatus?: number
  vendorCode?: string
} {
  if (err instanceof AiProviderError) {
    return {
      failureKind: err.kind,
      retryable: isRetryableAiProviderKind(err.kind),
      ...(err.status !== undefined ? { providerStatus: err.status } : {}),
      ...(err.vendorCode !== undefined ? { vendorCode: err.vendorCode } : {})
    }
  }
  return { failureKind: 'unknown', retryable: false }
}
