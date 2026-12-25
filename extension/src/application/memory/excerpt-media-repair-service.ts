/**
 * 存量摘录媒体一键修复：盘点（可缓存）→ 写 pending / 重入队 → 踢 SW 队列 → 进度 / 取消。
 * 盘点与启动路径绝不发网络请求。
 */

import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import { kickExcerptMediaQueue } from '@/application/memory/excerpt-media-queue'
import {
  inventoryExcerptMediaRepairNeeds,
  type ExcerptMediaRepairInventory
} from '@/application/memory/inventory-excerpt-media-repair'
import {
  countDueSourceFetchRefs,
  countSourceFetchQueueRemaining
} from '@/application/memory/count-source-fetch-refs'
import {
  isCloudMediaPullInFlight,
  isSourceMediaFetchInFlight
} from '@/core/memory/excerpt-media-repair-prompt-visibility'
import { memoryItemService } from '@/application/memory/memory-item-service'
import { countDueCloudDownloadRefs } from '@/application/sync/count-due-cloud-download-refs'
import { isSyncRuntimeRunningFresh } from '@/core/identity/sync-status-view'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { getSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  MEMORY_MEDIA_SOFT_QUOTA_BYTES,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { logger } from '@/infrastructure/logging/logger'
import {
  clearExcerptMediaRepairInventoryCache,
  mediaMetaFingerprintsEqual,
  readExcerptMediaRepairInventoryCache,
  writeExcerptMediaRepairInventoryCache,
  type ExcerptMediaRepairMediaMetaFingerprint
} from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import {
  finalizeRepairJobIfDrained,
  loadTrackedRepairRefs,
  summarizeRepairTrackedRefs
} from '@/application/memory/excerpt-media-repair-job-progress'
import {
  clearExcerptMediaRepairJob,
  readExcerptMediaRepairJob,
  writeExcerptMediaRepairJob,
  type ExcerptMediaRepairFailureBucket,
  type ExcerptMediaRepairJobRow
} from '@/infrastructure/storage/excerpt-media-repair-job-storage'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import { migrateMemoryVaultRevisionKey } from '@/infrastructure/storage/memory-vault-revision-storage'

export type ExcerptMediaRepairInventoryResult = {
  excerptCount: number
  imageCount: number
  fromCache: boolean
  vaultRevision: number
  /**
   * 云端媒体拉回未排空（新鲜 sync running 且仍见缺口，或 due cloud_pending/cloud_fetching > 0）。
   * 为真时 Vault 抑制「存本机」提示，改显拉回中。
   */
  cloudMediaPullInFlight: boolean
  /** 源站自动抓取队列剩余（pending + fetching） */
  sourceFetchQueueRemaining: number
  /** 到期可认领的源站抓取数（与 claimPendingRefs 同口径） */
  dueSourceFetchCount: number
  /** 源站自动抓取在途：为真时 Vault 显示进度，不显示「存本机」 */
  sourceMediaFetchInFlight: boolean
}

export type ExcerptMediaRepairProgress = {
  jobId: string | null
  status: ExcerptMediaRepairJobRow['status'] | 'idle'
  total: number
  completed: number
  failed: number
  remaining: number
  failureBuckets: ExcerptMediaRepairFailureBucket[]
  /** 过期类失败（gone） */
  goneCount: number
  /** 登录态类失败（auth_required） */
  authRequiredCount: number
}

export type ExcerptMediaRepairStartResult = {
  started: boolean
  reason?: 'already_running' | 'nothing_to_repair'
  jobId: string | null
  enqueuedCount: number
  excerptCount: number
  imageCount: number
}

async function readVaultRevision(): Promise<number> {
  await migrateMemoryVaultRevisionKey()
  const result = await chrome.storage.local.get(MEMORY_VAULT_REVISION_LOCAL_KEY)
  const value = result[MEMORY_VAULT_REVISION_LOCAL_KEY]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

/** 当前 owner 的媒体 meta 指纹；无 meta 行时用零计数空时刻。 */
async function readMediaMetaFingerprint(
  ownerId: string
): Promise<ExcerptMediaRepairMediaMetaFingerprint> {
  const meta = await memoryMediaRepository.getMeta(ownerId)
  if (!meta) {
    return { blobCount: 0, totalBytes: 0, updatedAt: '' }
  }
  return {
    blobCount: meta.blobCount,
    totalBytes: meta.totalBytes,
    updatedAt: meta.updatedAt
  }
}

/** 写盘点缓存（始终带当前媒体 meta 指纹）。 */
async function writeInventoryCacheWithFingerprint(input: {
  ownerId: string
  vaultRevision: number
  excerptCount: number
  imageCount: number
  scannedAt?: string
}): Promise<void> {
  const mediaMetaFingerprint = await readMediaMetaFingerprint(input.ownerId)
  await writeExcerptMediaRepairInventoryCache({
    ownerId: input.ownerId,
    vaultRevision: input.vaultRevision,
    excerptCount: input.excerptCount,
    imageCount: input.imageCount,
    scannedAt: input.scannedAt ?? new Date().toISOString(),
    mediaMetaFingerprint
  })
}

/** 拉回在途：新鲜 sync running（且盘点仍见缺口）或 due 云下拉计数 > 0。 */
async function readOwnerMediaRefs(ownerId: string): Promise<MemoryMediaRefRecord[]> {
  return memoryMediaRepository.listRefsByOwner(ownerId)
}

async function computeCloudMediaPullInFlight(
  ownerId: string,
  excerptCount: number,
  refs?: readonly MemoryMediaRefRecord[]
): Promise<boolean> {
  const runtime = await getSyncRuntime()
  const syncRuntimeRunningFresh = isSyncRuntimeRunningFresh(runtime, Date.now())
  const allRefs = refs ?? (await readOwnerMediaRefs(ownerId))
  const dueCloudDownloadCount = countDueCloudDownloadRefs(allRefs)
  return isCloudMediaPullInFlight({
    syncRuntimeRunningFresh,
    dueCloudDownloadCount,
    excerptCount
  })
}

function computeSourceFetchSignals(refs: readonly MemoryMediaRefRecord[]): {
  sourceFetchQueueRemaining: number
  dueSourceFetchCount: number
  sourceMediaFetchInFlight: boolean
} {
  const sourceFetchQueueRemaining = countSourceFetchQueueRemaining(refs)
  const dueSourceFetchCount = countDueSourceFetchRefs(refs)
  const sourceMediaFetchInFlight = isSourceMediaFetchInFlight({
    sourceFetchQueueRemaining,
    dueSourceFetchCount
  })
  return { sourceFetchQueueRemaining, dueSourceFetchCount, sourceMediaFetchInFlight }
}

/** 全量扫描当前 owner 摘录（只读 IDB；无网络）。 */
async function scanInventoryFresh(ownerId: string): Promise<ExcerptMediaRepairInventory> {
  const items = await memoryItemService.listAllActive({ type: 'text_excerpt' })
  const excerpts: {
    memoryItemId: string
    selectedText: string
    refs: MemoryMediaRefRecord[]
  }[] = []

  for (const item of items) {
    if (item.type !== 'text_excerpt' || item.ownerId !== ownerId) {
      continue
    }
    const refs = await memoryMediaRepository.listRefsByItem(ownerId, item.id)
    excerpts.push({
      memoryItemId: item.id,
      selectedText: item.payload.selectedText,
      refs
    })
  }

  return inventoryExcerptMediaRepairNeeds(excerpts)
}

/**
 * 盘点：命中同 owner + vaultRevision + 媒体 meta 指纹则直接返回；否则全扫并写缓存。
 * 旧缓存缺指纹按未命中。绝不发网络。
 */
export async function getExcerptMediaRepairInventory(options?: {
  forceRefresh?: boolean
}): Promise<ExcerptMediaRepairInventoryResult> {
  const ownerId = await getCurrentOwnerId()
  const vaultRevision = await readVaultRevision()
  const mediaMetaFingerprint = await readMediaMetaFingerprint(ownerId)
  if (!options?.forceRefresh) {
    const cached = await readExcerptMediaRepairInventoryCache()
    if (
      cached &&
      cached.ownerId === ownerId &&
      cached.vaultRevision === vaultRevision &&
      mediaMetaFingerprintsEqual(cached.mediaMetaFingerprint, mediaMetaFingerprint)
    ) {
      const ownerRefs = await readOwnerMediaRefs(ownerId)
      const cloudMediaPullInFlight = await computeCloudMediaPullInFlight(
        ownerId,
        cached.excerptCount,
        ownerRefs
      )
      const sourceSignals = computeSourceFetchSignals(ownerRefs)
      return {
        excerptCount: cached.excerptCount,
        imageCount: cached.imageCount,
        fromCache: true,
        vaultRevision,
        cloudMediaPullInFlight,
        ...sourceSignals
      }
    }
  }

  logger.info('Memory', '存量媒体盘点开始', { ownerId, vaultRevision })
  const inventory = await scanInventoryFresh(ownerId)
  await writeExcerptMediaRepairInventoryCache({
    ownerId,
    vaultRevision,
    excerptCount: inventory.excerptCount,
    imageCount: inventory.imageCount,
    scannedAt: new Date().toISOString(),
    mediaMetaFingerprint
  })
  const ownerRefs = await readOwnerMediaRefs(ownerId)
  const cloudMediaPullInFlight = await computeCloudMediaPullInFlight(
    ownerId,
    inventory.excerptCount,
    ownerRefs
  )
  const sourceSignals = computeSourceFetchSignals(ownerRefs)
  logger.info('Memory', '存量媒体盘点完成', {
    excerptCount: inventory.excerptCount,
    imageCount: inventory.imageCount,
    fromCache: false,
    cloudMediaPullInFlight,
    sourceFetchQueueRemaining: sourceSignals.sourceFetchQueueRemaining
  })
  return {
    excerptCount: inventory.excerptCount,
    imageCount: inventory.imageCount,
    fromCache: false,
    vaultRevision,
    cloudMediaPullInFlight,
    ...sourceSignals
  }
}

function newJobId(): string {
  return crypto.randomUUID()
}

/**
 * 启动一键修复：写/重入队 pending refs → 踢队列。
 * 已有 running 作业时拒绝重复入队。
 */
export async function startExcerptMediaRepair(): Promise<ExcerptMediaRepairStartResult> {
  const existingJob = await readExcerptMediaRepairJob()
  if (existingJob?.status === 'running') {
    return {
      started: false,
      reason: 'already_running',
      jobId: existingJob.jobId,
      enqueuedCount: 0,
      excerptCount: 0,
      imageCount: 0
    }
  }

  const ownerId = await getCurrentOwnerId()
  const inventory = await scanInventoryFresh(ownerId)
  if (inventory.imageCount === 0) {
    await writeInventoryCacheWithFingerprint({
      ownerId,
      vaultRevision: await readVaultRevision(),
      excerptCount: 0,
      imageCount: 0
    })
    await clearExcerptMediaRepairJob()
    return {
      started: false,
      reason: 'nothing_to_repair',
      jobId: null,
      enqueuedCount: 0,
      excerptCount: 0,
      imageCount: 0
    }
  }

  const trackedRefIds: string[] = []
  const toPut: MemoryMediaRefRecord[] = []
  let enqueuedCount = 0

  for (const item of inventory.items) {
    const existingRefs = await memoryMediaRepository.listRefsByItem(ownerId, item.memoryItemId)
    const byKey = new Map(existingRefs.map(ref => [ref.refKey, ref]))

    for (const need of item.images) {
      const existingRef = byKey.get(need.refKey)
      if (existingRef) {
        if (existingRef.status === 'pending' || existingRef.status === 'fetching') {
          trackedRefIds.push(existingRef.id)
          continue
        }
        if (existingRef.status === 'failed') {
          const ok = await memoryMediaRepository.requeueFailedRef(existingRef.id)
          if (ok) {
            trackedRefIds.push(existingRef.id)
            enqueuedCount += 1
          }
          continue
        }
      }

      // 无 ref：用完整 pending 构建后只取本 need 对应行
      const built = await buildExcerptMediaPendingRefs({
        ownerId,
        memoryItemId: item.memoryItemId,
        selectedText: item.selectedText
      })
      const match = built.find(ref => ref.refKey === need.refKey)
      if (!match) {
        continue
      }
      // 仅入队 https pending；其它状态（overflow failed 等）也跟踪
      toPut.push(match)
      trackedRefIds.push(match.id)
      if (match.status === 'pending') {
        enqueuedCount += 1
      }
    }
  }

  if (toPut.length > 0) {
    await memoryMediaRepository.putRefsMany(toPut)
  }

  const nowIso = new Date().toISOString()
  const jobId = newJobId()
  await writeExcerptMediaRepairJob({
    jobId,
    ownerId,
    status: 'running',
    trackedRefIds: [...new Set(trackedRefIds)],
    startedAt: nowIso,
    updatedAt: nowIso
  })
  await clearExcerptMediaRepairInventoryCache()

  if (enqueuedCount > 0) {
    kickExcerptMediaQueue()
  }

  logger.info('Memory', '存量媒体一键修复已启动', {
    jobId,
    enqueuedCount,
    tracked: trackedRefIds.length,
    excerptCount: inventory.excerptCount,
    imageCount: inventory.imageCount
  })

  return {
    started: true,
    jobId,
    enqueuedCount,
    excerptCount: inventory.excerptCount,
    imageCount: inventory.imageCount
  }
}

/** 读进度；running 且剩余为 0 时落 completed（失败>0 不归零盘点缓存）。 */
export async function getExcerptMediaRepairProgress(): Promise<ExcerptMediaRepairProgress> {
  const job = await readExcerptMediaRepairJob()
  if (!job) {
    return {
      jobId: null,
      status: 'idle',
      total: 0,
      completed: 0,
      failed: 0,
      remaining: 0,
      failureBuckets: [],
      goneCount: 0,
      authRequiredCount: 0
    }
  }

  const summary = summarizeRepairTrackedRefs(await loadTrackedRepairRefs(job.trackedRefIds))
  const status = await finalizeRepairJobIfDrained(job, summary)

  return {
    jobId: job.jobId,
    status,
    ...summary
  }
}

/**
 * 取消：删掉仍 pending 的跟踪 ref（未开始），fetching 继续；状态 → cancelled。
 */
export async function cancelExcerptMediaRepair(): Promise<{
  cancelled: boolean
  deletedPending: number
}> {
  const job = await readExcerptMediaRepairJob()
  if (!job || job.status !== 'running') {
    return { cancelled: false, deletedPending: 0 }
  }

  const deletedPending = await memoryMediaRepository.deletePendingRefsByIds(job.trackedRefIds)
  const nowIso = new Date().toISOString()
  await writeExcerptMediaRepairJob({
    ...job,
    status: 'cancelled',
    updatedAt: nowIso
  })
  await clearExcerptMediaRepairInventoryCache()

  logger.info('Memory', '存量媒体一键修复已取消', {
    jobId: job.jobId,
    deletedPending
  })

  return { cancelled: true, deletedPending }
}

/** 本机媒体用量（meta；缺则 recount）。 */
export async function getMemoryMediaUsage(): Promise<{
  totalBytes: number
  blobCount: number
  softQuotaBytes: number
  softQuotaWarnedAt: string | null
  overSoftQuota: boolean
}> {
  const ownerId = await getCurrentOwnerId()
  let meta = await memoryMediaRepository.getMeta(ownerId)
  if (!meta) {
    meta = await memoryMediaRepository.recountMeta(ownerId)
  }
  const overSoftQuota = meta.totalBytes > MEMORY_MEDIA_SOFT_QUOTA_BYTES
  return {
    totalBytes: meta.totalBytes,
    blobCount: meta.blobCount,
    softQuotaBytes: MEMORY_MEDIA_SOFT_QUOTA_BYTES,
    softQuotaWarnedAt: meta.softQuotaWarnedAt,
    overSoftQuota
  }
}

/** 清理可重建 page preview 缓存（不清用户摘录图）。 */
export async function clearPagePreviewCacheForCurrentOwner(): Promise<{ cleared: number }> {
  const ownerId = await getCurrentOwnerId()
  const cleared = await pagePreviewRepository.clearOwner(ownerId)
  logger.info('Memory', '已清理 page preview 缓存', { ownerId, cleared })
  return { cleared }
}
