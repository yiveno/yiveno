/**
 * 托管 Clue LLM 配额客户端（Background 调 Worker `GET /api/ai/hosted/quota`）。
 * 失败分类呈现 + network/timeout 指数退避（跨 SW 重启去重）。
 */

import { z } from 'zod'

import {
  parseWorkerErrorResponse,
  WorkerApiError,
  type WorkerApiErrorOptions
} from '@/infrastructure/ai/worker-api-error'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** 托管配额 GET 超时（毫秒）。 */
export const HOSTED_QUOTA_FETCH_TIMEOUT_MS = 10_000

const HOSTED_QUOTA_BACKOFF_STORAGE_KEY = 'yiveno:hosted_quota_backoff'
const BACKOFF_BASE_MS = 30_000
const BACKOFF_CAP_MS = 300_000

/** 配额读取失败类别（开发者日志 / 退避用）。 */
export type HostedQuotaFailureKind =
  'network' | 'timeout' | 'aborted' | 'http' | 'invalid_response' | 'unknown'

/** 托管配额读取失败（含目标 URL 与失败类别）。 */
export class HostedQuotaFetchError extends Error {
  readonly failureKind: HostedQuotaFailureKind
  readonly url: string
  readonly detail: string
  readonly status?: number

  constructor(input: {
    failureKind: HostedQuotaFailureKind
    url: string
    message: string
    detail: string
    status?: number
  }) {
    super(input.message)
    this.name = 'HostedQuotaFetchError'
    this.failureKind = input.failureKind
    this.url = input.url
    this.detail = input.detail
    if (input.status !== undefined) {
      this.status = input.status
    }
  }
}

const HostedQuotaBackoffSchema = z.object({
  url: z.string(),
  failureKind: z.enum(['network', 'timeout']),
  message: z.string(),
  detail: z.string(),
  consecutiveFailures: z.number().int().positive(),
  nextRetryAtMs: z.number()
})

type HostedQuotaBackoffState = z.infer<typeof HostedQuotaBackoffSchema>

/** 模块内存回落（chrome.storage.session 不可用或读写失败时）。 */
let memoryBackoff: HostedQuotaBackoffState | null = null

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

function isChromeSessionStorageAvailable(): boolean {
  try {
    return typeof chrome !== 'undefined' && !!chrome.storage?.session
  } catch {
    return false
  }
}

/** 指数退避毫秒：min(30_000 × 2^(n-1), 300_000)。 */
export function computeHostedQuotaBackoffMs(consecutiveFailures: number): number {
  const exponent = Math.max(0, consecutiveFailures - 1)
  return Math.min(BACKOFF_BASE_MS * 2 ** exponent, BACKOFF_CAP_MS)
}

/**
 * 按 Error.name / 类型分类失败（不做 message 字符串嗅探）。
 * detail 为开发者日志中文，含目标 url。
 */
export function classifyHostedQuotaFailure(error: unknown, url: string): HostedQuotaFetchError {
  const name = error instanceof Error ? error.name : undefined
  const message =
    error instanceof Error && error.message.trim() ? error.message : 'hosted_quota_fetch_failed'

  if (name === 'TimeoutError') {
    return new HostedQuotaFetchError({
      failureKind: 'timeout',
      url,
      message,
      detail: `请求超时（10 秒）：${url}`
    })
  }
  if (name === 'AbortError') {
    return new HostedQuotaFetchError({
      failureKind: 'aborted',
      url,
      message,
      detail: `请求中止：${url}`
    })
  }
  if (error instanceof TypeError) {
    return new HostedQuotaFetchError({
      failureKind: 'network',
      url,
      message,
      detail: `网络不可达：${url}`
    })
  }
  return new HostedQuotaFetchError({
    failureKind: 'unknown',
    url,
    message,
    detail: `请求失败：${url}`
  })
}

function rebuildErrorFromBackoff(state: HostedQuotaBackoffState): HostedQuotaFetchError {
  return new HostedQuotaFetchError({
    failureKind: state.failureKind,
    url: state.url,
    message: state.message,
    detail: state.detail
  })
}

async function readBackoffState(): Promise<HostedQuotaBackoffState | null> {
  if (isChromeSessionStorageAvailable()) {
    try {
      const stored = await readChromeStorageSession(
        HOSTED_QUOTA_BACKOFF_STORAGE_KEY,
        HostedQuotaBackoffSchema
      )
      if (stored) {
        memoryBackoff = stored
        return stored
      }
    } catch {
      // 存储失败不阻断；回落内存
    }
  }
  return memoryBackoff
}

async function writeBackoffState(state: HostedQuotaBackoffState): Promise<void> {
  memoryBackoff = state
  if (!isChromeSessionStorageAvailable()) {
    return
  }
  try {
    await writeChromeStorageSession(HOSTED_QUOTA_BACKOFF_STORAGE_KEY, state)
  } catch {
    // 存储失败不阻断配额读取
  }
}

async function clearBackoffState(): Promise<void> {
  memoryBackoff = null
  if (!isChromeSessionStorageAvailable()) {
    return
  }
  try {
    await removeChromeStorageSession(HOSTED_QUOTA_BACKOFF_STORAGE_KEY)
  } catch {
    // 清除失败忽略
  }
}

/** 单测用：清内存与 session 退避键。 */
export async function resetHostedQuotaBackoffForTests(): Promise<void> {
  await clearBackoffState()
}

function enrichWorkerApiErrorDetail(error: WorkerApiError, url: string): WorkerApiError {
  const detail = error.detail ? `${error.detail}；${url}` : `HTTP ${error.status ?? 0}：${url}`
  const options: WorkerApiErrorOptions = { detail }
  if (error.status !== undefined) options.status = error.status
  if (error.cause !== undefined) options.cause = error.cause
  if (error.reason !== undefined) options.reason = error.reason
  if (error.requestId !== undefined) options.requestId = error.requestId
  if (error.tier !== undefined) options.tier = error.tier
  if (error.used !== undefined) options.used = error.used
  if (error.limit !== undefined) options.limit = error.limit
  if (error.remaining !== undefined) options.remaining = error.remaining
  if (error.dailyUsed !== undefined) options.dailyUsed = error.dailyUsed
  if (error.dailyLimit !== undefined) options.dailyLimit = error.dailyLimit
  if (error.dailyRemaining !== undefined) options.dailyRemaining = error.dailyRemaining
  return new WorkerApiError(error.code, options)
}

function flowFailData(
  url: string,
  failureKind: HostedQuotaFailureKind,
  status?: number
): Record<string, unknown> {
  return {
    url,
    failureKind,
    ...(status !== undefined ? { status } : {})
  }
}

/** 与 Worker `handleHostedQuota` 响应对齐。 */
export type HostedQuotaSnapshot = {
  model: string
  tier: 'free' | 'pro' | 'anonymous'
  used: number
  limit: number
  remaining: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  monthKey: string
  /** 匿名试用 embedding 终身计数（正式档通常缺省） */
  embedUsed?: number
  embedLimit?: number
  embedRemaining?: number
}

function isOptionalNonNegNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value))
}

/** 供单测与解析共用。 */
export function isHostedQuotaSnapshot(body: unknown): body is HostedQuotaSnapshot {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const record = body as Record<string, unknown>
  const tierOk = record.tier === 'free' || record.tier === 'pro' || record.tier === 'anonymous'
  if (!(
    typeof record.model === 'string' &&
    tierOk &&
    typeof record.used === 'number' &&
    typeof record.limit === 'number' &&
    typeof record.remaining === 'number' &&
    typeof record.dailyUsed === 'number' &&
    typeof record.dailyLimit === 'number' &&
    typeof record.dailyRemaining === 'number' &&
    typeof record.monthKey === 'string' &&
    isOptionalNonNegNumber(record.embedUsed) &&
    isOptionalNonNegNumber(record.embedLimit) &&
    isOptionalNonNegNumber(record.embedRemaining)
  )) {
    return false
  }
  // 匿名契约：monthKey=lifetime；daily* 镜像终身（W1'）
  if (record.tier === 'anonymous' && record.monthKey !== 'lifetime') {
    return false
  }
  return true
}

/**
 * GET /api/ai/hosted/quota — 须登录 Bearer（device token 或迁移窗 access）。
 * network/timeout 失败写退避；退避窗口内同 url 直接抛错不发请求。
 */
export async function fetchHostedQuota(accessToken: string): Promise<HostedQuotaSnapshot> {
  const url = `${getApiBaseUrl()}/api/ai/hosted/quota`

  const existingBackoff = await readBackoffState()
  if (
    existingBackoff &&
    existingBackoff.url === url &&
    Date.now() < existingBackoff.nextRetryAtMs
  ) {
    // 退避窗口内：不发请求、不记 flowStart/flowFail
    throw rebuildErrorFromBackoff(existingBackoff)
  }

  const startedAt = flowStart('ClueLlm', '读取托管配额')
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(HOSTED_QUOTA_FETCH_TIMEOUT_MS)
    })

    // 收到任何 HTTP 响应（成功 / http 失败 / invalid_response）→ 清退避
    await clearBackoffState()

    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const parsed = parseWorkerErrorResponse(response, body)
      const error = enrichWorkerApiErrorDetail(parsed, url)
      flowFail(
        'ClueLlm',
        '读取托管配额',
        startedAt,
        error,
        flowFailData(url, 'http', response.status)
      )
      throw error
    }
    if (!isHostedQuotaSnapshot(body)) {
      const error = new HostedQuotaFetchError({
        failureKind: 'invalid_response',
        url,
        message: 'invalid_hosted_quota_response',
        detail: `响应格式异常：${url}（HTTP ${response.status}）`,
        status: response.status
      })
      flowFail(
        'ClueLlm',
        '读取托管配额',
        startedAt,
        error,
        flowFailData(url, 'invalid_response', response.status)
      )
      throw error
    }
    flowOk('ClueLlm', '读取托管配额', startedAt, {
      tier: body.tier,
      used: body.used,
      limit: body.limit,
      dailyUsed: body.dailyUsed,
      dailyLimit: body.dailyLimit,
      ...(body.embedRemaining !== undefined ? { embedRemaining: body.embedRemaining } : {})
    })
    return body
  } catch (error) {
    // http / invalid_response 已在上方记过 flowFail
    if (error instanceof WorkerApiError) {
      throw error
    }
    if (error instanceof HostedQuotaFetchError && error.failureKind === 'invalid_response') {
      throw error
    }

    const classified =
      error instanceof HostedQuotaFetchError ? error : classifyHostedQuotaFailure(error, url)

    if (classified.failureKind === 'network' || classified.failureKind === 'timeout') {
      const previous = await readBackoffState()
      const consecutiveFailures =
        previous && previous.url === url ? previous.consecutiveFailures + 1 : 1
      await writeBackoffState({
        url,
        failureKind: classified.failureKind,
        message: classified.message,
        detail: classified.detail,
        consecutiveFailures,
        nextRetryAtMs: Date.now() + computeHostedQuotaBackoffMs(consecutiveFailures)
      })
    }
    // aborted / unknown：不写不清退避状态

    flowFail(
      'ClueLlm',
      '读取托管配额',
      startedAt,
      classified,
      flowFailData(url, classified.failureKind, classified.status)
    )
    throw classified
  }
}
