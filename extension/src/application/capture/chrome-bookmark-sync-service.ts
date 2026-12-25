import { readChromeBookmarkImportState } from '@/application/capture/chrome-bookmark-bulk-import'
import { withChromeBookmarkSyncActivity } from '@/application/capture/chrome-bookmark-sync-activity'
import {
  invalidateChromeBookmarkRepairCompletion,
  isChromeBookmarkFullRepairDoneThisSwSession,
  markChromeBookmarkFullRepairDoneThisSwSession,
  resetChromeBookmarkFullRepairDoneThisSwSession
} from '@/application/capture/chrome-bookmark-repair-session-gate'
import {
  EMBEDDING_MAINTENANCE_AFTER_SYNC_DELAY_MS,
  scheduleSilentMemoryEmbeddingMaintenance
} from '@/application/memory/ensure-memory-embedding-maintenance'
import {
  clearAsyncMemoryEmbeddingQueue,
  scheduleAsyncMemoryEmbedding
} from '@/application/memory/schedule-async-memory-embedding'
import { clearAsyncMemoryLlmEnrichmentQueue } from '@/application/memory/schedule-async-memory-llm-enrichment'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import {
  isIndexedDbQuotaExceededError,
  isIndexedDbWriteQuotaExhausted,
  markIndexedDbWriteQuotaExhausted,
  resetIndexedDbWriteQuotaExhaustedForTests
} from '@/application/memory/indexeddb-write-quota'
import { memoryItemService } from '@/application/memory/memory-item-service'
import {
  CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY,
  ChromeBookmarkSyncPendingSchema,
  type ChromeBookmarkSyncPending
} from '@/core/memory/chrome-bookmark-sync-pending'
import {
  readChromeBookmarkById,
  readChromeBookmarkLeaves,
  toChromeBookmarkLeaf,
  type ChromeBookmarkLeaf
} from '@/infrastructure/browser/chrome-bookmark-reader'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { logger } from '@/infrastructure/logging/logger'
import {
  clearChromeBookmarkRepairState,
  hasCompletedChromeBookmarkRepair,
  markChromeBookmarkRepairCompleted
} from '@/infrastructure/storage/chrome-bookmark-repair-state-storage'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

const pendingUpsertIds = new Set<string>()
const pendingRemoveIds = new Set<string>()

/** 是否已从 session 灌入过 pending（避免覆盖未 hydrate 的持久队列）。 */
let pendingHydrated = false
let pendingHydratePromise: Promise<void> | null = null

/** 用户是否开启持续书签同步（bookmarks.* / repair / reconcile）。 */
export async function isChromeBookmarkSyncEnabled(): Promise<boolean> {
  const settings = await getUserSettings()
  return settings.chromeBookmarkSyncEnabled
}

/** 增量同步是否已启用（同步开 + 全量导入完成）。 */
export async function isChromeBookmarkIncrementalSyncEnabled(): Promise<boolean> {
  if (!(await isChromeBookmarkSyncEnabled())) {
    return false
  }
  const state = await readChromeBookmarkImportState()
  return state?.status === 'completed'
}

function snapshotPending(): ChromeBookmarkSyncPending {
  return {
    upsertIds: [...pendingUpsertIds],
    removeIds: [...pendingRemoveIds]
  }
}

async function persistPendingQueue(): Promise<void> {
  const snapshot = snapshotPending()
  if (snapshot.upsertIds.length === 0 && snapshot.removeIds.length === 0) {
    await removeChromeStorageSession(CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY)
    return
  }
  await writeChromeStorageSession(CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY, snapshot)
}

async function ensurePendingHydrated(): Promise<void> {
  if (pendingHydrated) {
    return
  }
  if (!pendingHydratePromise) {
    pendingHydratePromise = (async () => {
      const stored = await readChromeStorageSession(
        CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY,
        ChromeBookmarkSyncPendingSchema
      )
      if (stored) {
        for (const id of stored.upsertIds) {
          pendingRemoveIds.delete(id)
          pendingUpsertIds.add(id)
        }
        for (const id of stored.removeIds) {
          pendingUpsertIds.delete(id)
          pendingRemoveIds.add(id)
        }
        logger.info('ChromeBookmarkSync', '已从 session 恢复 pending', {
          upsertCount: stored.upsertIds.length,
          removeCount: stored.removeIds.length
        })
      }
      pendingHydrated = true
    })().catch(error => {
      pendingHydratePromise = null
      logger.error('ChromeBookmarkSync', '恢复 pending 失败', error)
      throw error
    })
  }
  await pendingHydratePromise
}

async function enqueueUpsert(chromeBookmarkId: string): Promise<void> {
  await ensurePendingHydrated()
  pendingRemoveIds.delete(chromeBookmarkId)
  pendingUpsertIds.add(chromeBookmarkId)
  await persistPendingQueue()
}

async function enqueueRemove(chromeBookmarkId: string): Promise<void> {
  await ensurePendingHydrated()
  pendingUpsertIds.delete(chromeBookmarkId)
  pendingRemoveIds.add(chromeBookmarkId)
  await persistPendingQueue()
}

function leafToUpsertInput(leaf: ChromeBookmarkLeaf) {
  return {
    payload: {
      title: leaf.title,
      url: leaf.url,
      chromeBookmarkId: leaf.chromeBookmarkId,
      parentFolderId: leaf.parentFolderId,
      chromeCreatedAt: leaf.chromeCreatedAt
    },
    captureEntry: 'sync' as const
  }
}

/**
 * 增量书签落库后：为该条入队 embedding，并防抖调度无感维护（补其它缺口）。
 * 不在 bulk upsert / reconcile 路径调用——避免万级书签刷 Worker。
 */
function scheduleEmbeddingAfterIncrementalBookmarkSync(itemId: string, reason: string): void {
  scheduleAsyncMemoryEmbedding(itemId)
  scheduleSilentMemoryEmbeddingMaintenance(reason, EMBEDDING_MAINTENANCE_AFTER_SYNC_DELAY_MS)
  logger.info('ChromeBookmarkSync', '已调度增量书签 embedding', { itemId, reason })
}

/** 将 Chrome 书签节点同步到 IndexedDB（upsert 或软删）。返回是否写入可找回书签。 */
export async function syncChromeBookmarkNode(
  node: chrome.bookmarks.BookmarkTreeNode
): Promise<{ captured: boolean; itemId?: string }> {
  const leaf = toChromeBookmarkLeaf(node)
  if (!leaf) {
    await memoryItemService.softDeleteByChromeBookmarkId(node.id)
    invalidateBookmarkSyncAlignmentCache()
    return { captured: false }
  }

  const { item, createdNew } = await memoryItemService.upsertBookmarkFromChromeDetailed(
    leafToUpsertInput(leaf)
  )
  invalidateBookmarkSyncAlignmentCache()
  // 墓碑命中时 upsert 返回已软删行（不复活、不新建）：视为未捕获，不闪角标、不调度 embedding
  if (item.deletedAt != null) {
    return { captured: false }
  }
  if (createdNew && item.type === 'bookmark') {
    const { scheduleBookmarkOgPreviewEnqueue } =
      await import('@/application/memory/bookmark-og-preview-enqueue-service')
    scheduleBookmarkOgPreviewEnqueue(item)
  }
  return { captured: true, itemId: item.id }
}

/** Chrome 书签被删除时同步软删 MemoryItem。 */
export async function syncChromeBookmarkRemoved(chromeBookmarkId: string): Promise<void> {
  await memoryItemService.softDeleteByChromeBookmarkId(chromeBookmarkId)
  invalidateBookmarkSyncAlignmentCache()
}

/**
 * 从 onRemoved 的 node 递归收集须软删的 Chrome 书签 id。
 * 文件夹删除只触发一次 onRemoved(folderId)，子叶在 node.children；叶子则仅自身。
 */
export function collectChromeBookmarkIdsToSoftDelete(
  removedNode: chrome.bookmarks.BookmarkTreeNode
): string[] {
  const ids: string[] = []
  const walk = (node: chrome.bookmarks.BookmarkTreeNode): void => {
    if (typeof node.url === 'string') {
      ids.push(node.id)
      return
    }
    for (const child of node.children ?? []) {
      walk(child)
    }
  }
  walk(removedNode)
  // 文件夹本身若曾误入库也软删；叶子已在 walk 中
  if (typeof removedNode.url !== 'string') {
    ids.push(removedNode.id)
  }
  return ids
}

/**
 * 处理 Chrome bookmarks.onCreated。
 * @returns captured 为 true 时表示已写入 http(s) 书签记忆（可闪 +1 角标）。
 */
export async function handleChromeBookmarkCreated(
  node: chrome.bookmarks.BookmarkTreeNode
): Promise<{ captured: boolean }> {
  if (!(await isChromeBookmarkSyncEnabled())) {
    logger.info('ChromeBookmarkSync', 'created 已跳过（用户关闭书签同步）', {
      chromeBookmarkId: node.id
    })
    return { captured: false }
  }

  if (!(await isChromeBookmarkIncrementalSyncEnabled())) {
    await enqueueUpsert(node.id)
    logger.info('ChromeBookmarkSync', 'created 已入队（导入未完成）', {
      chromeBookmarkId: node.id
    })
    return { captured: false }
  }

  return withChromeBookmarkSyncActivity(async () => {
    const result = await syncChromeBookmarkNode(node)
    if (result.captured && result.itemId) {
      scheduleEmbeddingAfterIncrementalBookmarkSync(result.itemId, 'chrome_bookmark_created')
    }
    logger.info('ChromeBookmarkSync', 'created 已处理', {
      chromeBookmarkId: node.id,
      captured: result.captured,
      itemId: result.itemId ?? null
    })
    return result
  })
}

/** 处理 Chrome bookmarks.onChanged。 */
export async function handleChromeBookmarkChanged(chromeBookmarkId: string): Promise<void> {
  if (!(await isChromeBookmarkSyncEnabled())) {
    logger.info('ChromeBookmarkSync', 'changed 已跳过（用户关闭书签同步）', { chromeBookmarkId })
    return
  }

  if (!(await isChromeBookmarkIncrementalSyncEnabled())) {
    await enqueueUpsert(chromeBookmarkId)
    logger.info('ChromeBookmarkSync', 'changed 已入队（导入未完成）', { chromeBookmarkId })
    return
  }

  await withChromeBookmarkSyncActivity(async () => {
    const node = await readChromeBookmarkById(chromeBookmarkId)
    if (!node) {
      await syncChromeBookmarkRemoved(chromeBookmarkId)
      logger.info('ChromeBookmarkSync', 'changed → 节点消失，已软删', { chromeBookmarkId })
      return
    }

    const result = await syncChromeBookmarkNode(node)
    if (result.captured && result.itemId) {
      // 标题/URL 变更后语义也可能变；已有同模型向量时 runAsync 会 skip（残差：不强制重算）
      scheduleEmbeddingAfterIncrementalBookmarkSync(result.itemId, 'chrome_bookmark_changed')
    }
    logger.info('ChromeBookmarkSync', 'changed 已处理', {
      chromeBookmarkId,
      captured: result.captured,
      itemId: result.itemId ?? null
    })
  })
}

/** 处理 Chrome bookmarks.onRemoved。 */
export async function handleChromeBookmarkRemoved(
  chromeBookmarkId: string,
  removedNode?: chrome.bookmarks.BookmarkTreeNode
): Promise<void> {
  if (!(await isChromeBookmarkSyncEnabled())) {
    logger.info('ChromeBookmarkSync', 'removed 已跳过（用户关闭书签同步）', { chromeBookmarkId })
    return
  }

  const idsToRemove = removedNode
    ? collectChromeBookmarkIdsToSoftDelete(removedNode)
    : [chromeBookmarkId]

  if (!(await isChromeBookmarkIncrementalSyncEnabled())) {
    for (const id of idsToRemove) {
      await enqueueRemove(id)
    }
    logger.info('ChromeBookmarkSync', 'removed 已入队（导入未完成）', {
      chromeBookmarkId,
      removeCount: idsToRemove.length
    })
    return
  }

  await withChromeBookmarkSyncActivity(async () => {
    for (const id of idsToRemove) {
      await syncChromeBookmarkRemoved(id)
    }
    logger.info('ChromeBookmarkSync', 'removed 已软删', {
      chromeBookmarkId,
      softDeletedCount: idsToRemove.length
    })
  })
}

/**
 * 冲刷积压的增量事件（内存 + session）。
 * 全量导入完成、启动补洞前调用。
 */
export async function flushPendingChromeBookmarkSync(): Promise<void> {
  await ensurePendingHydrated()

  if (isIndexedDbWriteQuotaExhausted()) {
    logger.warn('ChromeBookmarkSync', '冲刷 pending 已跳过（本会话 IndexedDB 配额已耗尽）')
    return
  }

  const removeIds = [...pendingRemoveIds]
  const upsertIds = [...pendingUpsertIds]
  if (removeIds.length === 0 && upsertIds.length === 0) {
    return
  }

  await withChromeBookmarkSyncActivity(async () => {
    logger.info('ChromeBookmarkSync', '冲刷 pending 开始', {
      removeCount: removeIds.length,
      upsertCount: upsertIds.length
    })

    // 先做后删：处理成功（或不可恢复失败）后再从 pending 去掉，避免中途 SW 被杀丢事件
    for (const chromeBookmarkId of removeIds) {
      try {
        await syncChromeBookmarkRemoved(chromeBookmarkId)
      } catch (error) {
        logger.error('ChromeBookmarkSync', '冲刷删除事件失败', { chromeBookmarkId, error })
      }
      pendingRemoveIds.delete(chromeBookmarkId)
      await persistPendingQueue()
    }

    for (let index = 0; index < upsertIds.length; index += 1) {
      const chromeBookmarkId = upsertIds[index]
      if (!chromeBookmarkId || removeIds.includes(chromeBookmarkId)) {
        if (chromeBookmarkId) {
          pendingUpsertIds.delete(chromeBookmarkId)
          await persistPendingQueue()
        }
        continue
      }

      try {
        const node = await readChromeBookmarkById(chromeBookmarkId)
        if (!node) {
          await syncChromeBookmarkRemoved(chromeBookmarkId)
        } else {
          await syncChromeBookmarkNode(node)
        }
        pendingUpsertIds.delete(chromeBookmarkId)
        await persistPendingQueue()
      } catch (error) {
        if (isIndexedDbQuotaExceededError(error)) {
          // 当前条及后续仍留在 pending（未 delete）；勿清队列
          markIndexedDbWriteQuotaExhausted('chrome_bookmark_flush')
          logger.error('ChromeBookmarkSync', '冲刷因 IndexedDB 配额耗尽中止，后续本会话不再灌库', {
            chromeBookmarkId,
            remainingUpserts: upsertIds.length - index
          })
          await persistPendingQueue()
          break
        }
        logger.error('ChromeBookmarkSync', '冲刷 upsert 事件失败', { chromeBookmarkId, error })
        // 非配额失败：丢掉本条以免毒事件死循环，其余继续
        pendingUpsertIds.delete(chromeBookmarkId)
        await persistPendingQueue()
      }
    }

    logger.info('ChromeBookmarkSync', '冲刷 pending 完成')
  })
}

/**
 * 按 chromeBookmarkId 对齐：Chrome 有、Memory 无的叶子补 upsert。
 * 用于堵住 SW 丢事件 / pending 丢失后的永久缺口；不主动软删孤儿 Memory。
 */
export async function reconcileChromeBookmarksWithMemory(): Promise<{
  upserted: number
  skipped: boolean
}> {
  if (!(await isChromeBookmarkSyncEnabled())) {
    logger.info('ChromeBookmarkSync', 'reconcile 已跳过（用户关闭书签同步）')
    return { upserted: 0, skipped: true }
  }

  const importState = await readChromeBookmarkImportState()
  if (importState?.status !== 'completed') {
    logger.info('ChromeBookmarkSync', 'reconcile 已跳过（导入未完成）', {
      importStatus: importState?.status ?? null
    })
    return { upserted: 0, skipped: true }
  }

  if (isIndexedDbWriteQuotaExhausted()) {
    logger.warn('ChromeBookmarkSync', 'reconcile 已跳过（本会话 IndexedDB 配额已耗尽）')
    return { upserted: 0, skipped: true }
  }

  logger.info('ChromeBookmarkSync', 'reconcile 开始')
  const leaves = await readChromeBookmarkLeaves()
  const alignment = await memoryItemService.listBookmarkSyncAlignment()
  let upserted = 0

  for (let index = 0; index < leaves.length; index += 1) {
    const leaf = leaves[index]
    if (!leaf || alignment.byChromeBookmarkId.has(leaf.chromeBookmarkId)) {
      continue
    }
    try {
      await memoryItemService.upsertBookmarkFromChrome(leafToUpsertInput(leaf))
      upserted += 1
    } catch (error) {
      if (isIndexedDbQuotaExceededError(error)) {
        markIndexedDbWriteQuotaExhausted('chrome_bookmark_reconcile')
        logger.error(
          'ChromeBookmarkSync',
          'reconcile 因 IndexedDB 配额耗尽中止，后续本会话不再灌库',
          {
            chromeBookmarkId: leaf.chromeBookmarkId,
            skippedRemaining: leaves.length - index - 1,
            leafCount: leaves.length
          }
        )
        break
      }
      logger.error('ChromeBookmarkSync', 'reconcile upsert 失败', {
        chromeBookmarkId: leaf.chromeBookmarkId,
        error
      })
    }
  }

  // 有补洞写入时失效对齐缓存，避免 Vault 仍显示「未进入记忆」
  if (upserted > 0) {
    invalidateBookmarkSyncAlignmentCache()
  }

  logger.info('ChromeBookmarkSync', 'reconcile 完成', {
    leafCount: leaves.length,
    upserted,
    quotaExhausted: isIndexedDbWriteQuotaExhausted()
  })
  return { upserted, skipped: false }
}

/**
 * 从 Chrome 全量修复本机书签壳（Chrome 为权威）：
 * - 全部 http(s) 叶子 upsert（含软删同 id 复活；保留附注/行为计数）
 * - 带 chromeBookmarkId 且不在当前 Chrome 树的 Memory 软删
 * - 无 chromeBookmarkId 的第三方书签不动
 *
 * @param options.force 为 true 时忽略「本会话已跑过」限制（Settings 手动修复）
 */
export async function repairChromeBookmarksWithMemory(options: { force?: boolean } = {}): Promise<{
  upserted: number
  softDeleted: number
  /** 未变跳过（未 put）的叶子数；汇总日志用，不污染 sync LWW */
  unchangedSkipped: number
  skipped: boolean
  reason?: 'sync_disabled' | 'import_incomplete' | 'quota_exhausted' | 'already_completed'
}> {
  const force = options.force ?? false

  if (!(await isChromeBookmarkSyncEnabled())) {
    logger.info('ChromeBookmarkSync', 'full repair 已跳过（用户关闭书签同步）')
    return {
      upserted: 0,
      softDeleted: 0,
      unchangedSkipped: 0,
      skipped: true,
      reason: 'sync_disabled'
    }
  }

  const importState = await readChromeBookmarkImportState()
  if (importState?.status !== 'completed') {
    logger.info('ChromeBookmarkSync', 'full repair 已跳过（导入未完成）', {
      importStatus: importState?.status ?? null
    })
    return {
      upserted: 0,
      softDeleted: 0,
      unchangedSkipped: 0,
      skipped: true,
      reason: 'import_incomplete'
    }
  }

  if (isIndexedDbWriteQuotaExhausted()) {
    logger.warn('ChromeBookmarkSync', 'full repair 已跳过（本会话 IndexedDB 配额已耗尽）')
    return {
      upserted: 0,
      softDeleted: 0,
      unchangedSkipped: 0,
      skipped: true,
      reason: 'quota_exhausted'
    }
  }

  if (!force) {
    if (isChromeBookmarkFullRepairDoneThisSwSession()) {
      logger.info('ChromeBookmarkSync', 'full repair 已跳过（本 SW 会话已完成）')
      return {
        upserted: 0,
        softDeleted: 0,
        unchangedSkipped: 0,
        skipped: true,
        reason: 'already_completed'
      }
    }
    // 跨 SW 重启：持久化完成标记仍在 TTL 内则不再全量
    if (await hasCompletedChromeBookmarkRepair()) {
      markChromeBookmarkFullRepairDoneThisSwSession()
      logger.info('ChromeBookmarkSync', 'full repair 已跳过（持久化完成标记有效）')
      return {
        upserted: 0,
        softDeleted: 0,
        unchangedSkipped: 0,
        skipped: true,
        reason: 'already_completed'
      }
    }
  }

  logger.info('ChromeBookmarkSync', 'full repair 开始', { force })
  const leaves = await readChromeBookmarkLeaves()
  const chromeIds = new Set(leaves.map(leaf => leaf.chromeBookmarkId))
  let upserted = 0
  let unchangedSkipped = 0
  let softDeleted = 0

  for (let index = 0; index < leaves.length; index += 1) {
    const leaf = leaves[index]
    if (!leaf) {
      continue
    }
    try {
      const { wrote } = await memoryItemService.upsertBookmarkFromChromeDetailed(
        leafToUpsertInput(leaf)
      )
      if (wrote) {
        upserted += 1
      } else {
        unchangedSkipped += 1
      }
    } catch (error) {
      if (isIndexedDbQuotaExceededError(error)) {
        markIndexedDbWriteQuotaExhausted('chrome_bookmark_repair')
        logger.error(
          'ChromeBookmarkSync',
          'full repair 因 IndexedDB 配额耗尽中止，不写完成标记（可再试）',
          {
            chromeBookmarkId: leaf.chromeBookmarkId,
            skippedRemaining: leaves.length - index - 1,
            leafCount: leaves.length,
            upserted,
            unchangedSkipped,
            softDeleted
          }
        )
        // 仅本会话内存闸门，避免本轮反复重扫；不写持久化标记，便于配额恢复 / 次日 alarm / force 再试
        markChromeBookmarkFullRepairDoneThisSwSession()
        invalidateBookmarkSyncAlignmentCache()
        return { upserted, softDeleted, unchangedSkipped, skipped: false }
      }
      logger.error('ChromeBookmarkSync', 'full repair upsert 失败', {
        chromeBookmarkId: leaf.chromeBookmarkId,
        error
      })
    }
  }

  const memoryBookmarks = await memoryItemService.list({
    type: 'bookmark',
    limit: Number.MAX_SAFE_INTEGER
  })
  const orphanChromeIds = new Set<string>()
  for (const item of memoryBookmarks) {
    if (item.type !== 'bookmark') {
      continue
    }
    const chromeId = item.payload.chromeBookmarkId?.trim()
    if (!chromeId || chromeIds.has(chromeId)) {
      continue
    }
    orphanChromeIds.add(chromeId)
  }
  for (const chromeId of orphanChromeIds) {
    try {
      const deleted = await memoryItemService.softDeleteByChromeBookmarkId(chromeId)
      if (deleted) {
        softDeleted += 1
      }
    } catch (error) {
      logger.error('ChromeBookmarkSync', 'full repair 软删孤儿失败', {
        chromeBookmarkId: chromeId,
        error
      })
    }
  }

  markChromeBookmarkFullRepairDoneThisSwSession()
  await markChromeBookmarkRepairCompleted()
  invalidateBookmarkSyncAlignmentCache()
  logger.info('ChromeBookmarkSync', 'full repair 完成', {
    leafCount: leaves.length,
    upserted,
    unchangedSkipped,
    softDeleted,
    quotaExhausted: isIndexedDbWriteQuotaExhausted()
  })
  return { upserted, softDeleted, unchangedSkipped, skipped: false }
}

/** 清除 repair 完成标记并重置本 SW 会话内存闸门（再导出，调用方可仍从本模块取）。 */
export { invalidateChromeBookmarkRepairCompletion }

/**
 * 导入完成或启动时：先 flush pending，再按会话选择 full repair 或 holes 补洞。
 * 仅 Background 调用。
 * 开始前清空 AI 队列，防止历史误入队的万级书签任务继续打 Worker；
 * 结束后调度无感 embedding 维护（摘录优先同步写回 + 缺向量书签限量入队）；增量 created/changed 另单条入队。
 */
export async function finalizeChromeBookmarkSyncAfterImport(): Promise<void> {
  clearAsyncMemoryLlmEnrichmentQueue('chrome_bookmark_sync_finalize')
  clearAsyncMemoryEmbeddingQueue('chrome_bookmark_sync_finalize')
  await flushPendingChromeBookmarkSync()
  if (isChromeBookmarkFullRepairDoneThisSwSession()) {
    await reconcileChromeBookmarksWithMemory()
  } else {
    const repair = await repairChromeBookmarksWithMemory()
    if (repair.skipped && repair.reason === 'already_completed') {
      await reconcileChromeBookmarksWithMemory()
    } else if (repair.skipped) {
      // sync 关 / 导入未完成 / 配额：仍尝试 holes（门禁相同则也会 skip）
      await reconcileChromeBookmarksWithMemory()
    }
  }
  scheduleSilentMemoryEmbeddingMaintenance(
    'chrome_bookmark_sync_finalize',
    EMBEDDING_MAINTENANCE_AFTER_SYNC_DELAY_MS
  )
}

/**
 * 测试用：重置 pending 队列与 hydrate / full-repair **内存**会话状态。
 * 持久化 repair 完成标记请另 await {@link clearChromeBookmarkRepairState}（避免与写入竞态）。
 */
export function resetPendingChromeBookmarkSyncForTests(): void {
  pendingUpsertIds.clear()
  pendingRemoveIds.clear()
  pendingHydrated = false
  pendingHydratePromise = null
  resetChromeBookmarkFullRepairDoneThisSwSession()
  resetIndexedDbWriteQuotaExhaustedForTests()
}

export { clearChromeBookmarkRepairState, isIndexedDbQuotaExceededError }
