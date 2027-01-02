import type { SyncPrefs } from '@/core/identity/sync-prefs'
import type { PushDeadLetters } from '@/core/identity/sync-push-dead-letter'
import type { MemoryItem } from '@/core/memory/memory-item'
/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { runIncrementalPreferenceAssetSync } from '@/application/sync/preference-asset-sync'
import { scrubMemoryItemsForPersist } from '@/core/memory/enrich-memory-clues'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import {
  computeNextPushCursorFromContinuousPrefix,
  computeNextPushedAtFromContinuousPrefix
} from '@/core/memory/compute-next-pushed-at'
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
import type { MemoryPullCursor } from '@/core/identity/sync-prefs'
import {
  fetchRemoteSyncStatus,
  pullRemoteMemoryItemsPage
} from '@/infrastructure/messaging/memory-sync-api-client'

/** 增量/首次大同步本地游标每批读取上限（与 push 单批 200 对齐，避免依赖 api-client 常量导出）。 */
const INCREMENTAL_PUSH_LOCAL_BATCH_SIZE = 200
import {
  isPushAuthLinkageFailure,
  isTransientPushFailure,
  MemorySyncPushPartialTransientError,
  pushRemoteMemoryItemsResilient
} from '@/infrastructure/messaging/memory-sync-push-resilient'
import {
  parseCloudItems,
  reportSyncDeviceWatermarkBestEffort,
  requireAccessToken
} from '@/background/handlers/account-sync-shared'

import {
  countLocalPushCandidates,
  loadLocalItemsByIdsForPullPage,
  readLocalPushBatchPage
} from '@/background/handlers/account-sync-merge-handlers'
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

    const sinceAnchor = syncPrefs.lastPulledAt
    let pullCursor: MemoryPullCursor | undefined = syncPrefs.lastPullCursor
    // pull 开段 counted：全量用 status.remoteCount（含 0=确认空段）；增量 since 分母不可知 → null 短暂 unknown
    let pullKnownTotal: number | null = null
    if (!sinceAnchor && !pullCursor) {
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
    // 游标分页：逐页按 id 点查本机命中行 merge 写 IDB 并落 lastPullCursor；中途失败下次续拉
    const remoteById = new Map<string, MemoryItem>()
    let pulledCount = 0
    let maxRemoteUpdatedAt: string | undefined
    let changedLocallyCount = 0
    let pullTransientError: unknown = null
    let pullCompleted = false
    try {
      let pageGuard = 0
      for (;;) {
        const page = await pullRemoteMemoryItemsPage(token.accessToken, {
          ...(pullCursor ? { cursor: pullCursor } : {}),
          ...(!pullCursor && sinceAnchor ? { since: sinceAnchor } : {})
        })
        const pageParsed = parseCloudItems(page.items)
        if (page.items.length > 0 && pageParsed.length < page.items.length) {
          flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_parse_dropped'))
          return {
            ok: false,
            errorCode: 'SYNC_INCREMENTAL_FAILED',
            error: `pull_parse_dropped:${page.items.length - pageParsed.length}`
          }
        }
        const pageRemote = filterCloudSyncableMemoryItems(pageParsed)
        pulledCount += pageRemote.length
        for (const item of pageRemote) {
          remoteById.set(item.id, item)
          if (maxRemoteUpdatedAt == null || item.updatedAt > maxRemoteUpdatedAt) {
            maxRemoteUpdatedAt = item.updatedAt
          }
        }

        if (pageRemote.length > 0) {
          const localSlice = await loadLocalItemsByIdsForPullPage({
            accountId: binding.accountId,
            remoteItems: pageRemote
          })
          const pageMerged = mergeMemoryItemsByUpdatedAt(localSlice, pageRemote, binding.accountId)
          const localById = new Map(localSlice.map(item => [item.id, item]))
          const changedLocally = pageMerged.filter(item => {
            const prev = localById.get(item.id)
            return !prev || prev.updatedAt !== item.updatedAt || prev.deletedAt !== item.deletedAt
          })
          if (
            !(await isMemorySyncGenerationValid(
              generation.accountIdAtStart,
              generation.epochAtStart
            ))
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
            changedLocallyCount += changedLocally.length
            await memoryItemRepository.putMany(scrubMemoryItemsForPersist(changedLocally))
            void bumpMemoryVaultRevision().catch(error => {
              logger.warn('MemorySync', '库修订信号更新失败', error)
            })
            scheduleEmbeddingMaintenanceAfterCloudPull(changedLocally.length)
          }
        }

        if (page.hasMore && page.nextCursor) {
          await patchSyncPrefs({ lastPullCursor: page.nextCursor })
          pullCursor = page.nextCursor
          if (pullKnownTotal != null && pullKnownTotal > 0) {
            await reportCountedSegmentCheckpoint('pull', pulledCount, pullKnownTotal)
          } else if (pulledCount > 0) {
            await reportCountedSegmentCheckpoint('pull', pulledCount, pulledCount)
          }
        } else {
          pullCompleted = true
          break
        }

        pageGuard += 1
        if (pageGuard > 100_000) {
          throw new Error('pull_page_guard_exceeded')
        }
      }
    } catch (pullError) {
      if (isPullDeterministicStopFailure(pullError)) {
        throw pullError
      }
      if (isPullTransientFailure(pullError)) {
        pullTransientError = pullError
        logger.warn('MemorySync', '增量 pull 瞬时失败，继续独立 push', pullError)
      } else {
        // 拿不准的类：整轮停，不自行放行 push
        throw pullError
      }
    }

    // 全量 pull：status 有数但 Zod 解析为空 → 中止（防再演 454→5）；续拉中途页不算
    if (
      !pullTransientError &&
      pullCompleted &&
      !sinceAnchor &&
      !syncPrefs.lastPullCursor &&
      pullKnownTotal != null &&
      pullKnownTotal > 0 &&
      pulledCount === 0
    ) {
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_empty_mismatch'))
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (
      !pullTransientError &&
      pullCompleted &&
      !sinceAnchor &&
      !syncPrefs.lastPullCursor &&
      pullKnownTotal == null
    ) {
      const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
      if (remoteStatus.remoteCount > 0 && pulledCount === 0) {
        flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_empty_mismatch'))
        return {
          ok: false,
          errorCode: 'SYNC_INCREMENTAL_FAILED',
          error: 'pull_empty_mismatch'
        }
      }
    }

    if (!pullTransientError) {
      await runMediaRefPullRound(binding.accountId)
    }

    // pull 写回检查点：本阶段原始计数（禁止合成 1/1）
    if (!pullTransientError && pullCompleted) {
      if (pullKnownTotal != null && pullKnownTotal > 0) {
        await reportCountedSegmentCheckpoint('pull', pulledCount, pullKnownTotal)
      } else if (pulledCount > 0) {
        await reportCountedSegmentCheckpoint('pull', pulledCount, pulledCount)
      }
    }

    // push 段：按 (updatedAt, id) 复合游标逐批读取（单批 ≤ 200），开段先轻量计数拿真实分母，
    // 逐批与 remote 命中行 merge 后 selectMemoryItemsToPush，onBatchProgress 内逐批推进并落盘水位/游标。
    let currentLastPushedAt: string | undefined = syncPrefs.lastPushedAt
    let currentLastPushCursor: MemoryPullCursor | undefined = syncPrefs.lastPushCursor
    let workingDeadLetters: PushDeadLetters | undefined = syncPrefs.pushDeadLetters
    let pushTotal = 0
    let totalPushedWritten = 0
    let totalIsolatedCount = 0
    let totalMergedLocal = 0
    let pushTransientCause: unknown = null
    let pushCompleted = false
    let pushGenerationInvalidated = false

    if (!skipPushDueToBackoff) {
      const initialReadCursor = currentLastPushCursor ?? null
      const initialUpdatedAtGte = initialReadCursor ? undefined : currentLastPushedAt
      pushTotal = await countLocalPushCandidates({
        accountId: binding.accountId,
        cursor: initialReadCursor,
        ...(initialUpdatedAtGte ? { updatedAtGte: initialUpdatedAtGte } : {}),
        ...(workingDeadLetters ? { pushDeadLetters: workingDeadLetters } : {})
      })
      if (pushTotal > 0) {
        await reportCountedSegmentOpen('push', pushTotal)
      } else if (generation.carryProgress !== true) {
        await reportCountedSegmentOpen('push', 0)
      }

      let readCursor: MemoryPullCursor | null = initialReadCursor
      let pushPageGuard = 0
      for (;;) {
        const page = await readLocalPushBatchPage({
          accountId: binding.accountId,
          cursor: readCursor,
          ...(readCursor ? {} : initialUpdatedAtGte ? { updatedAtGte: initialUpdatedAtGte } : {}),
          limit: INCREMENTAL_PUSH_LOCAL_BATCH_SIZE
        })
        if (page.items.length === 0) {
          pushCompleted = true
          break
        }

        const batchRemoteHits: MemoryItem[] = []
        for (const localItem of page.items) {
          const remoteHit = remoteById.get(localItem.id)
          if (remoteHit) {
            batchRemoteHits.push(remoteHit)
          }
        }
        const batchMerged = mergeMemoryItemsByUpdatedAt(
          page.items,
          batchRemoteHits,
          binding.accountId
        )
        totalMergedLocal += batchMerged.length

        workingDeadLetters = reconcilePushDeadLetters(
          workingDeadLetters,
          batchMerged.map(item => ({ id: item.id, updatedAt: item.updatedAt }))
        )
        const batchToPush = selectMemoryItemsToPush(
          batchMerged,
          readCursor ? undefined : initialUpdatedAtGte,
          {
            ...(workingDeadLetters ? { pushDeadLetters: workingDeadLetters } : {})
          }
        )

        if (batchToPush.length > 0) {
          const batchWrittenBase = totalPushedWritten
          try {
            const batchResult = await pushRemoteMemoryItemsResilient(
              token.accessToken,
              batchToPush,
              {
                onBatchProgress: async progress => {
                  // 代际校验先于逐批水位落盘；失效即中止且不写 prefs
                  if (
                    !(await isMemorySyncGenerationValid(
                      generation.accountIdAtStart,
                      generation.epochAtStart
                    ))
                  ) {
                    pushGenerationInvalidated = true
                    throw new Error('generation_invalidated')
                  }

                  const batchNow = new Date().toISOString()
                  const batchIsolatedIds = new Set(progress.batchIsolated.map(item => item.id))
                  currentLastPushedAt = computeNextPushedAtFromContinuousPrefix({
                    toPushOrdered: progress.batchSlice,
                    pushedItems: progress.batchPushedItems,
                    isolatedIds: batchIsolatedIds,
                    previous: currentLastPushedAt,
                    nowIso: batchNow
                  })
                  currentLastPushCursor = computeNextPushCursorFromContinuousPrefix({
                    toPushOrdered: progress.batchSlice,
                    pushedItems: progress.batchPushedItems,
                    isolatedIds: batchIsolatedIds,
                    previous: currentLastPushCursor
                  })
                  workingDeadLetters = applyIsolatedToDeadLetters(
                    workingDeadLetters,
                    progress.batchIsolated,
                    batchNow
                  )

                  const prefsPatch: Partial<SyncPrefs> = {}
                  if (currentLastPushedAt) {
                    prefsPatch.lastPushedAt = currentLastPushedAt
                  }
                  if (currentLastPushCursor) {
                    prefsPatch.lastPushCursor = currentLastPushCursor
                  }
                  if (workingDeadLetters && Object.keys(workingDeadLetters).length > 0) {
                    prefsPatch.pushDeadLetters = workingDeadLetters
                  }
                  if (Object.keys(prefsPatch).length > 0) {
                    await patchSyncPrefs(prefsPatch)
                  }

                  const processedSoFar = batchWrittenBase + progress.processed
                  const denominator = Math.max(pushTotal, processedSoFar)
                  if (denominator > 0) {
                    await reportCountedSegmentCheckpoint('push', processedSoFar, denominator)
                  }
                }
              }
            )
            // 批末兜底推进（幂等：onBatchProgress 已推进时保持单调，回调未触发时兜底）
            const batchDoneNow = new Date().toISOString()
            const batchDoneIsolatedIds = new Set(batchResult.isolated.map(item => item.id))
            currentLastPushedAt = computeNextPushedAtFromContinuousPrefix({
              toPushOrdered: batchToPush,
              pushedItems: batchResult.pushedItems,
              isolatedIds: batchDoneIsolatedIds,
              previous: currentLastPushedAt,
              nowIso: batchDoneNow
            })
            currentLastPushCursor = computeNextPushCursorFromContinuousPrefix({
              toPushOrdered: batchToPush,
              pushedItems: batchResult.pushedItems,
              isolatedIds: batchDoneIsolatedIds,
              previous: currentLastPushCursor
            })
            workingDeadLetters = applyIsolatedToDeadLetters(
              workingDeadLetters,
              batchResult.isolated,
              batchDoneNow
            )
            totalPushedWritten += batchResult.written
            totalIsolatedCount += batchResult.isolated.length
          } catch (pushError) {
            if (
              pushGenerationInvalidated ||
              (pushError instanceof Error && pushError.message === 'generation_invalidated')
            ) {
              logger.info('MemorySync', '逐批水位落盘前代际失效，丢弃', {
                resource: 'incremental_sync_batch_prefs',
                accountIdAtStart: generation.accountIdAtStart,
                epochAtStart: generation.epochAtStart
              })
              return {
                ok: false,
                errorCode: 'SYNC_INCREMENTAL_FAILED',
                error: 'generation_invalidated'
              }
            }
            if (pushError instanceof MemorySyncPushPartialTransientError) {
              const partialNow = new Date().toISOString()
              const partialIsolatedIds = new Set(pushError.partial.isolated.map(item => item.id))
              currentLastPushedAt = computeNextPushedAtFromContinuousPrefix({
                toPushOrdered: batchToPush,
                pushedItems: pushError.partial.pushedItems,
                isolatedIds: partialIsolatedIds,
                previous: currentLastPushedAt,
                nowIso: partialNow
              })
              currentLastPushCursor = computeNextPushCursorFromContinuousPrefix({
                toPushOrdered: batchToPush,
                pushedItems: pushError.partial.pushedItems,
                isolatedIds: partialIsolatedIds,
                previous: currentLastPushCursor
              })
              workingDeadLetters = applyIsolatedToDeadLetters(
                workingDeadLetters,
                pushError.partial.isolated,
                partialNow
              )
              totalPushedWritten += pushError.partial.written
              totalIsolatedCount += pushError.partial.isolated.length
              pushTransientCause = pushError.causeError
              break
            }
            if (isPushAuthLinkageFailure(pushError)) {
              throw pushError
            }
            if (isTransientPushFailure(pushError)) {
              pushTransientCause = pushError
              break
            }
            throw pushError
          }
        }

        if (!page.hasMore || !page.nextCursor) {
          pushCompleted = true
          break
        }
        readCursor = page.nextCursor
        pushPageGuard += 1
        if (pushPageGuard > 100_000) {
          throw new Error('push_page_guard_exceeded')
        }
      }
    } else if (generation.carryProgress !== true) {
      await reportCountedSegmentOpen('push', 0)
    }

    if (pushTotal > 0 || totalPushedWritten > 0) {
      await reportCountedSegmentCheckpoint(
        'push',
        totalPushedWritten,
        Math.max(pushTotal, totalPushedWritten)
      )
    }

    const now = new Date().toISOString()
    // pull 失败 / 未拉完：水位保持原样（续拉靠 lastPullCursor）；完成才推进
    const nextPulledAt =
      pullTransientError || !pullCompleted
        ? syncPrefs.lastPulledAt
        : (maxRemoteUpdatedAt ?? sinceAnchor ?? syncPrefs.lastPulledAt)
    const nextPushedAt = currentLastPushedAt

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

    const nextDeadLetters = workingDeadLetters

    // 再读 prefs：保留逐页 patch 的 lastPullCursor / 逐批 patch 的水位，避免用开场快照盖掉进度
    const prefsAfterPull = await getSyncPrefs()

    if (pushTransientCause) {
      // 先落已成功水位 + 复合游标 + 死信，再持久化退避（支持 429 Retry-After；SW 重启仍尊重）
      const retryAfterMs =
        pushTransientCause instanceof FetchFailureError
          ? pushTransientCause.retryAfterMs
          : undefined
      const backoff = buildNextPushBackoff({
        previous: prefsAfterPull.pushBackoff,
        nowMs: Date.now(),
        lastErrorCode:
          pushTransientCause instanceof Error ? pushTransientCause.message : 'push_transient',
        ...(retryAfterMs != null ? { retryAfterMs } : {})
      })
      const afterPartial: SyncPrefs = {
        ...prefsAfterPull,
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
      if (currentLastPushCursor) {
        afterPartial.lastPushCursor = currentLastPushCursor
      }
      if (nextDeadLetters && Object.keys(nextDeadLetters).length > 0) {
        afterPartial.pushDeadLetters = nextDeadLetters
      } else {
        delete afterPartial.pushDeadLetters
      }
      if (pullCompleted && !pullTransientError) {
        delete afterPartial.lastPullCursor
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
      base: prefsAfterPull,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt,
      lastPushCursor: skipPushDueToBackoff ? prefsAfterPull.lastPushCursor : currentLastPushCursor,
      pushDeadLetters: nextDeadLetters,
      // 退避跳过 push 时不得清退避与续推游标；仅本轮真正 push 推完才清
      clearBackoff: !skipPushDueToBackoff,
      clearLastPullCursor: pullCompleted && !pullTransientError,
      clearLastPushCursor: !skipPushDueToBackoff && pushCompleted
    })

    // pull 成功后上报设备确认水位（供云端墓碑回收判定；尽力上报，失败不阻断同步）
    if (pullCompleted && !pullTransientError) {
      await reportSyncDeviceWatermarkBestEffort(token.accessToken, nextPulledAt ?? now)
    }

    // 本地墓碑回收：仅在同步成功且存在确认上云水位时清理超留存期且 updatedAt <= lastPushedAt 的墓碑
    if (nextPushedAt && !skipPushDueToBackoff) {
      try {
        const pruned = await memoryItemRepository.pruneConfirmedLocalTombstones(binding.accountId, {
          lastPushedAt: nextPushedAt
        })
        if (pruned.prunedCount > 0) {
          logger.info('MemorySync', '本地已确认墓碑回收完成', {
            ownerId: binding.accountId,
            prunedCount: pruned.prunedCount,
            skippedUnpushedCount: pruned.skippedUnpushedCount
          })
        }
      } catch (pruneError) {
        logger.warn('MemorySync', '本地墓碑回收失败（不阻断同步）', pruneError)
      }
    }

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
      pulled: pulledCount,
      changedLocally: changedLocallyCount,
      pushed: totalPushedWritten,
      isolated: totalIsolatedCount,
      // 增量工作集（分批游标处理累计数），非全库一次性物化
      incrementalWorkingSetSize: totalMergedLocal,
      since: sinceAnchor ?? null,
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
      pulled: pulledCount,
      pushed: totalPushedWritten,
      mergedLocal: Math.max(totalMergedLocal, pulledCount),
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
      // 整批瞬时失败（无 partial）：持久化退避（支持 429 Retry-After）
      try {
        const prefs = await getSyncPrefs()
        const retryAfterMs =
          linkageError instanceof FetchFailureError
            ? linkageError.retryAfterMs
            : error instanceof FetchFailureError
              ? error.retryAfterMs
              : undefined
        const backoff = buildNextPushBackoff({
          previous: prefs.pushBackoff,
          nowMs: Date.now(),
          lastErrorCode: linkageError instanceof Error ? linkageError.message : 'push_transient',
          ...(retryAfterMs != null ? { retryAfterMs } : {})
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
