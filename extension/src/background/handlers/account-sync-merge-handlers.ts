/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { PushDeadLetters } from '@/core/identity/sync-push-dead-letter'
import { isPushDeadLetterBlocking } from '@/core/identity/sync-push-dead-letter'
import { scrubMemoryItemsForPersist } from '@/core/memory/enrich-memory-clues'
import { gateReplaceDestructiveShrink } from '@/core/memory/gate-replace-destructive-shrink'
import {
  filterCloudSyncableMemoryItems,
  isCloudSyncableMemoryItem
} from '@/core/memory/memory-item-type'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import type { AccountSyncErrorCode } from '@/core/messaging/account-sync-messages'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import {
  memoryItemRepository,
  type ListPageByUpdatedAtCursorResult,
  type MemoryItemUpdatedAtCursor
} from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import {
  fetchRemoteSyncStatus,
  pullRemoteMemoryItemsPage
} from '@/infrastructure/messaging/memory-sync-api-client'
import { pushRemoteMemoryItemsResilient } from '@/infrastructure/messaging/memory-sync-push-resilient'
import {
  parseCloudItems,
  reportSyncDeviceWatermarkBestEffort,
  requireAccessToken
} from '@/background/handlers/account-sync-shared'
import type { MemorySyncGeneration } from '@/background/handlers/account-sync-lifecycle'
import {
  getMemorySyncEnableEpoch,
  remapLocalProfileCatchingPreferenceLimit,
  reportAlignSegmentCheckpoint,
  resolveSyncPullFailureCode,
  shouldDiscardStaleMemorySyncWrite
} from '@/background/handlers/account-sync-lifecycle'
import type { MemoryPullCursor } from '@/core/identity/sync-prefs'

/** align_merge 分页/分批上限（与 pull/push 单批 200 对齐，保证内存严格有界）。 */
export const ALIGN_MERGE_BATCH_SIZE = 200
/**
 * 跳过无需回推的远端胜出/平局 id 集合上限；
 * 超限时降级为幂等服务端 LWW upsert，保证极端大库下内存仍有界。
 */
const ALIGN_MERGE_REMOTE_SKIP_SET_MAX = 100_000
/** 防游标死循环的页数安全阀。 */
const ALIGN_MERGE_PAGE_GUARD_MAX = 100_000

/**
 * 本机 ∪ 云端双边对齐（分页化 · 9-102-2）：
 * 1) 游标分页 pull 云端，逐页按 id 点查本机做 LWW 合并（含墓碑；同刻保云）并增量 putMany 落 IDB（绝不 replaceOwnerItems 整桶清空）；
 * 2) 保留 pull 空 / 解析丢条 / merge_shrunk / shrink gate（二次 status 复核）与全链路代际校验；
 * 3) 本地按 (updatedAt, id) 复合游标分批读取（≤200），仅本机胜出/独有摘录走既有 pushRemoteMemoryItemsResilient 分批上云（非破坏性 LWW upsert，书签永不出站）。
 */
export async function handleSyncMergeLocalAndRemote(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<
  | { ok: true; mergedCount: number; backupId: string }
  | { ok: false; errorCode: AccountSyncErrorCode; error?: string }
> {
  const startedAt = flowStart('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE')
  const alignTotal = progress?.alignProgressTotal
  let lastReportedProcessed = 0
  const reportMonotonicProgress = async (processed: number): Promise<void> => {
    if (alignTotal == null) {
      return
    }
    const next = Math.max(
      lastReportedProcessed,
      Math.min(Math.max(0, Math.floor(processed)), alignTotal)
    )
    lastReportedProcessed = next
    await reportAlignSegmentCheckpoint('align_merge', next, alignTotal)
  }

  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    const gen: MemorySyncGeneration = generation ?? {
      accountIdAtStart: binding.accountId,
      epochAtStart: getMemorySyncEnableEpoch()
    }
    if (binding.accountId !== gen.accountIdAtStart) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }

    const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_remap', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    // 偏好超限只记阻断态；merge 本路径不跑 asset，摘录对齐照常
    await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: gen,
      discardResource: 'sync_merge_remap_limit'
    })

    // 轻量计数本机同步面与全量条目数（游标计数，不物化全表）
    const localSyncableBeforePull = await countLocalPushCandidates({
      accountId: binding.accountId
    })
    const localTotalBeforePull =
      typeof memoryItemRepository.countByOwnerId === 'function'
        ? await memoryItemRepository.countByOwnerId(binding.accountId, { includeDeleted: true })
        : localSyncableBeforePull

    // 阶段 1：云端游标分页 pull → 逐页按 id 点查本机做 LWW 合并并 putMany 落 IDB
    let pullCursor: MemoryPullCursor | undefined
    let pulledRemoteCount = 0
    let remoteOnlyCount = 0
    let maxRemoteUpdatedAt: string | undefined
    let didWriteLocalIdb = false
    const remoteWonOrTiedIds = new Set<string>()
    let pullPageGuard = 0

    for (;;) {
      const page = await pullRemoteMemoryItemsPage(
        token.accessToken,
        pullCursor ? { cursor: pullCursor } : {}
      )
      const pageParsed = parseCloudItems(page.items)
      if (page.items.length > 0 && pageParsed.length < page.items.length) {
        flowFail(
          'MemorySync',
          'SYNC_MERGE_LOCAL_REMOTE',
          startedAt,
          new Error('pull_parse_dropped')
        )
        return {
          ok: false,
          errorCode: 'SYNC_MERGE_FAILED',
          error: `pull_parse_dropped:${page.items.length - pageParsed.length}`
        }
      }

      // ADR-017：仅摘录参与云侧并集；本机 bookmark 原地保留且永不出站
      const pageRemote = filterCloudSyncableMemoryItems(pageParsed)
      pulledRemoteCount += pageRemote.length
      for (const item of pageRemote) {
        if (maxRemoteUpdatedAt == null || item.updatedAt > maxRemoteUpdatedAt) {
          maxRemoteUpdatedAt = item.updatedAt
        }
      }

      if (pageRemote.length > 0) {
        const localSlice = await loadLocalItemsByIdsForPullPage({
          accountId: binding.accountId,
          remoteItems: pageRemote
        })
        const localById = new Map(localSlice.map(item => [item.id, item]))
        const remoteByIdPage = new Map(pageRemote.map(item => [item.id, item]))
        const pageMerged = mergeMemoryItemsByUpdatedAt(localSlice, pageRemote, binding.accountId)

        const changedLocally: MemoryItem[] = []
        for (const item of pageMerged) {
          const prev = localById.get(item.id)
          const remote = remoteByIdPage.get(item.id)
          if (!prev) {
            remoteOnlyCount += 1
            if (remoteWonOrTiedIds.size < ALIGN_MERGE_REMOTE_SKIP_SET_MAX) {
              remoteWonOrTiedIds.add(item.id)
            }
            changedLocally.push(item)
            continue
          }
          if (remote && prev.updatedAt > remote.updatedAt) {
            // 本机严格较新：本机胜出，待阶段 2 分批推上云；仅 ownerId 需规范化时写 IDB
            if (prev.ownerId !== binding.accountId) {
              changedLocally.push(item)
            }
            continue
          }
          // 云端较新或同刻平局（平局保云）：云端已是胜出态，阶段 2 跳过回推
          if (remoteWonOrTiedIds.size < ALIGN_MERGE_REMOTE_SKIP_SET_MAX) {
            remoteWonOrTiedIds.add(item.id)
          }
          changedLocally.push(item)
        }

        if (changedLocally.length > 0) {
          if (await shouldDiscardStaleMemorySyncWrite('sync_merge_idb', gen)) {
            return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
          }
          await memoryItemRepository.putMany(scrubMemoryItemsForPersist(changedLocally))
          didWriteLocalIdb = true
        }
      }

      if (pulledRemoteCount > 0) {
        await reportMonotonicProgress(pulledRemoteCount)
      }

      if (!page.hasMore || !page.nextCursor) {
        break
      }
      pullCursor = page.nextCursor
      pullPageGuard += 1
      if (pullPageGuard > ALIGN_MERGE_PAGE_GUARD_MAX) {
        throw new Error('align_merge_pull_page_guard_exceeded')
      }
    }

    // status 显示有云端数据，但 pull/Zod 解析后为空 → 禁止继续（防盖云）
    if (remoteStatus.remoteCount > 0 && pulledRemoteCount === 0) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('pull_empty_mismatch'))
      return {
        ok: false,
        errorCode: 'SYNC_MERGE_FAILED',
        error: 'pull_empty_mismatch'
      }
    }

    const unionSyncableCount = localSyncableBeforePull + remoteOnlyCount
    if (unionSyncableCount < pulledRemoteCount || unionSyncableCount < localSyncableBeforePull) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('merge_shrunk'))
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'merge_shrunk' }
    }

    // 阶段 2 前门禁：代际校验 + shrink gate 二次 status 复核（并发条数漂移即拒绝上云）
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_replace_gate', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    const remoteCountBeforePush = (await fetchRemoteSyncStatus(token.accessToken)).remoteCount
    const shrinkGate = gateReplaceDestructiveShrink({
      remoteCountAtPull: remoteStatus.remoteCount,
      remoteCountBeforeReplace: remoteCountBeforePush,
      outboundCount: unionSyncableCount
    })
    if (!shrinkGate.proceed) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error(shrinkGate.reason))
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: shrinkGate.reason }
    }

    // 阶段 2：本地按 (updatedAt, id) 复合游标分批读取（≤200），本机胜出/独有摘录走增量 push 分批上云
    let readCursor: MemoryItemUpdatedAtCursor | null = null
    let scannedLocalForPush = 0
    let totalPushedWritten = 0
    let pushPageGuard = 0

    for (;;) {
      const page = await readLocalPushBatchPage({
        accountId: binding.accountId,
        cursor: readCursor,
        limit: ALIGN_MERGE_BATCH_SIZE
      })
      if (page.items.length === 0) {
        break
      }

      const batchToPush = filterCloudSyncableMemoryItems(page.items)
        .filter(item => !remoteWonOrTiedIds.has(item.id))
        .map(item =>
          item.ownerId === binding.accountId ? item : { ...item, ownerId: binding.accountId }
        )

      if (batchToPush.length > 0) {
        if (await shouldDiscardStaleMemorySyncWrite('sync_merge_push', gen)) {
          return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
        }
        const batchResult = await pushRemoteMemoryItemsResilient(token.accessToken, batchToPush)
        totalPushedWritten += batchResult.written
      }

      scannedLocalForPush += page.items.length
      await reportMonotonicProgress(pulledRemoteCount + scannedLocalForPush)

      if (!page.hasMore || !page.nextCursor) {
        break
      }
      readCursor = page.nextCursor
      pushPageGuard += 1
      if (pushPageGuard > ALIGN_MERGE_PAGE_GUARD_MAX) {
        throw new Error('align_merge_push_page_guard_exceeded')
      }
    }

    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }

    // 云端并集写回本机后 bump，可见壳（Side Panel / Vault）重探，避免卡空态
    if (didWriteLocalIdb) {
      void bumpMemoryVaultRevision().catch(error => {
        logger.warn('MemorySync', '库修订信号更新失败', error)
      })
    }

    const pushClock = new Date().toISOString()
    await patchSyncPrefs({
      enabled: true,
      lastPushedAt: pushClock,
      ...(maxRemoteUpdatedAt ? { lastPulledAt: maxRemoteUpdatedAt } : {})
    })
    await reportSyncDeviceWatermarkBestEffort(token.accessToken, maxRemoteUpdatedAt ?? pushClock)
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_merge', alignTotal, alignTotal)
    }

    const mergedCount = localTotalBeforePull + remoteOnlyCount
    flowOk('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, {
      localCount: localTotalBeforePull,
      remoteCount: pulledRemoteCount,
      mergedCount,
      pushedCount: totalPushedWritten,
      backupId: ''
    })
    return { ok: true, mergedCount, backupId: '' }
  } catch (error) {
    flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, error)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(error, 'SYNC_MERGE_FAILED'),
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * pull 单页落盘前按 remote id 点查本机命中行（内存严格有界于单页 remote 条数，禁全表读）。
 */
export async function loadLocalItemsByIdsForPullPage(input: {
  accountId: string
  remoteItems: readonly MemoryItem[]
}): Promise<MemoryItem[]> {
  if (input.remoteItems.length === 0) {
    return []
  }
  const ids = [...new Set(input.remoteItems.map(item => item.id))]
  if (typeof memoryItemRepository.getManyByIds === 'function') {
    return memoryItemRepository.getManyByIds(ids, input.accountId, { includeDeleted: true })
  }
  const found: MemoryItem[] = []
  for (const id of ids) {
    const existing = await memoryItemRepository.getById(id, input.accountId, {
      includeDeleted: true
    })
    if (existing) {
      found.push(existing)
    }
  }
  return found
}

function compareUpdatedAtCursorAsc(
  a: { updatedAt: string; id: string },
  b: { updatedAt: string; id: string }
): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt < b.updatedAt ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * 增量 / 首次大同步 push 本地按 (updatedAt, id) 复合游标读单批。
 * 生产与 fake-indexeddb 恒走 `listPageByUpdatedAtCursor`；仅当历史单测局部 mock 缺该方法时回退切片适配。
 */
export async function readLocalPushBatchPage(input: {
  accountId: string
  cursor?: MemoryItemUpdatedAtCursor | null
  updatedAtGte?: string
  limit: number
}): Promise<ListPageByUpdatedAtCursorResult> {
  if (typeof memoryItemRepository.listPageByUpdatedAtCursor === 'function') {
    return memoryItemRepository.listPageByUpdatedAtCursor({
      ownerId: input.accountId,
      cursor: input.cursor ?? null,
      ...(input.updatedAtGte ? { updatedAtGte: input.updatedAtGte } : {}),
      limit: input.limit,
      includeDeleted: true,
      syncableOnly: true
    })
  }

  // 仅兼容局部 mock memoryItemRepository 的历史单测
  const lowerBound = input.cursor?.updatedAt ?? input.updatedAtGte
  const raw = lowerBound
    ? await memoryItemRepository.listByOwnerUpdatedAfter(input.accountId, lowerBound, {
        includeDeleted: true
      })
    : await memoryItemRepository.listAllByOwnerId(input.accountId, { includeDeleted: true })
  const sorted = raw
    .filter(item => isCloudSyncableMemoryItem(item))
    .sort(compareUpdatedAtCursorAsc)
    .filter(item => {
      if (input.cursor) {
        return compareUpdatedAtCursorAsc(item, input.cursor) > 0
      }
      if (input.updatedAtGte) {
        return item.updatedAt >= input.updatedAtGte
      }
      return true
    })

  const limit = Math.max(0, Math.trunc(input.limit))
  const hasMore = sorted.length > limit
  const items = hasMore ? sorted.slice(0, limit) : sorted
  const last = items[items.length - 1]
  return {
    items,
    nextCursor: hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : null,
    hasMore
  }
}

/**
 * 统计 push 段真实候选总数（供进度分母使用，不造假分母、不物化全表）。
 */
export async function countLocalPushCandidates(input: {
  accountId: string
  cursor?: MemoryItemUpdatedAtCursor | null
  updatedAtGte?: string
  pushDeadLetters?: PushDeadLetters
}): Promise<number> {
  if (typeof memoryItemRepository.countSyncablePushCandidates === 'function') {
    return memoryItemRepository.countSyncablePushCandidates({
      ownerId: input.accountId,
      cursor: input.cursor ?? null,
      ...(input.updatedAtGte ? { updatedAtGte: input.updatedAtGte } : {}),
      ...(input.pushDeadLetters ? { pushDeadLetters: input.pushDeadLetters } : {})
    })
  }

  // 仅兼容局部 mock memoryItemRepository 的历史单测
  const lowerBound = input.cursor?.updatedAt ?? input.updatedAtGte
  const raw = lowerBound
    ? await memoryItemRepository.listByOwnerUpdatedAfter(input.accountId, lowerBound, {
        includeDeleted: true
      })
    : await memoryItemRepository.listAllByOwnerId(input.accountId, { includeDeleted: true })

  let count = 0
  for (const item of raw) {
    if (!isCloudSyncableMemoryItem(item)) {
      continue
    }
    if (input.cursor) {
      if (compareUpdatedAtCursorAsc(item, input.cursor) <= 0) {
        continue
      }
    } else if (input.updatedAtGte && item.updatedAt < input.updatedAtGte) {
      continue
    }
    if (isPushDeadLetterBlocking(input.pushDeadLetters?.[item.id], item.updatedAt)) {
      continue
    }
    count += 1
  }
  return count
}
