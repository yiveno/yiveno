import type { ResilientPushResult } from '@/infrastructure/messaging/memory-sync-push-resilient'
import type { SyncPrefs } from '@/core/identity/sync-prefs'
import type { MemoryItem } from '@/core/memory/memory-item'
/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { runIncrementalPreferenceAssetSync } from '@/application/sync/preference-asset-sync'
import { scrubMemoryItemsForPersist } from '@/core/memory/enrich-memory-clues'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import { computeNextPushedAtFromContinuousPrefix } from '@/core/memory/compute-next-pushed-at'
import { selectMemoryItemsToPush } from '@/core/memory/select-memory-items-to-push'
import { scheduleEmbeddingMaintenanceAfterCloudPull } from '@/application/memory/ensure-memory-embedding-maintenance'
import type { RunIncrementalMemorySyncResponse } from '@/core/messaging/account-sync-messages'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import { maybeEnqueueFormalSession401Remap } from '@/application/auth/formal-session-401-remap'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { buildNextPushBackoff, isPushBackoffActive } from '@/core/identity/sync-push-backoff'
import { reconcilePushDeadLetters } from '@/core/identity/sync-push-dead-letter'
import {
  getSyncPrefs,
  patchSyncPrefs,
  setSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'
import { SyncPrefsSchema } from '@/core/identity/sync-prefs'
import { enforceSyncRequiresPro } from '@/infrastructure/identity/subscription-service'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { runMediaRefPullRound } from '@/application/sync/media-byte-sync-pull'
import { kickMediaDownloadQueue } from '@/application/sync/media-download-queue'
import { kickMediaUploadQueue } from '@/application/sync/media-upload-queue'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import {
  fetchRemoteSyncStatus,
  pullRemoteMemoryItems
} from '@/infrastructure/messaging/memory-sync-api-client'
import {
  isPushAuthLinkageFailure,
  isTransientPushFailure,
  MemorySyncPushPartialTransientError,
  pushRemoteMemoryItemsResilient
} from '@/infrastructure/messaging/memory-sync-push-resilient'
import { parseCloudItems, requireAccessToken } from '@/background/handlers/account-sync-shared'

import { loadLocalItemsForIncrementalSync } from '@/background/handlers/account-sync-merge-handlers'
import {
  applyIsolatedToDeadLetters,
  isMemorySyncGenerationValid,
  isPullDeterministicStopFailure,
  isPullTransientFailure,
  persistSyncPrefsAfterPush,
  remapLocalProfileCatchingPreferenceLimit,
  reportCountedSegmentCheckpoint,
  reportCountedSegmentOpen,
  resolveSyncPullFailureCode,
  shouldDiscardStaleMemorySyncWrite
} from '@/background/handlers/account-sync-lifecycle'

export async function runIncrementalMemorySync(generation: {
  accountIdAtStart: string
  epochAtStart: number
  skipPreferenceAssetSync?: boolean
  /** 对齐后紧跟：未知分母 / 空段不得 clearProgressCounts 抹掉已有 counted */
  carryProgress?: boolean
  /** 用户主动同步将阻塞等待媒体：勿与 wait 并行 kick 后台队列 */
  deferMediaQueueKick?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
  const startedAt = flowStart('MemorySync', 'INCREMENTAL_SYNC')
  try {
    if (!readBrowserOnline()) {
      return { ok: false, errorCode: 'SYNC_INCREMENTAL_OFFLINE' }
    }

    const [binding, syncPrefs, profile, token] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])

    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    if (!syncPrefs.enabled) {
      flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, { skipped: true, reason: 'disabled' })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'sync_disabled'
      }
    }
    // P1-09：pushBackoff 只跳过 push；pull / asset 仍跑（手动路径已在 wrap 清退避）
    const skipPushDueToBackoff = isPushBackoffActive(syncPrefs.pushBackoff, Date.now())
    if (skipPushDueToBackoff) {
      logger.info('MemorySync', 'push 退避未到期：本轮跳过 push，仍跑 pull/asset', {
        nextRetryAt: syncPrefs.pushBackoff?.nextRetryAt ?? null
      })
    }
    if (binding.accountId !== generation.accountIdAtStart) {
      flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, {
        skipped: true,
        reason: 'account_switched'
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }

    if (
      await shouldDiscardStaleMemorySyncWrite('sync_incremental_remap', {
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      })
    ) {
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }
    const incrementalRemap = await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: {
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      },
      discardResource: 'sync_incremental_remap_limit'
    })
    const skipAssetDueToRemapBlock = incrementalRemap.preferenceMergeBlocked

    const since = syncPrefs.lastPulledAt
    // pull 开段 counted：全量用 status.remoteCount（含 0=确认空段）；增量 since 分母不可知 → null 短暂 unknown
    let pullKnownTotal: number | null = null
    if (!since) {
      try {
        const remoteStatusBefore = await fetchRemoteSyncStatus(token.accessToken)
        // 0 亦为已知：走空段开段（不挂阶段名）；>0 立刻 0/total 出条
        pullKnownTotal = Math.max(0, Math.floor(remoteStatusBefore.remoteCount))
      } catch (statusError) {
        logger.warn(
          'MemorySync',
          '增量 pull 前 status 失败（继续 pull，分母未知短暂窗）',
          statusError
        )
      }
    }
    // carryProgress + 分母未知：保留对齐 counted，禁止 clear 抹条（未知段才走 phase_only）
    if (pullKnownTotal != null) {
      await reportCountedSegmentOpen('pull', pullKnownTotal)
    } else if (generation.carryProgress !== true) {
      await reportCountedSegmentOpen('pull', null)
    }

    // I3：pull 瞬时失败可放行 push；确定性 401/403 整轮停
    let remoteRaw: MemoryItem[] = []
    let pullTransientError: unknown = null
    try {
      remoteRaw = await pullRemoteMemoryItems(token.accessToken, {
        ...(since ? { since } : {})
      })
    } catch (pullError) {
      if (isPullDeterministicStopFailure(pullError)) {
        throw pullError
      }
      if (isPullTransientFailure(pullError)) {
        pullTransientError = pullError
        logger.warn('MemorySync', '增量 pull 瞬时失败，继续独立 push', pullError)
        remoteRaw = []
      } else {
        // 拿不准的类：整轮停，不自行放行 push
        throw pullError
      }
    }

    const remoteParsed = pullTransientError ? [] : parseCloudItems(remoteRaw)

    // 全量 pull：status 有数但 Zod 解析为空 → 中止（防再演 454→5）；类型策略过滤不算解析失败
    if (
      !pullTransientError &&
      !since &&
      pullKnownTotal != null &&
      pullKnownTotal > 0 &&
      remoteParsed.length === 0
    ) {
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_empty_mismatch'))
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (!pullTransientError && !since && pullKnownTotal == null) {
      const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
      if (remoteStatus.remoteCount > 0 && remoteParsed.length === 0) {
        flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_empty_mismatch'))
        return {
          ok: false,
          errorCode: 'SYNC_INCREMENTAL_FAILED',
          error: 'pull_empty_mismatch'
        }
      }
    }
    if (!pullTransientError && remoteRaw.length > 0 && remoteParsed.length < remoteRaw.length) {
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_parse_dropped'))
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: `pull_parse_dropped:${remoteRaw.length - remoteParsed.length}`
      }
    }

    const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)

    // 本机：有 push 水位则 by_owner_updated 增量；无水位全量。再补齐远程命中但未入增量窗的本机行。
    const localBefore = await loadLocalItemsForIncrementalSync({
      accountId: binding.accountId,
      lastPushedAt: syncPrefs.lastPushedAt,
      remoteItems
    })

    const merged = pullTransientError
      ? localBefore
      : mergeMemoryItemsByUpdatedAt(localBefore, remoteItems, binding.accountId)
    // 增量：只写回相对本机有变化的条目（含软删）
    const localById = new Map(localBefore.map(item => [item.id, item]))
    const changedLocally = pullTransientError
      ? []
      : merged.filter(item => {
          const prev = localById.get(item.id)
          return !prev || prev.updatedAt !== item.updatedAt || prev.deletedAt !== item.deletedAt
        })
    // IDB / 水位写回前复查代际/绑定：换号或退出后旧结果不得落盘
    if (
      !(await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart))
    ) {
      logger.info('MemorySync', '增量写回前代际失效，丢弃', {
        resource: 'incremental_sync_idb_and_prefs',
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }

    if (changedLocally.length > 0) {
      await memoryItemRepository.putMany(scrubMemoryItemsForPersist(changedLocally))
      // 增量 pull 写回本机后 bump，可见壳重探
      void bumpMemoryVaultRevision().catch(error => {
        logger.warn('MemorySync', '库修订信号更新失败', error)
      })
      // 云端条目无向量；写回后无感维护补缺（异模型/缺版本亦纳入扫描）
      scheduleEmbeddingMaintenanceAfterCloudPull(changedLocally.length)
    }

    if (!pullTransientError) {
      await runMediaRefPullRound(binding.accountId)
    }

    // pull 写回检查点：本阶段原始计数（禁止合成 1/1）
    if (!pullTransientError) {
      if (pullKnownTotal != null && pullKnownTotal > 0) {
        await reportCountedSegmentCheckpoint('pull', remoteItems.length, pullKnownTotal)
      } else if (remoteItems.length > 0) {
        // 事先未知：完成后用真实条数记满本段
        await reportCountedSegmentCheckpoint('pull', remoteItems.length, remoteItems.length)
      }
    }

    // 编辑后自动解除死信；选批排除仍挡住的死信（水位可推进且不堵队）
    const reconciledDeadLetters = reconcilePushDeadLetters(
      syncPrefs.pushDeadLetters,
      merged.map(item => ({ id: item.id, updatedAt: item.updatedAt }))
    )
    const toPush = skipPushDueToBackoff
      ? []
      : selectMemoryItemsToPush(merged, syncPrefs.lastPushedAt, {
          ...(reconciledDeadLetters ? { pushDeadLetters: reconciledDeadLetters } : {})
        })
    // push：有工作开段 0/total；空段在 carry 时保留上段 counted，禁止 clear 抹条
    if (toPush.length > 0) {
      await reportCountedSegmentOpen('push', toPush.length)
    } else if (generation.carryProgress !== true) {
      await reportCountedSegmentOpen('push', 0)
    }

    let pushResult: ResilientPushResult = {
      written: 0,
      pushedItems: [],
      isolated: []
    }
    let pushTransientCause: unknown = null
    if (!skipPushDueToBackoff) {
      try {
        pushResult = await pushRemoteMemoryItemsResilient(token.accessToken, toPush, {
          onBatchProgress: async progress => {
            await reportCountedSegmentCheckpoint('push', progress.processed, progress.total)
          }
        })
      } catch (pushError) {
        if (pushError instanceof MemorySyncPushPartialTransientError) {
          pushResult = pushError.partial
          pushTransientCause = pushError.causeError
        } else if (isPushAuthLinkageFailure(pushError)) {
          throw pushError
        } else if (isTransientPushFailure(pushError)) {
          pushTransientCause = pushError
        } else {
          throw pushError
        }
      }
    }
    if (toPush.length > 0) {
      await reportCountedSegmentCheckpoint(
        'push',
        pushResult.written,
        Math.max(toPush.length, pushResult.written)
      )
    }

    const now = new Date().toISOString()
    // pull 失败：水位保持原样（缺失则仍缺失，禁止墙钟兜底）
    const nextPulledAt = pullTransientError
      ? syncPrefs.lastPulledAt
      : remoteItems.length > 0
        ? remoteItems.reduce(
            (max, item) => (item.updatedAt > max ? item.updatedAt : max),
            remoteItems[0]!.updatedAt
          )
        : (since ?? syncPrefs.lastPulledAt)
    // 只按 toPush 升序连续成功前缀推进；零成功且无旧水位 → undefined
    const nextPushedAt = computeNextPushedAtFromContinuousPrefix({
      toPushOrdered: toPush,
      pushedItems: pushResult.pushedItems,
      isolatedIds: new Set(pushResult.isolated.map(item => item.id)),
      previous: syncPrefs.lastPushedAt,
      nowIso: now
    })

    // push 网络后再检一次，避免 await 间隙换号仍推进水位
    if (
      !(await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart))
    ) {
      logger.info('MemorySync', '增量水位回写前代际失效，丢弃', {
        resource: 'incremental_sync_prefs',
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }

    const nextDeadLetters = applyIsolatedToDeadLetters(
      reconciledDeadLetters,
      pushResult.isolated,
      now
    )

    if (pushTransientCause) {
      // 先落已成功水位 + 死信，再持久化退避（SW 重启仍尊重）
      const backoff = buildNextPushBackoff({
        previous: syncPrefs.pushBackoff,
        nowMs: Date.now(),
        lastErrorCode:
          pushTransientCause instanceof Error ? pushTransientCause.message : 'push_transient'
      })
      const afterPartial: SyncPrefs = {
        ...syncPrefs,
        pushBackoff: backoff
      }
      if (nextPulledAt) {
        afterPartial.lastPulledAt = nextPulledAt
      } else {
        delete afterPartial.lastPulledAt
      }
      if (nextPushedAt) {
        afterPartial.lastPushedAt = nextPushedAt
      } else {
        delete afterPartial.lastPushedAt
      }
      if (nextDeadLetters && Object.keys(nextDeadLetters).length > 0) {
        afterPartial.pushDeadLetters = nextDeadLetters
      } else {
        delete afterPartial.pushDeadLetters
      }
      await setSyncPrefs(SyncPrefsSchema.parse(afterPartial))
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, pushTransientCause)
      if (pushTransientCause instanceof FetchFailureError && pushTransientCause.status === 401) {
        await maybeEnqueueFormalSession401Remap(pushTransientCause)
      } else if (
        pushTransientCause instanceof FetchFailureError &&
        pushTransientCause.status === 403 &&
        pushTransientCause.message === 'pro_required'
      ) {
        await enforceSyncRequiresPro({ serverProRequired: true })
      }
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error:
          pushTransientCause instanceof Error ? pushTransientCause.message : 'push_transient_failed'
      }
    }

    await persistSyncPrefsAfterPush({
      base: syncPrefs,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt,
      pushDeadLetters: nextDeadLetters,
      // 退避跳过 push 时不得清退避；仅本轮真正 push 成功才清
      clearBackoff: !skipPushDueToBackoff
    })

    // 摘录增量成功后串行跑偏好 asset；本轮单次、失败不回滚摘录水位，但须以部分失败落定（禁止冒充全成功）
    let assetOk = true
    let assetSkipped = false
    let assetErrorCode: string | null = null
    if (generation.skipPreferenceAssetSync === true || skipAssetDueToRemapBlock) {
      assetSkipped = true
      logger.info(
        'MemorySync',
        skipAssetDueToRemapBlock
          ? 'remap 偏好超限，跳过增量 asset'
          : '本轮已做过 asset 对齐，跳过增量 asset'
      )
    } else if (
      token.userId === binding.accountId &&
      (await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart))
    ) {
      const assetResult = await runIncrementalPreferenceAssetSync({
        accessToken: token.accessToken,
        ownerId: binding.accountId,
        isGenerationValid: () =>
          isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart)
      })
      assetOk = assetResult.ok
      assetSkipped = assetResult.ok ? (assetResult.skipped ?? false) : false
      if (!assetResult.ok) {
        assetErrorCode = assetResult.errorCode
        logger.warn('MemorySync', '增量 asset 未完成（摘录增量已成功）', {
          errorCode: assetResult.errorCode,
          error: assetResult.error ?? null
        })
      }
    } else if (token.userId !== binding.accountId) {
      assetSkipped = true
      logger.info('MemorySync', '增量 asset 段 token/账号不一致，跳过', {
        tokenUserId: token.userId,
        bindingAccountId: binding.accountId
      })
    }

    flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, {
      pulled: remoteItems.length,
      changedLocally: changedLocally.length,
      pushed: pushResult.written,
      isolated: pushResult.isolated.length,
      // 增量工作集（水位邻域 + 远程点查补齐后的 LWW 并集），非全库
      incrementalWorkingSetSize: merged.length,
      since: since ?? null,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt,
      pullTransient: Boolean(pullTransientError),
      assetOk,
      assetSkipped,
      assetErrorCode
    })

    if (pullTransientError) {
      return {
        ok: false,
        errorCode: resolveSyncPullFailureCode(pullTransientError, 'SYNC_INCREMENTAL_FAILED'),
        error:
          pullTransientError instanceof Error
            ? `pull_transient:${pullTransientError.message}`
            : 'pull_transient'
      }
    }

    // 摘录水位已推进；asset 失败 → 整轮标失败供 UI 显示「同步失败，点击图标重试」
    if (!assetOk) {
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: assetErrorCode ?? 'asset_sync_failed'
      }
    }

    if (generation.deferMediaQueueKick !== true) {
      kickMediaUploadQueue()
      kickMediaDownloadQueue()
    }

    return {
      ok: true,
      pulled: remoteItems.length,
      pushed: pushResult.written,
      mergedLocal: merged.length,
      ...(nextPulledAt ? { lastPulledAt: nextPulledAt } : {}),
      ...(nextPushedAt ? { lastPushedAt: nextPushedAt } : {})
    }
  } catch (error) {
    flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, error)
    // I2：确定性 401 → 与 GET_SYNC_STATUS 同口径 formal remap；403 pro_required → 关同步。
    // remap 入 account-session 队列（非 memorySyncLifecycleTail），flush 直推云、无自死锁。
    // 离线 / 5xx / 其它 403（如 owner_mismatch）不误清会话、不关同步。
    const linkageError =
      error instanceof MemorySyncPushPartialTransientError ? error.causeError : error
    if (linkageError instanceof FetchFailureError && linkageError.status === 401) {
      await maybeEnqueueFormalSession401Remap(linkageError)
    } else if (
      linkageError instanceof FetchFailureError &&
      linkageError.status === 403 &&
      linkageError.message === 'pro_required'
    ) {
      await enforceSyncRequiresPro({ serverProRequired: true })
    } else if (isTransientPushFailure(error) || isTransientPushFailure(linkageError)) {
      // 整批瞬时失败（无 partial）：持久化退避
      try {
        const prefs = await getSyncPrefs()
        const backoff = buildNextPushBackoff({
          previous: prefs.pushBackoff,
          nowMs: Date.now(),
          lastErrorCode: linkageError instanceof Error ? linkageError.message : 'push_transient'
        })
        await patchSyncPrefs({ pushBackoff: backoff })
      } catch (backoffError) {
        logger.warn('MemorySync', '写 push 退避失败', backoffError)
      }
    }
    const catchErrorMessage =
      (linkageError instanceof Error ? linkageError.message : null) ??
      (error instanceof Error ? error.message : null)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(
        linkageError instanceof Error ? linkageError : error,
        'SYNC_INCREMENTAL_FAILED'
      ),
      ...(catchErrorMessage ? { error: catchErrorMessage } : {})
    }
  }
}

/** 本机盖云对齐（仅 SET_SYNC_ENABLED 内部；策略 A：本机空库且云端有数时拒绝，防误清空云） */
