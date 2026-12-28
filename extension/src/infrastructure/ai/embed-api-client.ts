/**
 * Worker embedding API 客户端（仅 Background；须登录 Bearer；Worker 日配额分档）。
 *
 * **A2 缓存（2026-10-07 · ADR-007 权衡）：**
 * - 同 accessToken + 同文本指纹在 5min 内复用结果，省一次 Worker embed 网络 IO。
 * - 容量：64 条 LRU；键 = (accessToken 末 16 字符, 文本归一化)。
 * - 内存上限：64 × 1024 floats × 4B ≈ 256KB；可忽略。
 * - 主要受益：Omnibox 每键触发；Side Panel 多轮 + 改 clue 也受益。
 * - 不缓存失败；超时剔除避免雪崩。
 */

import { getSessionEpoch } from '@/core/identity/session-epoch'
import { combineAbortSignals } from '@/core/recall/sane/combine-abort-signals'
import { isTransientEmbedError } from '@/infrastructure/ai/embed-transient-circuit-breaker'
import { parseWorkerErrorResponse, WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { scheduleHostedQuotaActionBackfill } from '@/infrastructure/data-service/schedule-hosted-quota-backfill'
import {
  reportLinkFailure,
  reportLinkSuccess
} from '@/infrastructure/dev-hooks/report-link-outcome'
import {
  classifyFetchFailure,
  FetchFailureError,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart, formatFlowError } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

/** 与 Worker `EMBEDDING_MODEL` 对齐。 */
export const WORKER_EMBEDDING_MODEL = '@cf/baai/bge-m3'

/** Worker embed fetch 硬超时（ms）；超时归类为 timeout，避免网络假死挂死 Recall。 */
export const WORKER_EMBED_FETCH_TIMEOUT_MS = 10_000

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

export interface EmbedApiResult {
  model: string
  dim: number
  embeddings: number[][]
}

type EmbedApiEnvelope = {
  success: true
  data: EmbedApiResult
}

function isEmbedApiEnvelope(body: unknown): body is EmbedApiEnvelope {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  if (!('success' in body) || (body as { success: unknown }).success !== true) {
    return false
  }
  if (!('data' in body)) {
    return false
  }
  const data = (body as { data: unknown }).data
  if (typeof data !== 'object' || data === null) {
    return false
  }
  const record = data as Record<string, unknown>
  return (
    typeof record.model === 'string' &&
    typeof record.dim === 'number' &&
    Array.isArray(record.embeddings)
  )
}

/**
 * 200 成功路径：仅顶层存在完整 hosted quota 且 tier=trial、monthKey 为字符串时回填。
 * 正式账号 embed 的顶层 used/limit 或 data.quota 日配额不触发。
 */
function shouldBackfillHostedQuotaOnEmbedOk(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const record = body as Record<string, unknown>
  const quota = record.quota
  if (typeof quota !== 'object' || quota === null) {
    return false
  }
  const q = quota as Record<string, unknown>
  return q.tier === 'trial' && typeof q.monthKey === 'string'
}

/**
 * 429 路径：仅顶层 tier=trial 时回填；正式账号顶层 used/limit 不触发。
 */
function shouldBackfillHostedQuotaOnEmbed429(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  return (body as Record<string, unknown>).tier === 'trial'
}

/** A2：缓存 TTL（5min）。超出后视同失效。 */
const EMBED_CACHE_TTL_MS = 5 * 60 * 1000

/** A2：缓存容量上限（LRU 简单实现）。 */
const EMBED_CACHE_MAX_ENTRIES = 64

/** A2：单条缓存 = { 文本指纹 → { vector, expiresAt, lastAccessAt } } */
interface EmbedCacheEntry {
  vector: number[]
  expiresAt: number
  lastAccessAt: number
}

/** A2：按 accessToken 后 16 字符隔离缓存。token 切换时自动失效。 */
const embedCacheByToken = new Map<string, Map<string, EmbedCacheEntry>>()

/** A2：取 token 后 16 字符的快速 fingerprint（避免长期持有 token 字符串）。 */
function tokenKey(token: string): string {
  return token.length > 16 ? token.slice(-16) : token
}

/** A2：缓存命中则更新 LRU 顺序。 */
function getCachedEmbedding(tokenFingerprint: string, normalizedText: string): number[] | null {
  const tokenMap = embedCacheByToken.get(tokenFingerprint)
  if (!tokenMap) {
    return null
  }
  const entry = tokenMap.get(normalizedText)
  if (!entry) {
    return null
  }
  if (entry.expiresAt < Date.now()) {
    tokenMap.delete(normalizedText)
    return null
  }
  entry.lastAccessAt = Date.now()
  // LRU：删除后重插，让 Map 顺序反映最近使用
  tokenMap.delete(normalizedText)
  tokenMap.set(normalizedText, entry)
  return entry.vector
}

/** A2：写入缓存；超过容量上限时按 LRU 淘汰最久未访问条目。 */
function setCachedEmbedding(
  tokenFingerprint: string,
  normalizedText: string,
  vector: number[]
): void {
  let tokenMap = embedCacheByToken.get(tokenFingerprint)
  if (!tokenMap) {
    tokenMap = new Map()
    embedCacheByToken.set(tokenFingerprint, tokenMap)
  }
  // 容量控制：先删旧条目再写新条目
  if (tokenMap.size >= EMBED_CACHE_MAX_ENTRIES) {
    const oldest = tokenMap.keys().next().value
    if (oldest !== undefined) {
      tokenMap.delete(oldest)
    }
  }
  tokenMap.set(normalizedText, {
    vector,
    expiresAt: Date.now() + EMBED_CACHE_TTL_MS,
    lastAccessAt: Date.now()
  })
}

/**
 * 清空按 token 分区的 embed 内存缓存。
 * 退出 / 换号走账号级注册表；测试可直接调用。
 */
export function clearEmbedCache(): void {
  embedCacheByToken.clear()
}

/** @deprecated 用 clearEmbedCache；保留别名避免测试大面积改名。 */
export function clearEmbedCacheForTests(): void {
  clearEmbedCache()
}

/** 后台路径瞬时失败日志降级选项（交互路径勿开）。 */
export type RequestWorkerEmbeddingsOptions = {
  /**
   * 为真时：瞬时失败（timeout / network / ai_run_failed）记 info，不进错误页。
   * 默认 false；现有调用方零改动。
   */
  logTransientFailureAsInfo?: boolean
  /** RECALL_CANCEL 等外层中止；与 timeout 合并。 */
  signal?: AbortSignal
}

/**
 * POST /api/ai/embed — 批量向量；须登录（Free/Pro 日配额分档）。
 *
 * **A2 行为：**
 * - 全缓存命中：直接返回，零网络 IO。
 * - 部分命中：仅 fetch 未命中条目；结果按原始顺序与缓存合并。
 * - 全 miss：发起网络请求，逐条写入缓存。
 * - 缓存失败：抛错给调用方决定（失败响应不写入）。
 */
export async function requestWorkerEmbeddings(
  accessToken: string,
  texts: string[],
  timeoutMs: number = WORKER_EMBED_FETCH_TIMEOUT_MS,
  options?: RequestWorkerEmbeddingsOptions
): Promise<EmbedApiResult> {
  // P2-03：空输入拒发（整批空或含空白串）
  if (texts.length === 0 || texts.some(text => text.trim().length === 0)) {
    throw invalidResponseFetchFailure(
      `${getApiBaseUrl()}${WORKER_ROUTES.AI_EMBED}`,
      0,
      'empty_embed_input'
    )
  }
  const tokenFingerprint = tokenKey(accessToken)
  // A2：分项查缓存，构建 miss 列表
  const cachedVectors: (number[] | null)[] = texts.map(text =>
    getCachedEmbedding(tokenFingerprint, text.trim().toLowerCase())
  )
  const cacheHitCount = cachedVectors.filter(v => v !== null).length
  const allCached = cacheHitCount === texts.length

  if (allCached) {
    flowOk('Embed', 'Worker embed 请求（cache hit）', Date.now(), {
      count: texts.length,
      cacheHit: cacheHitCount
    })
    return {
      model: WORKER_EMBEDDING_MODEL,
      dim: cachedVectors[0]!.length,
      embeddings: cachedVectors as number[][]
    }
  }

  // A2：部分命中或全 miss → 仅 fetch 未命中条目
  const missIndexes: number[] = []
  const missTexts: string[] = []
  texts.forEach((text, index) => {
    if (cachedVectors[index] === null) {
      missIndexes.push(index)
      missTexts.push(text)
    }
  })

  const startedAt = flowStart('Embed', 'Worker embed 请求', {
    count: texts.length,
    cacheHit: cacheHitCount,
    fetchCount: missTexts.length
  })
  const epochAtStart = getSessionEpoch()
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AI_EMBED}`
  const signal =
    combineAbortSignals([AbortSignal.timeout(timeoutMs), options?.signal]) ??
    AbortSignal.timeout(timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ texts: missTexts }),
      signal
    })
    // 先读正文：body 阶段超时/中止自然抛到外层 classifyFetchFailure
    const rawText = await response.text()
    let body: unknown = null
    try {
      body = rawText ? JSON.parse(rawText) : null
    } catch {
      body = null
    }
    if (!response.ok) {
      // 429 仅 trial 回填；正式账号顶层 used/limit 不触发
      if (response.status === 429 && shouldBackfillHostedQuotaOnEmbed429(body)) {
        scheduleHostedQuotaActionBackfill(body, epochAtStart)
      }
      throw parseWorkerErrorResponse(response, body, url)
    }
    if (!isEmbedApiEnvelope(body)) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_embed_response')
    }
    // 200：仅顶层完整 trial quota（含 monthKey）回填
    if (shouldBackfillHostedQuotaOnEmbedOk(body)) {
      scheduleHostedQuotaActionBackfill(body, epochAtStart)
    }

    // A2：写入缓存 + 按原顺序填回结果；P2-03 校验向量长度，禁静默空向量
    const expectedDim =
      typeof body.data.dim === 'number' && Number.isFinite(body.data.dim) && body.data.dim > 0
        ? Math.floor(body.data.dim)
        : null
    if (body.data.embeddings.length !== missTexts.length) {
      throw invalidResponseFetchFailure(url, response.status, 'embed_vector_count_mismatch')
    }
    const merged: number[][] = cachedVectors.map(v => v ?? [])
    for (let missIndex = 0; missIndex < missTexts.length; missIndex += 1) {
      const originalIndex = missIndexes[missIndex]
      const originalText = missTexts[missIndex]
      const vector = body.data.embeddings[missIndex]
      if (originalIndex === undefined || !originalText) {
        throw invalidResponseFetchFailure(url, response.status, 'embed_vector_index_mismatch')
      }
      if (!Array.isArray(vector) || vector.length === 0) {
        throw invalidResponseFetchFailure(url, response.status, 'empty_embedding')
      }
      if (expectedDim != null && vector.length !== expectedDim) {
        throw invalidResponseFetchFailure(url, response.status, 'embed_vector_dim_mismatch')
      }
      const dimRef = expectedDim ?? vector.length
      for (const cached of merged) {
        if (cached.length > 0 && cached.length !== dimRef) {
          throw invalidResponseFetchFailure(url, response.status, 'embed_vector_dim_mismatch')
        }
      }
      setCachedEmbedding(tokenFingerprint, originalText.trim().toLowerCase(), vector)
      merged[originalIndex] = vector
    }

    const dim = expectedDim ?? merged.find(v => v.length > 0)?.length ?? 0
    if (dim <= 0 || merged.some(v => v.length !== dim)) {
      throw invalidResponseFetchFailure(url, response.status, 'embed_vector_dim_mismatch')
    }
    flowOk('Embed', 'Worker embed 请求', startedAt, {
      count: merged.length,
      dim,
      cacheHit: cacheHitCount,
      fetchCount: missTexts.length
    })
    // 仅真实网络请求计入失败率窗（全缓存命中不计）
    if (import.meta.env.DEV) {
      reportLinkSuccess('embed')
    }
    return {
      model: body.data.model,
      dim,
      embeddings: merged
    }
  } catch (error) {
    const classified =
      error instanceof WorkerApiError || error instanceof FetchFailureError
        ? error
        : classifyFetchFailure(error, url)
    // 后台回填瞬时失败：退避已接管，首败/次败不进错误页
    if (options?.logTransientFailureAsInfo === true && isTransientEmbedError(classified)) {
      logger.info('Embed', 'Worker embed 请求：失败', {
        durationMs: Date.now() - startedAt,
        error: formatFlowError(classified)
      })
    } else {
      flowFail('Embed', 'Worker embed 请求', startedAt, classified)
    }
    if (import.meta.env.DEV) {
      reportLinkFailure('embed', classified)
    }
    throw classified
  }
}
