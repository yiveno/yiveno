/**
 * hosted/complete 对可重试上游错误自动重试至多 1 次。
 * 放在 Worker 层：扩展 client 不感知；配额仍 peek-then-commit（成功才扣）。
 */

import type { AiChatCompleteResult } from './ai-chat-provider'
import { AiProviderError, type AiProviderErrorKind } from './ai-provider-error'
import {
  HOSTED_PROVIDER_MAX_ATTEMPTS,
  HOSTED_RETRY_AFTER_CAP_MS,
  HOSTED_RETRY_BACKOFF_BASE_MS,
  HOSTED_RETRY_BACKOFF_JITTER_MS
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
 * 是否允许对本 kind 再打一次上游。
 * 401/403/400/厂商日配额耗尽/校验类绝不重试。
 */
export function isRetryableAiProviderKind(kind: AiProviderErrorKind): boolean {
  return RETRYABLE_KINDS.has(kind)
}

/**
 * 计算重试前等待：优先 Retry-After（有上限），否则 base+抖动。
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

export type HostedProviderRetryDeps = {
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  /** 观测：第几次 attempt（1-based）开始 */
  onAttempt?: (attempt: number) => void
}

async function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return
  await new Promise<void>(resolve => {
    setTimeout(resolve, ms)
  })
}

/**
 * 执行 complete；retryable 失败则退避后至多再试 1 次。
 * 非 AiProviderError 或不可重试 → 原样抛出。
 */
export async function completeWithHostedRetry(
  completeOnce: () => Promise<AiChatCompleteResult>,
  meta: { taskKind: string; model: string; subjectId: string; isTrial?: boolean },
  deps: HostedProviderRetryDeps = {}
): Promise<AiChatCompleteResult> {
  const sleep = deps.sleep ?? defaultSleep
  const random = deps.random ?? Math.random
  let lastError: AiProviderError | undefined

  for (let attempt = 1; attempt <= HOSTED_PROVIDER_MAX_ATTEMPTS; attempt += 1) {
    deps.onAttempt?.(attempt)
    try {
      return await completeOnce()
    } catch (err) {
      if (!(err instanceof AiProviderError)) {
        throw err
      }
      lastError = err
      const canRetry = attempt < HOSTED_PROVIDER_MAX_ATTEMPTS && isRetryableAiProviderKind(err.kind)
      if (!canRetry) {
        throw err
      }
      const delayMs = resolveHostedRetryDelayMs(err, random)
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
        delayMs
        // 不含 prompt / key / 用户正文
      })
      await sleep(delayMs)
    }
  }

  // 理论不可达：循环内必 return 或 throw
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
