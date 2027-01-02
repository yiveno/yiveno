/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { scrubMemoryItemsForPersist } from '@/core/memory/enrich-memory-clues'
import { gateReplaceDestructiveShrink } from '@/core/memory/gate-replace-destructive-shrink'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import type {
  SyncReplaceWithLocalResponse,
  SyncReplaceWithRemoteResponse
} from '@/core/messaging/account-sync-messages'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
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

export async function handleSyncReplaceWithLocal(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<SyncReplaceWithLocalResponse> {
  const startedAt = flowStart('MemorySync', 'SYNC_REPLACE_WITH_LOCAL')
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
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }

    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_remap', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }
    // 偏好超限只记阻断态；replace 本路径不跑 asset，摘录盖云照常
    await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: gen,
      discardResource: 'sync_replace_local_remap_limit'
    })
    const items = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    // 检查点：本机枚举完成（整包 replace 前可见条）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_local', items.length, alignTotal)
    }
    const outbound = filterCloudSyncableMemoryItems(items)

    // 本机同步面为空时：云端有数 → 拒；两边皆空 → 跳过写云（无备份）
    if (outbound.length === 0) {
      const remote = await fetchRemoteSyncStatus(token.accessToken)
      if (remote.remoteCount > 0) {
        flowFail(
          'MemorySync',
          'SYNC_REPLACE_WITH_LOCAL',
          startedAt,
          new Error('SYNC_REPLACE_LOCAL_EMPTY')
        )
        return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_EMPTY' }
      }
      if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_empty_prefs', gen)) {
        return {
          ok: false,
          errorCode: 'SYNC_REPLACE_LOCAL_FAILED',
          error: 'generation_invalidated'
        }
      }
      await patchSyncPrefs({ enabled: true })
      if (alignTotal != null) {
        await reportAlignSegmentCheckpoint('align_local', alignTotal, alignTotal)
      }
      flowOk('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, {
        written: 0,
        skippedEmptyBoth: true
      })
      return { ok: true, written: 0, backupId: '' }
    }

    const remoteCountAtPull = (await fetchRemoteSyncStatus(token.accessToken)).remoteCount
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_replace_gate', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }
    const remoteCountBeforeReplace = (await fetchRemoteSyncStatus(token.accessToken)).remoteCount
    const shrinkGate = gateReplaceDestructiveShrink({
      remoteCountAtPull,
      remoteCountBeforeReplace,
      outboundCount: outbound.length
    })
    if (!shrinkGate.proceed) {
      flowFail('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, new Error(shrinkGate.reason))
      return {
        ok: false,
        errorCode: 'SYNC_REPLACE_LOCAL_FAILED',
        error: shrinkGate.reason
      }
    }
    const result = await replaceRemoteWithLocalItems(token.accessToken, outbound, {
      ...(shrinkGate.allowDestructiveShrink ? { allowDestructiveShrink: true } : {})
    })
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }
    await patchSyncPrefs({
      enabled: true,
      lastPushedAt: new Date().toISOString()
    })
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_local', alignTotal, alignTotal)
    }

    flowOk('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, result)
    return { ok: true, written: result.written, backupId: result.backupId }
  } catch (error) {
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, error)
    const remoteDenied = error instanceof Error && error.message === 'empty_local_replace_denied'
    return {
      ok: false,
      errorCode: remoteDenied ? 'SYNC_REPLACE_LOCAL_EMPTY' : 'SYNC_REPLACE_LOCAL_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 云盖本机对齐（仅 SET_SYNC_ENABLED 内部；策略 B） */
export async function handleSyncReplaceWithRemote(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<SyncReplaceWithRemoteResponse> {
  const startedAt = flowStart('MemorySync', 'SYNC_REPLACE_WITH_REMOTE')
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
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }

    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_remap', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }
    // 偏好超限只记阻断态；replace 本路径不跑 asset，云盖本机照常
    const localRemap = await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: gen,
      discardResource: 'sync_replace_remote_remap_limit'
    })
    const localItems = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    const remoteRaw = await pullRemoteMemoryItems(token.accessToken)
    const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
    const remoteParsedRaw = parseCloudItems(remoteRaw)

    // status 有数但 Zod 解析为空 → 禁止写本机（与 merge / 增量全量 pull 对齐）
    if (remoteStatus.remoteCount > 0 && remoteParsedRaw.length === 0) {
      flowFail(
        'MemorySync',
        'SYNC_REPLACE_WITH_REMOTE',
        startedAt,
        new Error('pull_empty_mismatch')
      )
      return {
        ok: false,
        errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (remoteRaw.length > 0 && remoteParsedRaw.length < remoteRaw.length) {
      flowFail('MemorySync', 'SYNC_REPLACE_WITH_REMOTE', startedAt, new Error('pull_parse_dropped'))
      return {
        ok: false,
        errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
        error: `pull_parse_dropped:${remoteRaw.length - remoteParsedRaw.length}`
      }
    }

    const remoteParsed = remoteParsedRaw.map(item => ({
      ...item,
      ownerId: binding.accountId
    }))
    // ADR-017：只应用远程摘录；与本机并集以保留本机书签
    const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)
    // 检查点 1：pull 完成（并入 align_remote，不另开 pull phase）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_remote', remoteItems.length, alignTotal)
    }
    const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, binding.accountId)

    // 有 pending 摘录时不得静默清空 localProfile 桶；偏好超限未 remap 完亦不得 purge 源桶
    if (
      !localRemap.preferenceMergeBlocked &&
      profile.localProfileId !== binding.accountId &&
      (localRemap.remapped || localRemap.activeExcerptCount === 0)
    ) {
      if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_purge', gen)) {
        return {
          ok: false,
          errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
          error: 'generation_invalidated'
        }
      }
      // 本地档已 remap 或无 pending 摘录：整桶销毁残留派生（非同步合并面）
      await purgeOwnerLocalData(profile.localProfileId, {
        clearGlobalPrivacyCaches: false
      })
    }
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_idb', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }
    // 条目替换；裁剪图 / 页预览 / 画像事实保留，仅联动清被移除条目派生
    const written = await memoryItemRepository.replaceOwnerItems(
      binding.accountId,
      scrubMemoryItemsForPersist(merged)
    )
    // 云盖本机写回后 bump（含云端真 0 条），可见壳重探并收起同步中空态
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('MemorySync', '库修订信号更新失败', error)
    })
    const now = new Date().toISOString()
    // 水位取云端同步面最大 updatedAt；无同步面条目时写墙钟
    const lastPulledAt =
      remoteItems.length > 0
        ? remoteItems.reduce(
            (max, item) => (item.updatedAt > max ? item.updatedAt : max),
            remoteItems[0]!.updatedAt
          )
        : now
    // 本路径不出站 push。对齐后若无「相对云端仍待推」的同步面条目，推进 lastPushedAt，
    // 否则卸载警告会把刚拉回的摘录全算 pending（新装 lastPushedAt=null → 全量待推）。
    // 空出站水位口径与增量成功分支一致：无待推 → 对齐完成墙钟 now。
    const remoteById = new Map(remoteItems.map(item => [item.id, item]))
    const pendingOutbound = filterCloudSyncableMemoryItems(merged).filter(item => {
      const remote = remoteById.get(item.id)
      return !remote || item.updatedAt > remote.updatedAt
    })
    const lastPushedAt = pendingOutbound.length === 0 ? now : undefined
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }
    await patchSyncPrefs({
      enabled: true,
      lastPulledAt,
      ...(lastPushedAt ? { lastPushedAt } : {})
    })
    await reportSyncDeviceWatermarkBestEffort(token.accessToken, lastPulledAt)
    // 检查点 2：写回完成 → align band 满
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_remote', alignTotal, alignTotal)
    }

    flowOk('MemorySync', 'SYNC_REPLACE_WITH_REMOTE', startedAt, {
      written,
      remoteSyncable: remoteItems.length,
      remoteParsed: remoteParsed.length,
      lastPulledAt,
      ...(lastPushedAt ? { lastPushedAt } : { pendingOutbound: pendingOutbound.length })
    })
    return { ok: true, written }
  } catch (error) {
    await maybeEnqueueFormalSession401Remap(error)
    flowFail('MemorySync', 'SYNC_REPLACE_WITH_REMOTE', startedAt, error)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(error, 'SYNC_REPLACE_REMOTE_FAILED'),
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}
