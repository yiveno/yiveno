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
  pullRemoteMemoryItems,
  replaceRemoteWithLocalItems
} from '@/infrastructure/messaging/memory-sync-api-client'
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

export async function handleSyncMergeLocalAndRemote(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<
  | { ok: true; mergedCount: number; backupId: string }
  | { ok: false; errorCode: AccountSyncErrorCode; error?: string }
> {
  const startedAt = flowStart('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE')
  const alignTotal = progress?.alignProgressTotal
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
    const localItems = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    // 检查点：本机枚举完成（真实步；整包 pull 前可见条）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_merge', localItems.length, alignTotal)
    }
    // pull 为对齐子步：并入 align_merge 计数，不单独 phase_only
    const remoteRaw = await pullRemoteMemoryItems(token.accessToken)
    const remoteParsed = parseCloudItems(remoteRaw)

    // status 显示有云端数据，但 pull/Zod 解析后为空 → 禁止继续（否则会用本机 5 条盖掉云）
    if (remoteStatus.remoteCount > 0 && remoteParsed.length === 0) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('pull_empty_mismatch'))
      return {
        ok: false,
        errorCode: 'SYNC_MERGE_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (remoteRaw.length > 0 && remoteParsed.length < remoteRaw.length) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('pull_parse_dropped'))
      return {
        ok: false,
        errorCode: 'SYNC_MERGE_FAILED',
        error: `pull_parse_dropped:${remoteRaw.length - remoteParsed.length}`
      }
    }

    // ADR-017：仅摘录参与云侧并集；本机 bookmark 保留在 merged 内但不出站
    const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)
    // 检查点：云端 pull 完成（整包请求结束跳变；分子=本机+云侧已见上界内真实量）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint(
        'align_merge',
        localItems.length + remoteItems.length,
        alignTotal
      )
    }
    const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, binding.accountId)
    if (merged.length < remoteItems.length || merged.length < localItems.length) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('merge_shrunk'))
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'merge_shrunk' }
    }
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_merge', merged.length, alignTotal)
    }

    const outbound = filterCloudSyncableMemoryItems(merged)
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_replace_gate', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    const remoteCountBeforeReplace = (await fetchRemoteSyncStatus(token.accessToken)).remoteCount
    const shrinkGate = gateReplaceDestructiveShrink({
      remoteCountAtPull: remoteStatus.remoteCount,
      remoteCountBeforeReplace,
      outboundCount: outbound.length
    })
    if (!shrinkGate.proceed) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error(shrinkGate.reason))
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: shrinkGate.reason }
    }
    const result = await replaceRemoteWithLocalItems(token.accessToken, outbound, {
      ...(shrinkGate.allowDestructiveShrink ? { allowDestructiveShrink: true } : {})
    })
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_idb', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    const mergedForPersist = scrubMemoryItemsForPersist(merged)
    await memoryItemRepository.replaceOwnerItems(binding.accountId, mergedForPersist)
    // 云端并集写回本机后 bump，可见壳（Side Panel / Vault）重探，避免卡空态
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('MemorySync', '库修订信号更新失败', error)
    })
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    const maxRemoteUpdatedAt =
      remoteItems.length > 0
        ? remoteItems.reduce(
            (max, item) => (item.updatedAt > max ? item.updatedAt : max),
            remoteItems[0]!.updatedAt
          )
        : undefined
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

    flowOk('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, {
      localCount: localItems.length,
      remoteCount: remoteItems.length,
      mergedCount: merged.length,
      backupId: result.backupId
    })
    return { ok: true, mergedCount: merged.length, backupId: result.backupId }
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
 * 为增量同步装载本机参与 LWW / push 的条目。
 * - 无 lastPushedAt：全表（含软删）
 * - 有水位：by_owner_updated 增量 + 远程 id 点查补齐（保证结果集与全量 merge 等价）
 */
export async function loadLocalItemsForIncrementalSync(input: {
  accountId: string
  lastPushedAt: string | undefined
  remoteItems: readonly MemoryItem[]
}): Promise<MemoryItem[]> {
  const localById = new Map<string, MemoryItem>()

  if (!input.lastPushedAt) {
    const all = await memoryItemRepository.listAllByOwnerId(input.accountId, {
      includeDeleted: true
    })
    for (const item of all) {
      localById.set(item.id, item)
    }
  } else {
    const incremental = await memoryItemRepository.listByOwnerUpdatedAfter(
      input.accountId,
      input.lastPushedAt,
      { includeDeleted: true }
    )
    for (const item of incremental) {
      localById.set(item.id, item)
    }
    for (const remote of input.remoteItems) {
      if (localById.has(remote.id)) {
        continue
      }
      const existing = await memoryItemRepository.getById(remote.id, input.accountId, {
        includeDeleted: true
      })
      if (existing) {
        localById.set(existing.id, existing)
      }
    }
  }

  return [...localById.values()]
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
