/**
 * 托管线索理解：经 WORKER_ROUTES.AI_HOSTED_COMPLETE（Bearer；Free/Pro 月+日配额）。
 * 失败抛 `HostedCompleteError`（带 kind），供 UI 诚实归因；日志文案保持原口径。
 */

import { combineAbortSignals } from '@/core/recall/sane/combine-abort-signals'
import { resolveClientMaxTokensForTask } from '@/core/recall/understand/ai-chat-task-kind'
import { CLUE_LLM_COMPLETE_TIMEOUT_MS } from '@/core/recall/understand/clue-llm-timeout'
import {
  classifyClueLlmFailure,
  HostedCompleteError,
  type ClueLlmFailureQuotaSnapshot
} from '@/core/recall/understand/clue-llm-failure-kind'
import {
  parseLlmChatUsage,
  type LlmChatDetailedResult
} from '@/core/recall/understand/llm-chat-usage'
import type {
  LlmChatCompleter,
  LlmChatCompleterDetailed
} from '@/core/recall/understand/parse-recall-clue-with-llm'
import type { LlmChatCompleteOptions } from '@/core/recall/understand/ai-chat-task-kind'
import { getSessionEpoch } from '@/core/identity/session-epoch'
import { scheduleHostedQuotaActionBackfill } from '@/infrastructure/data-service/schedule-hosted-quota-backfill'
import {
  reportLinkFailure,
  reportLinkSuccess
} from '@/infrastructure/dev-hooks/report-link-outcome'
import { classifyFetchFailureKind } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

export interface HostedCompleteApiResponse {
  text?: string
  error?: string
  /** 503 subscription_status_failed 等：可归因子码（timeout / not_configured / PostgREST…）。 */
  reasonCode?: string
  model?: string
  provider?: string
  taskKind?: string
  tokensUsed?: number
  promptTokens?: number
  completionTokens?: number
  /** 429 路径：free | pro | anonymous（匿名试用终身档分流）。 */
  tier?: string
  /** 500 hosted_complete_failed：Worker 真实失败类（timeout / upstream_5xx…）。 */
  failureKind?: string
  /** 500：Worker 是否判定可重试（观测；扩展不自行重试）。 */
  retryable?: boolean
  /** 500：上游 HTTP status。 */
  providerStatus?: number
  /** 500：厂商错误码。 */
  vendorCode?: string
  /** 500：Worker 侧逻辑请求耗时。 */
  latencyMs?: number
  /** 成功路径偶发嵌套配额；429 失败路径 Worker 用顶层 used/limit/daily*。 */
  quota?: {
    used?: number
    limit?: number
    remaining?: number
    dailyUsed?: number
    dailyLimit?: number
  }
  used?: number
  limit?: number
  dailyUsed?: number
  dailyLimit?: number
}

function resolveApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '')
  }
  return 'http://localhost:8787'
}

/** 从 Worker 429 响应抽取配额快照；缺字段则不返回（UI 退回无数字文案）。 */
function readQuotaSnapshot(
  payload: HostedCompleteApiResponse
): ClueLlmFailureQuotaSnapshot | undefined {
  const used = payload.used ?? payload.quota?.used
  const limit = payload.limit ?? payload.quota?.limit
  const dailyUsed = payload.dailyUsed ?? payload.quota?.dailyUsed
  const dailyLimit = payload.dailyLimit ?? payload.quota?.dailyLimit
  if (
    typeof used !== 'number' ||
    typeof limit !== 'number' ||
    typeof dailyUsed !== 'number' ||
    typeof dailyLimit !== 'number'
  ) {
    return undefined
  }
  return { used, limit, dailyUsed, dailyLimit }
}

async function requestHostedCompleteDetailed(
  url: string,
  accessTokenProvider: () => Promise<string | null>,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: LlmChatCompleteOptions
): Promise<LlmChatDetailedResult> {
  const accessToken = await accessTokenProvider()
  if (!accessToken) {
    const authErr = new HostedCompleteError('auth', 'hosted_missing_auth')
    if (import.meta.env.DEV) {
      reportLinkFailure('hosted-understand', authErr)
    }
    throw authErr
  }

  const taskKind = options.taskKind
  const maxTokens = resolveClientMaxTokensForTask(taskKind)
  const epochAtStart = getSessionEpoch()
  logger.info('ClueLlm', '托管请求开始', {
    url,
    taskKind,
    messageCount: messages.length,
    maxTokens
  })
  const startedAt = Date.now()
  const signal =
    combineAbortSignals([AbortSignal.timeout(CLUE_LLM_COMPLETE_TIMEOUT_MS), options.signal]) ??
    AbortSignal.timeout(CLUE_LLM_COMPLETE_TIMEOUT_MS)

  let response: Response
  let payload: HostedCompleteApiResponse
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        messages,
        maxTokens,
        temperature: options.temperature ?? 0,
        taskKind
      }),
      signal
    })
    // fetch 已回但 signal 已 abort：禁止继续读 body（否则挂起会被吞）
    if (signal.aborted) {
      throw signal.reason instanceof Error
        ? signal.reason
        : new DOMException('The operation was aborted', 'AbortError')
    }
    // response.json 纳入同一 Abort 覆盖：body 挂起时超时/主动截断须分类，禁止 .catch 吞掉
    try {
      payload = (await Promise.race([
        response.json() as Promise<HostedCompleteApiResponse>,
        new Promise<never>((_resolve, reject) => {
          const onAbort = (): void => {
            reject(
              signal.reason instanceof Error
                ? signal.reason
                : new DOMException('The operation was aborted', 'AbortError')
            )
          }
          if (signal.aborted) {
            onAbort()
            return
          }
          signal.addEventListener('abort', onAbort, { once: true })
        })
      ])) as HostedCompleteApiResponse
    } catch (jsonError) {
      const jsonKind = classifyFetchFailureKind(jsonError)
      if (jsonKind === 'timeout' || jsonKind === 'aborted') {
        throw jsonError
      }
      payload = {}
    }
  } catch (error) {
    const durationMs = Date.now() - startedAt
    const failureKind = classifyFetchFailureKind(error)
    if (failureKind === 'timeout') {
      logger.warn('ClueLlm', '托管请求超时，将降级规则理解', {
        url,
        taskKind,
        durationMs,
        timeoutMs: CLUE_LLM_COMPLETE_TIMEOUT_MS,
        outcome: 'timeout',
        failureKind: 'timeout'
      })
      const timeoutErr = new HostedCompleteError('timeout', 'hosted_complete_timeout')
      if (import.meta.env.DEV) {
        reportLinkFailure('hosted-understand', timeoutErr)
      }
      throw timeoutErr
    }
    if (failureKind === 'aborted') {
      // 调用方主动 abort（SANE / adjudicate）：探针 aborted 预期族；业务仍 timeout 降级
      logger.warn('ClueLlm', '托管请求被主动中止，将降级规则理解', {
        url,
        taskKind,
        durationMs,
        outcome: 'aborted',
        failureKind: 'aborted'
      })
      const abortedErr = new HostedCompleteError('timeout', 'hosted_complete_aborted', {
        probeCause: 'aborted'
      })
      if (import.meta.env.DEV) {
        reportLinkFailure('hosted-understand', abortedErr)
      }
      throw abortedErr
    }
    logger.error('ClueLlm', '托管请求网络失败', {
      url,
      taskKind,
      durationMs,
      outcome: 'network_error',
      failureKind: 'network',
      error: error instanceof Error ? error.message : String(error)
    })
    // 网络失败显式标 network；不经 classify 猜（无 status 时 classify 只给 unknown）
    const networkErr = new HostedCompleteError(
      'network',
      error instanceof Error ? error.message : 'hosted_complete_network'
    )
    if (import.meta.env.DEV) {
      reportLinkFailure('hosted-understand', networkErr)
    }
    throw networkErr
  }

  if (!response.ok) {
    const workerError = typeof payload.error === 'string' ? payload.error : undefined
    const reasonCode = typeof payload.reasonCode === 'string' ? payload.reasonCode : undefined
    const tier = typeof payload.tier === 'string' ? payload.tier : undefined
    const workerFailureKind =
      typeof payload.failureKind === 'string' ? payload.failureKind : undefined
    const kind = classifyClueLlmFailure({
      status: response.status,
      ...(workerError !== undefined ? { workerError } : {}),
      ...(tier !== undefined ? { tier } : {}),
      ...(workerFailureKind !== undefined ? { workerFailureKind } : {})
    })
    const providerStatus =
      typeof payload.providerStatus === 'number' ? payload.providerStatus : undefined
    const vendorCode = typeof payload.vendorCode === 'string' ? payload.vendorCode : undefined
    const retryable = typeof payload.retryable === 'boolean' ? payload.retryable : undefined
    const workerLatencyMs = typeof payload.latencyMs === 'number' ? payload.latencyMs : undefined
    // 试用令牌 401：探针仍 auth；UI tip 走 authSurface=trial（禁「重新登录」）
    const authSurface =
      kind === 'auth' && accessToken.startsWith('ytt_') ? ('trial' as const) : undefined
    logger.warn('ClueLlm', '托管请求非 2xx', {
      url,
      taskKind,
      status: response.status,
      durationMs: Date.now() - startedAt,
      error: payload.error ?? response.statusText,
      ...(reasonCode !== undefined ? { reasonCode } : {}),
      ...(tier !== undefined ? { tier } : {}),
      ...(workerFailureKind !== undefined ? { workerFailureKind } : {}),
      ...(providerStatus !== undefined ? { providerStatus } : {}),
      ...(vendorCode !== undefined ? { vendorCode } : {}),
      ...(retryable !== undefined ? { retryable } : {}),
      ...(workerLatencyMs !== undefined ? { workerLatencyMs } : {}),
      ...(authSurface !== undefined ? { authSurface } : {}),
      outcome:
        response.status === 429
          ? 'quota'
          : kind === 'timeout'
            ? 'timeout'
            : kind === 'network'
              ? 'network_error'
              : kind === 'provider_error'
                ? 'provider_error'
                : 'http_error',
      failureKind: kind
    })
    // 配额耗尽：信封立即校准；未扣配额的其它失败不回填假值
    if (response.status === 429) {
      scheduleHostedQuotaActionBackfill(payload, epochAtStart)
    }
    const quota =
      kind === 'quota_monthly' || kind === 'quota_daily' || kind === 'anonymous_quota_exhausted'
        ? readQuotaSnapshot(payload)
        : undefined
    const httpErr = new HostedCompleteError(
      kind,
      workerError || response.statusText || 'hosted_complete_failed',
      {
        status: response.status,
        ...(quota ? { quota } : {}),
        ...(providerStatus !== undefined ? { providerStatus } : {}),
        ...(vendorCode !== undefined ? { vendorCode } : {}),
        ...(retryable !== undefined ? { retryable } : {}),
        ...(workerFailureKind !== undefined ? { workerFailureKind } : {}),
        ...(workerLatencyMs !== undefined ? { latencyMs: workerLatencyMs } : {}),
        ...(reasonCode !== undefined ? { reasonCode } : {}),
        ...(authSurface !== undefined ? { authSurface } : {})
      }
    )
    if (import.meta.env.DEV) {
      reportLinkFailure('hosted-understand', httpErr)
    }
    throw httpErr
  }
  // 成功已扣：顺路校准；字段不全时服务保留旧快照
  scheduleHostedQuotaActionBackfill(payload, epochAtStart)
  const text = payload.text?.trim()
  if (!text) {
    logger.warn('ClueLlm', '托管响应无 text', {
      url,
      taskKind,
      status: response.status,
      durationMs: Date.now() - startedAt,
      model: payload.model,
      failureKind: 'invalid_response'
    })
    const emptyErr = new HostedCompleteError('empty_response', 'hosted_complete_empty', {
      status: response.status
    })
    if (import.meta.env.DEV) {
      reportLinkFailure('hosted-understand', emptyErr)
    }
    throw emptyErr
  }

  const usage = parseLlmChatUsage(payload)
  logger.info('ClueLlm', '托管请求成功', {
    url,
    taskKind,
    status: response.status,
    durationMs: Date.now() - startedAt,
    model: payload.model,
    provider: payload.provider,
    tokensUsed: payload.tokensUsed,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    quota: payload.quota,
    textLength: text.length,
    outcome: 'ok'
  })
  if (import.meta.env.DEV) {
    reportLinkSuccess('hosted-understand')
  }
  return {
    text,
    usage,
    ...(payload.model !== undefined ? { model: payload.model } : {})
  }
}

/**
 * 创建打托管补全的 completer（登录 Free/Pro；配额用尽抛错，上层降级规则）。
 * accessTokenProvider 每次请求取最新 Bearer（避免过期）。
 * 请求体带 taskKind，供服务端观测与模型路由。
 */
export function createHostedClueUnderstandApiCompleter(
  accessTokenProvider: () => Promise<string | null>,
  apiBaseUrl: string = resolveApiBaseUrl()
): LlmChatCompleter {
  const base = apiBaseUrl.replace(/\/$/, '')
  const url = `${base}${WORKER_ROUTES.AI_HOSTED_COMPLETE}`
  return async (messages, options) => {
    const detailed = await requestHostedCompleteDetailed(
      url,
      accessTokenProvider,
      messages,
      options
    )
    return detailed.text
  }
}

/** 托管 detailed 入口：透传 Worker 拆分的 prompt/completion token。 */
export function createHostedClueUnderstandApiCompleterDetailed(
  accessTokenProvider: () => Promise<string | null>,
  apiBaseUrl: string = resolveApiBaseUrl()
): LlmChatCompleterDetailed {
  const base = apiBaseUrl.replace(/\/$/, '')
  const url = `${base}${WORKER_ROUTES.AI_HOSTED_COMPLETE}`
  return (messages, options) =>
    requestHostedCompleteDetailed(url, accessTokenProvider, messages, options)
}
