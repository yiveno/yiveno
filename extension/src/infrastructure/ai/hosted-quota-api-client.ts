/**
 * 托管 Clue LLM 配额客户端（Background 调 Worker `GET /api/ai/hosted/quota`）。
 * 失败分类呈现 + network/timeout 指数退避（跨 SW 重启去重）。
 */

import { z } from 'zod'

import { parseWorkerErrorResponse, WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import {
  captureAccountSessionContext,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { classifyFetchFailureKind } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'
import { STORAGE_KEYS, WORKER_ROUTES } from '@yiveno/types'

/** 托管配额 GET 超时（毫秒）。 */
export const HOSTED_QUOTA_FETCH_TIMEOUT_MS = 10_000

/** 托管配额 network/timeout 退避（session；账号级，退登须清）。 */
export const HOSTED_QUOTA_BACKOFF_STORAGE_KEY = STORAGE_KEYS.HOSTED_QUOTA_BACKOFF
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
    return Boolean(chrome.storage.session)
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
 * 按共享 classifyFetchFailureKind 分类（不做 message 字符串嗅探）。
 * detail 文案保持本链路既有口径（含「请求超时（10 秒）」）。
 */
export function classifyHostedQuotaFailure(error: unknown, url: string): HostedQuotaFetchError {
  const message =
    error instanceof Error && error.message.trim() ? error.message : 'hosted_quota_fetch_failed'
  const failureKind = classifyFetchFailureKind(error)
  const detail =
    failureKind === 'timeout'
      ? `请求超时（10 秒）：${url}`
      : failureKind === 'aborted'
        ? `请求中止：${url}`
        : failureKind === 'network'
          ? `网络不可达：${url}`
          : `请求失败：${url}`
  return new HostedQuotaFetchError({
    failureKind,
    url,
    message,
    detail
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

/** 清托管配额退避（内存 + session）；账号会话清理注册表调用。 */
export async function clearHostedQuotaBackoff(): Promise<void> {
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
  await clearHostedQuotaBackoff()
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
  /** free/pro=正式账号；anonymous=匿名账号试用；trial=安装级试用令牌 */
  tier: 'free' | 'pro' | 'anonymous' | 'trial'
  used: number
  limit: number
  remaining: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  monthKey: string
  /**
   * 下个 UTC 月界 ISO；匿名/试用终身为 null。
   * 旧 Worker 可缺省——UI 须隐藏重置行，禁止客户端推导日期。
   */
  resetsAt?: string | null
  /** 匿名/试用 embedding 终身计数（正式档通常缺省） */
  embedUsed?: number
  embedLimit?: number
  embedRemaining?: number
}

function isOptionalNonNegNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value))
}

/** 缺失 / null / 可解析 ISO；其它类型或非法字面 → 拒绝整包。 */
function isOptionalResetsAt(value: unknown): boolean {
  if (value === undefined || value === null) {
    return true
  }
  if (typeof value !== 'string') {
    return false
  }
  return !Number.isNaN(Date.parse(value))
}

/** 供单测与解析共用。 */
export function isHostedQuotaSnapshot(body: unknown): body is HostedQuotaSnapshot {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const record = body as Record<string, unknown>
  const tierOk =
    record.tier === 'free' ||
    record.tier === 'pro' ||
    record.tier === 'anonymous' ||
    record.tier === 'trial'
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
    isOptionalResetsAt(record.resetsAt) &&
    isOptionalNonNegNumber(record.embedUsed) &&
    isOptionalNonNegNumber(record.embedLimit) &&
    isOptionalNonNegNumber(record.embedRemaining)
  )) {
    return false
  }
  // 匿名/试用契约：monthKey=lifetime；daily* 镜像终身（W1'）
  if ((record.tier === 'anonymous' || record.tier === 'trial') && record.monthKey !== 'lifetime') {
    return false
  }
  return true
}

/**
 * GET /api/ai/hosted/quota — 须登录 Bearer（device token 或迁移窗 access）。
 * network/timeout 失败写退避；退避窗口内同 url 直接抛错不发请求。
 */
export async function fetchHostedQuota(accessToken: string): Promise<HostedQuotaSnapshot> {
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AI_HOSTED_QUOTA}`
  const sessionCtx = await captureAccountSessionContext()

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

    // 收到任何 HTTP 响应（成功 / http 失败 / invalid_response）→ 清退避（会话仍有效时）
    if (!(await shouldDiscardStaleSessionWrite('hosted_quota_backoff_clear', sessionCtx))) {
      await clearHostedQuotaBackoff()
    }

    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = parseWorkerErrorResponse(response, body, url)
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
      if (!(await shouldDiscardStaleSessionWrite('hosted_quota_backoff', sessionCtx))) {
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
