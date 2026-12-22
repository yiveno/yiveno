/**
 * Capture 成功后异步生成 embedding（登录 + AI 开）：Worker bge-m3 → 写本机 clues.embedding。
 * 不阻塞 Capture；串行队列；失败静默降级（关键词 Recall 仍可用）。
 * Free/Pro 均可（Worker 日配额分档）；未登录跳过。
 */

import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache-state'
import {
  isIndexedDbQuotaExceededError,
  markIndexedDbWriteQuotaExhausted
} from '@/application/memory/indexeddb-write-quota'
import { findMemoryEmbeddingDonor } from '@/application/memory/find-memory-enrichment-donor'
import {
  clearMemoryDuplicateReuseCaches,
  getCachedEmbeddingReuse,
  setCachedEmbeddingReuse
} from '@/application/memory/memory-duplicate-reuse-cache'
import {
  buildEmbeddingTextFromMemoryItem,
  CURRENT_EMBEDDING_TEXT_VERSION
} from '@/core/memory/build-embedding-text'
import { getEmbedReuseKey } from '@/core/memory/derive-memory-duplicate-key'
import type { MemoryItem } from '@/core/memory/memory-item'
import { getSessionEpoch } from '@/core/identity/session-epoch'
import { shouldDiscardStaleEpochWrite } from '@/infrastructure/auth/session-epoch-guard'
import {
  requestWorkerEmbeddings,
  WORKER_EMBEDDING_MODEL
} from '@/infrastructure/ai/embed-api-client'
import {
  clearEmbedQuotaBreaker,
  clearEmbedQuotaBreakerIfIdentityChanged,
  isEmbedQuotaBreakerOpenSync,
  isWorkerQuotaEmbedError,
  resetEmbedQuotaCircuitBreakerForTests,
  tripEmbedQuotaBreakerFromError
} from '@/infrastructure/ai/embed-quota-circuit-breaker'
import {
  clearEmbedTransientBreaker,
  isEmbedTransientBreakerOpen,
  isEmbedTransientBreakerOpenSync,
  isTransientEmbedError,
  resetEmbedTransientCircuitBreakerForTests,
  tripEmbedTransientBreakerFromError
} from '@/infrastructure/ai/embed-transient-circuit-breaker'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import {
  memoryItemRepository,
  type MemoryItemRepository
} from '@/infrastructure/indexeddb/memory-item-repository'
import { logger } from '@/infrastructure/logging/logger'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'

/** 任务间距，降低 SW / Worker 尖峰。 */
const EMBEDDING_JOB_GAP_MS = 500

/** 回填单次最多入队条数。 */
export const EMBEDDING_BACKFILL_BATCH_LIMIT = 40

/**
 * 后台 embed 请求超时（ms）。
 * 与命题向量 `schedule-proposition-embeddings` 对齐；交互路径（Recall 等）仍用客户端默认 10s。
 */
const BACKGROUND_EMBED_FETCH_TIMEOUT_MS = 30_000

/** 配额满时一次最多物理删掉的无附注 sync 书签数（腾出写 embedding 空间）。 */
const QUOTA_FREE_BOOKMARK_BATCH = 200

let queue: Promise<void> = Promise.resolve()
/** 递增后丢弃已入队任务（bulk/reconcile 防刷）。 */
let queueGeneration = 0
/** auth 失败后暂停入队，直至 clear / 显式恢复。 */
let authPaused = false
/** 本会话已因 IndexedDB 配额停止后续 embed 写库。 */
let quotaPaused = false
/** force 入队的条目：绕过 hasCurrentModelEmbedding 跳过（标题写回 / 用户改标题）。 */
const forceEmbeddingItemIds = new Set<string>()

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms)
  })
}

/**
 * 当前模型 + 当前文本版本的向量才算「已就绪」。
 * 缺 embeddingTextVersion / 旧版 / 异模型 → 须回填。
 */
export function hasCurrentModelEmbedding(item: MemoryItem): boolean {
  const embedding = item.clues.embedding
  return (
    Array.isArray(embedding) &&
    embedding.length > 0 &&
    item.clues.embeddingModel === WORKER_EMBEDDING_MODEL &&
    item.clues.embeddingTextVersion === CURRENT_EMBEDDING_TEXT_VERSION
  )
}

function isAuthEmbedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message === 'invalid_token' ||
    message === 'unauthorized' ||
    message === 'http_401' ||
    message.includes('invalid_token')
  )
}

/**
 * 清空待执行的 embed 队列（已在飞的一条会跑完后停止后续）。
 * Chrome sync/reconcile 前调用，避免万级书签刷爆 Worker。
 */
export function clearAsyncMemoryEmbeddingQueue(reason = 'manual'): void {
  queueGeneration += 1
  queue = Promise.resolve()
  forceEmbeddingItemIds.clear()
  clearMemoryDuplicateReuseCaches()
  logger.info('MemoryEmbed', '异步 embed 队列已清空', {
    reason,
    generation: queueGeneration
  })
}

/**
 * 账号会话清理：清空队列并解除 auth/配额暂停，避免旧账号状态污染新账号。
 */
export function clearAsyncMemoryEmbeddingAccountState(reason: string): void {
  authPaused = false
  quotaPaused = false
  clearAsyncMemoryEmbeddingQueue(reason)
}

/**
 * 恢复因 auth 失败暂停的入队。
 * Worker 配额熔断仅在 token 指纹相对 trip 时变化时清除（同身份 / 开 AI ≠ 换身份）。
 */
export async function resumeAsyncMemoryEmbeddingAfterAuth(
  currentAccessToken?: string | null
): Promise<void> {
  const cleared = await clearEmbedQuotaBreakerIfIdentityChanged(currentAccessToken)
  if (cleared) {
    logger.info('MemoryEmbed', '异步 embed 已清除 Worker 配额熔断（auth 身份变化）')
  }
  if (!authPaused) {
    return
  }
  authPaused = false
  logger.info('MemoryEmbed', '异步 embed 已恢复入队（auth）')
}

/**
 * 无感维护预查到剩余额度 > 0 时清除 Worker 配额熔断（可再试）。
 * 签名保留；内部清持久态 + 内存镜像。
 */
export function clearWorkerQuotaEmbedPause(reason: string): void {
  void clearEmbedQuotaBreaker(reason)
  logger.info('MemoryEmbed', '异步 embed 已清除 Worker 配额熔断', { reason })
}

/** 测试用：清空队列并解除熔断标志（含共享持久化熔断器）。 */
export function resetAsyncMemoryEmbeddingStateForTests(): void {
  authPaused = false
  quotaPaused = false
  resetEmbedQuotaCircuitBreakerForTests()
  resetEmbedTransientCircuitBreakerForTests()
  clearAsyncMemoryEmbeddingQueue('test_reset')
}

/**
 * 物理删除无附注的 sync 书签，腾 IndexedDB 配额给摘录 embedding。
 * 书签仍在 Chrome；用户开着 ingest 时下次 reconcile 会再灌。
 */
async function freeQuotaByDroppingSyncBookmarks(
  repository: MemoryItemRepository,
  epochAtStart: number,
  limit = QUOTA_FREE_BOOKMARK_BATCH
): Promise<number> {
  if (shouldDiscardStaleEpochWrite('embedding_free_quota_bookmarks', epochAtStart)) {
    return 0
  }
  const bookmarks = await repository.listByOwner({ type: 'bookmark', limit: 500 })
  if (shouldDiscardStaleEpochWrite('embedding_free_quota_bookmarks_pre_delete', epochAtStart)) {
    return 0
  }
  const victims = bookmarks
    .filter(item => {
      if (item.clues.note?.trim()) {
        return false
      }
      const entry = item.clues.captureEntry
      return entry === 'sync' || entry === undefined
    })
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .slice(0, limit)
  if (victims.length === 0) {
    return 0
  }
  const dropped = await repository.hardDeleteMany(victims.map(item => item.id))
  if (dropped > 0) {
    // 物理删书签行后对齐表失效（与孤儿清空 clearedItems>0 同款门控）
    invalidateBookmarkSyncAlignmentCache()
  }
  logger.warn('MemoryEmbed', '配额满：已物理删除无附注 sync 书签以腾空间', {
    dropped,
    candidate: victims.length
  })
  return dropped
}

async function putEmbeddingWithQuotaRetry(
  repository: MemoryItemRepository,
  nextItem: MemoryItem,
  epochAtStart: number
): Promise<{ ok: true } | { ok: false; quota: boolean }> {
  if (shouldDiscardStaleEpochWrite('embedding_put_enrichment', epochAtStart)) {
    return { ok: false, quota: false }
  }
  try {
    await repository.putEnrichmentClues(nextItem)
    return { ok: true }
  } catch (error) {
    if (!isIndexedDbQuotaExceededError(error)) {
      throw error
    }
    markIndexedDbWriteQuotaExhausted('memory_embed_put')
    const dropped = await freeQuotaByDroppingSyncBookmarks(repository, epochAtStart)
    if (dropped === 0) {
      if (!shouldDiscardStaleEpochWrite('embedding_idb_quota_pause', epochAtStart)) {
        quotaPaused = true
        clearAsyncMemoryEmbeddingQueue('quota_exceeded')
      }
      return { ok: false, quota: true }
    }
    if (shouldDiscardStaleEpochWrite('embedding_put_enrichment_retry', epochAtStart)) {
      return { ok: false, quota: false }
    }
    try {
      await repository.putEnrichmentClues(nextItem)
      return { ok: true }
    } catch (retryError) {
      if (isIndexedDbQuotaExceededError(retryError)) {
        if (!shouldDiscardStaleEpochWrite('embedding_idb_quota_pause', epochAtStart)) {
          quotaPaused = true
          clearAsyncMemoryEmbeddingQueue('quota_exceeded')
        }
        return { ok: false, quota: true }
      }
      throw retryError
    }
  }
}

export type MemoryEmbedOutcome =
  | 'written' // 已写回
  | 'skipped' // 跳过（关 AI / 未登录 / 已有向量等）
  | 'failed' // API 或其它失败
  | 'quota' // IndexedDB 配额耗尽
  | 'worker_quota' // Worker embed 配额耗尽
  | 'transient_paused' // 瞬时失败退避中（timeout / network / ai_run_failed）

/**
 * 对单条 MemoryItem 生成 embedding 并写回（不改 updatedAt）。
 * @param options.force 绕过「已有当前模型向量」跳过（标题变更后重算）。
 */
export async function runAsyncMemoryEmbedding(
  itemId: string,
  repository: MemoryItemRepository = memoryItemRepository,
  options: { force?: boolean } = {}
): Promise<MemoryEmbedOutcome> {
  const force = Boolean(options.force)
  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    logger.info('MemoryEmbed', '异步 embed 跳过：用户已关闭 AI', { itemId })
    return 'skipped'
  }

  if (quotaPaused) {
    logger.info('MemoryEmbed', '异步 embed 跳过：IndexedDB 配额已熔断', { itemId })
    return 'quota'
  }

  if (isEmbedQuotaBreakerOpenSync()) {
    logger.info('MemoryEmbed', '异步 embed 跳过：Worker 配额已熔断', { itemId })
    return 'worker_quota'
  }

  if (await isEmbedTransientBreakerOpen()) {
    logger.info('MemoryEmbed', '异步 embed 跳过：瞬时失败退避中', { itemId })
    return 'transient_paused'
  }

  // 代际须在读 accessToken 之前捕获，避免在途换号后误熔断新账号
  const embedEpochAtStart = getSessionEpoch()
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    logger.info('MemoryEmbed', '异步 embed 跳过：未登录', { itemId })
    return 'skipped'
  }

  const item = await repository.getById(itemId)
  if (!item) {
    logger.info('MemoryEmbed', '异步 embed 跳过：条目不存在', { itemId })
    return 'skipped'
  }

  if (!force && hasCurrentModelEmbedding(item)) {
    logger.info('MemoryEmbed', '异步 embed 跳过：已有当前模型向量', { itemId })
    return 'skipped'
  }

  if (force) {
    logger.info('MemoryEmbed', '异步 embed 强制重算（绕过已有向量）', { itemId })
  }

  // force：标题已变，禁止复用旧向量（含 donor/cache）
  const reuseKey = force ? null : getEmbedReuseKey(item)
  if (reuseKey) {
    let vectorSource = getCachedEmbeddingReuse(reuseKey)
    let reuseSource: 'cache' | 'donor' | null = vectorSource ? 'cache' : null

    if (!vectorSource) {
      const donor = await findMemoryEmbeddingDonor(item, repository, hasCurrentModelEmbedding)
      const donorEmbedding = donor?.clues.embedding
      if (
        donor &&
        Array.isArray(donorEmbedding) &&
        donorEmbedding.length > 0 &&
        donor.clues.embeddingModel === WORKER_EMBEDDING_MODEL
      ) {
        vectorSource = {
          embedding: [...donorEmbedding],
          embeddingModel: donor.clues.embeddingModel,
          embeddingDim: donor.clues.embeddingDim ?? donorEmbedding.length
        }
        reuseSource = 'donor'
      }
    }

    if (vectorSource && reuseSource) {
      const nextItem: MemoryItem = {
        ...item,
        clues: {
          ...item.clues,
          embedding: [...vectorSource.embedding],
          embeddingModel: vectorSource.embeddingModel,
          embeddingDim: vectorSource.embeddingDim || vectorSource.embedding.length,
          embeddingTextVersion: CURRENT_EMBEDDING_TEXT_VERSION
        }
      }
      const putResult = await putEmbeddingWithQuotaRetry(repository, nextItem, embedEpochAtStart)
      if (!putResult.ok) {
        logger.warn('MemoryEmbed', '复用 embed 写回失败：IndexedDB 配额耗尽', { itemId })
        return 'quota'
      }
      if (!shouldDiscardStaleEpochWrite('embedding_reuse_cache', embedEpochAtStart)) {
        setCachedEmbeddingReuse(reuseKey, vectorSource)
      }
      logger.info('MemoryEmbed', '复用 embed 已写回（跳过 Worker）', {
        itemId,
        reuseKey,
        dim: vectorSource.embedding.length,
        reuseSource
      })
      return 'written'
    }
  }

  const text = buildEmbeddingTextFromMemoryItem(item)
  if (!text.trim()) {
    logger.info('MemoryEmbed', '异步 embed 跳过：无可嵌入文本', { itemId })
    return 'skipped'
  }

  logger.info('MemoryEmbed', '异步 embed 开始', { itemId, type: item.type })

  try {
    const result = await requestWorkerEmbeddings(
      accessToken,
      [text],
      BACKGROUND_EMBED_FETCH_TIMEOUT_MS,
      { logTransientFailureAsInfo: true }
    )
    const vector = result.embeddings[0]
    if (!vector || vector.length === 0) {
      throw new Error('empty_embedding')
    }

    const nextItem: MemoryItem = {
      ...item,
      clues: {
        ...item.clues,
        embedding: vector,
        embeddingModel: result.model || WORKER_EMBEDDING_MODEL,
        embeddingDim: result.dim || vector.length,
        embeddingTextVersion: CURRENT_EMBEDDING_TEXT_VERSION
      }
      // 不改 updatedAt：embedding ≠ 用户内容变更
    }
    const putResult = await putEmbeddingWithQuotaRetry(repository, nextItem, embedEpochAtStart)
    if (!putResult.ok) {
      logger.warn('MemoryEmbed', '异步 embed 写回失败：IndexedDB 配额耗尽', { itemId })
      return 'quota'
    }

    if (!shouldDiscardStaleEpochWrite('embedding_clear_transient', embedEpochAtStart)) {
      void clearEmbedTransientBreaker('memory_embed_success')
    }
    logger.info('MemoryEmbed', '异步 embed 已写回', {
      itemId,
      dim: vector.length,
      model: nextItem.clues.embeddingModel
    })
    if (reuseKey && !shouldDiscardStaleEpochWrite('embedding_reuse_cache', embedEpochAtStart)) {
      setCachedEmbeddingReuse(reuseKey, {
        embedding: vector,
        embeddingModel: nextItem.clues.embeddingModel ?? WORKER_EMBEDDING_MODEL,
        embeddingDim: nextItem.clues.embeddingDim ?? vector.length
      })
    }
    return 'written'
  } catch (error) {
    if (isAuthEmbedError(error)) {
      if (!shouldDiscardStaleEpochWrite('embedding_auth_pause', embedEpochAtStart)) {
        authPaused = true
        clearAsyncMemoryEmbeddingQueue('invalid_token')
      }
      logger.warn('MemoryEmbed', '异步 embed 因 auth 失败熔断并清空队列', {
        itemId,
        error: error instanceof Error ? error.message : String(error)
      })
      return 'failed'
    }
    if (isWorkerQuotaEmbedError(error)) {
      tripEmbedQuotaBreakerFromError(accessToken, error, embedEpochAtStart)
      if (!shouldDiscardStaleEpochWrite('embedding_worker_quota_clear', embedEpochAtStart)) {
        clearAsyncMemoryEmbeddingQueue('worker_quota_exceeded')
      }
      logger.warn('MemoryEmbed', '异步 embed 因 Worker 配额耗尽熔断并清空队列', {
        itemId,
        error: error instanceof Error ? error.message : String(error)
      })
      return 'worker_quota'
    }
    if (isTransientEmbedError(error)) {
      const tripped = tripEmbedTransientBreakerFromError(error, embedEpochAtStart)
      if (!shouldDiscardStaleEpochWrite('embedding_transient_clear', embedEpochAtStart)) {
        clearAsyncMemoryEmbeddingQueue('transient_embed_failed')
      }
      const transientPayload = {
        itemId,
        error: error instanceof Error ? error.message : String(error)
      }
      // failureCount≥3（60 分钟档）才 warn 进错误页；1/2 次 info
      if ((tripped?.failureCount ?? 0) >= 3) {
        logger.warn('MemoryEmbed', '异步 embed 因瞬时失败退避并清空队列', transientPayload)
      } else {
        logger.info('MemoryEmbed', '异步 embed 因瞬时失败退避并清空队列', transientPayload)
      }
      return 'transient_paused'
    }
    logger.warn('MemoryEmbed', '异步 embed 失败', {
      itemId,
      error: error instanceof Error ? error.message : String(error)
    })
    return 'failed'
  }
}

/**
 * Fire-and-forget：Capture 返回后入队。
 * @param options.force 标题写回 / 用户改标题后强制重算；串行队列保证读到最新标题。
 * 注意：sync reconcile 清队列时，未跑完的 force 任务会丢，旧向量可能残留（本批不另建机制）。
 */
export function scheduleAsyncMemoryEmbedding(
  itemId: string,
  options: { force?: boolean } = {}
): void {
  const id = itemId.trim()
  if (!id) {
    return
  }
  if (authPaused) {
    logger.info('MemoryEmbed', '异步 embed 跳过入队：auth 已熔断', { itemId: id })
    return
  }
  if (quotaPaused) {
    logger.info('MemoryEmbed', '异步 embed 跳过入队：配额已熔断', { itemId: id })
    return
  }
  if (isEmbedQuotaBreakerOpenSync()) {
    logger.info('MemoryEmbed', '异步 embed 跳过入队：Worker 配额已熔断', { itemId: id })
    return
  }
  if (isEmbedTransientBreakerOpenSync()) {
    logger.info('MemoryEmbed', '异步 embed 跳过入队：瞬时失败退避中', { itemId: id })
    return
  }

  const force = Boolean(options.force)
  if (force) {
    forceEmbeddingItemIds.add(id)
  }

  const scheduledGeneration = queueGeneration
  queue = queue
    .then(async () => {
      if (scheduledGeneration !== queueGeneration) {
        return
      }
      const runForce = forceEmbeddingItemIds.has(id)
      forceEmbeddingItemIds.delete(id)
      await runAsyncMemoryEmbedding(id, memoryItemRepository, { force: runForce })
      await sleep(EMBEDDING_JOB_GAP_MS)
    })
    .catch(error => {
      forceEmbeddingItemIds.delete(id)
      logger.warn('MemoryEmbed', '异步队列任务异常', {
        itemId: id,
        error: error instanceof Error ? error.message : String(error)
      })
    })
}

/**
 * 选出待回填条目：摘录优先，再用**缺向量书签**补满 limit。
 * 书签按 createdAt 新→旧，优先补刚同步入库的缺口（避免被旧缺口或其它类型挤掉）。
 */
async function collectMissingEmbeddingItems(
  repository: MemoryItemRepository,
  limit: number
): Promise<{ missing: MemoryItem[]; scanned: number; excerptEnqueued: number }> {
  const excerptCandidates = await repository.listByOwner({
    type: 'text_excerpt',
    limit
  })
  const excerptMissing = excerptCandidates.filter(item => !hasCurrentModelEmbedding(item))
  const remaining = Math.max(0, limit - excerptMissing.length)
  let bookmarkMissing: MemoryItem[] = []
  let bookmarkScanned = 0
  if (remaining > 0) {
    const bookmarks = await repository.listByOwner({ type: 'bookmark', limit: 500 })
    bookmarkScanned = bookmarks.length
    bookmarkMissing = bookmarks
      .filter(item => !hasCurrentModelEmbedding(item))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, remaining)
  }
  return {
    missing: [...excerptMissing, ...bookmarkMissing],
    scanned: excerptCandidates.length + bookmarkScanned,
    excerptEnqueued: excerptMissing.length
  }
}

/** 测试用：暴露缺向量扫描顺序（摘录优先 + 新书签优先）。 */
export async function collectMissingEmbeddingItemsForTests(
  repository: MemoryItemRepository,
  limit: number
): Promise<{ missing: MemoryItem[]; scanned: number; excerptEnqueued: number }> {
  return collectMissingEmbeddingItems(repository, limit)
}

/** 测试用：暴露配额驱逐写回路径（不改生产签名）。 */
export async function putEmbeddingWithQuotaRetryForTests(
  repository: MemoryItemRepository,
  nextItem: MemoryItem
): Promise<{ ok: true } | { ok: false; quota: boolean }> {
  return putEmbeddingWithQuotaRetry(repository, nextItem, getSessionEpoch())
}

/**
 * 回填：扫描缺 embedding 的条目并入队（限量；须登录）。
 * 供 bootstrap / auth handoff：fire-and-forget。
 * 注意：书签 sync finalize 会 clearAsyncMemoryEmbeddingQueue，可能丢弃未跑完的队列任务；
 * 增量 created/changed 会单条入队，并由无感维护再扫缺口（新书签优先）。
 * Settings「Rebuild」须走 {@link backfillMissingMemoryEmbeddings}（同步 await · 仅摘录）。
 */
export async function enqueueMissingMemoryEmbeddings(
  repository: MemoryItemRepository = memoryItemRepository,
  limit = EMBEDDING_BACKFILL_BATCH_LIMIT
): Promise<{ enqueued: number; scanned: number }> {
  if (await isEmbedTransientBreakerOpen()) {
    logger.info('MemoryEmbed', '回填入队跳过：瞬时失败退避中')
    return { enqueued: 0, scanned: 0 }
  }
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    return { enqueued: 0, scanned: 0 }
  }
  await resumeAsyncMemoryEmbeddingAfterAuth(accessToken)

  const { missing, scanned, excerptEnqueued } = await collectMissingEmbeddingItems(
    repository,
    limit
  )
  for (const item of missing) {
    scheduleAsyncMemoryEmbedding(item.id)
  }
  logger.info('MemoryEmbed', '回填入队', {
    scanned,
    enqueued: missing.length,
    excerptEnqueued
  })
  return { enqueued: missing.length, scanned }
}

export type MemoryEmbedBackfillResult = {
  attempted: number
  written: number
  failed: number
  scanned: number
  /** 任一条因 IDB 配额失败 */
  quotaHit: boolean
  /** 任一条因 Worker embed 配额失败 */
  workerQuotaHit: boolean
  /** 任一条因瞬时失败（timeout / network / ai_run_failed）退避 */
  transientHit: boolean
}

/**
 * Settings / 内部消息：同步写回 embedding（不经 fire-and-forget 队列）。
 * 避免被 chrome_bookmark_sync_finalize 的 clearAsyncMemoryEmbeddingQueue 清掉。
 * 默认只回填摘录（核心资产）；书签仍可由无感维护异步入队。
 * 用户面已无 Rebuild 按钮；由 {@link scheduleSilentMemoryEmbeddingMaintenance} 调用。
 * 失败不抛，计入 failed。
 */
export async function backfillMissingMemoryEmbeddings(
  repository: MemoryItemRepository = memoryItemRepository,
  limit = EMBEDDING_BACKFILL_BATCH_LIMIT
): Promise<MemoryEmbedBackfillResult> {
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    return {
      attempted: 0,
      written: 0,
      failed: 0,
      scanned: 0,
      quotaHit: false,
      workerQuotaHit: false,
      transientHit: false
    }
  }
  await resumeAsyncMemoryEmbeddingAfterAuth(accessToken)
  // Rebuild 主动重试：用户可能已腾磁盘
  quotaPaused = false

  // Rebuild 只盯摘录：快、且不被海量书签拖死；书签不阻塞用户点 Rebuild
  const excerptCandidates = await repository.listByOwner({
    type: 'text_excerpt',
    limit
  })
  const missing = excerptCandidates.filter(item => !hasCurrentModelEmbedding(item))
  const scanned = excerptCandidates.length
  let written = 0
  let failed = 0
  let quotaHit = false
  let workerQuotaHit = false
  let transientHit = false
  logger.info('MemoryEmbed', '同步回填开始（摘录）', {
    scanned,
    attempted: missing.length
  })
  for (const item of missing) {
    const outcome = await runAsyncMemoryEmbedding(item.id, repository)
    if (outcome === 'written') {
      written += 1
    } else if (outcome === 'failed') {
      failed += 1
    } else if (outcome === 'quota') {
      failed += 1
      quotaHit = true
      // IndexedDB 配额熔断后继续扫只会空转
      break
    } else if (outcome === 'worker_quota') {
      failed += 1
      workerQuotaHit = true
      // Worker 配额熔断后继续扫只会空转 / 再烧额度
      break
    } else if (outcome === 'transient_paused') {
      failed += 1
      transientHit = true
      // 瞬时退避后继续扫只会空转 / 再打同一缺口
      break
    }
    await sleep(EMBEDDING_JOB_GAP_MS)
  }
  logger.info('MemoryEmbed', '同步回填结束', {
    attempted: missing.length,
    written,
    failed,
    quotaHit,
    workerQuotaHit,
    transientHit
  })
  return {
    attempted: missing.length,
    written,
    failed,
    scanned,
    quotaHit,
    workerQuotaHit,
    transientHit
  }
}
