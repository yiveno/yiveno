/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import type { RunIncrementalMemorySyncResponse } from '@/core/messaging/account-sync-messages'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { patchSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'
import { clearMediaUploadBackoffForUserRetry } from '@/application/sync/media-byte-sync'
import { waitMediaQueuesForUserSync } from '@/application/sync/wait-media-queues-for-sync'
import { clearPushBackoffAndDeadLettersForUserRetry } from '@/infrastructure/identity/sync-prefs-service'
import { logger } from '@/infrastructure/logging/logger'

import { runIncrementalMemorySync } from '@/background/handlers/account-sync-incremental-run-handlers'
import {
  enqueueMemorySyncLifecycle,
  getMemorySyncEnableEpoch,
  isMemorySyncGenerationValid,
  patchMemorySyncRuntimeSafe,
  reportMemorySyncProgress,
  settleMemorySyncRuntimeSuccessSafe
} from '@/background/handlers/account-sync-lifecycle'

export function handleIncrementalMemorySync(options?: {
  flushMediaUploadForSignOut?: boolean
  userInitiated?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
  const clearMediaPushBackoff =
    options?.userInitiated === true || options?.flushMediaUploadForSignOut === true
  return enqueueMemorySyncLifecycle(() =>
    handleIncrementalMemorySyncUnlocked({
      flushMediaUploadForSignOut: options?.flushMediaUploadForSignOut === true,
      clearMediaPushBackoff
    })
  )
}

/**
 * 增量无锁包装：读 binding 前先捕获代际；写 running 前复检代际有效；
 * 落盘 runtime/水位前复查代际与绑定未变。
 */
export async function handleIncrementalMemorySyncUnlocked(options?: {
  /** SET_SYNC_ENABLED 本轮已跑过 asset 对齐时跳过，避免同秒重复拉推 */
  skipPreferenceAssetSync?: boolean
  /**
   * 开同步对齐后紧跟增量：保留 progress* 作分母延续，禁止 clearProgress 抹条。
   * 「立即同步」入口默认 false（新开一轮）。
   */
  carryProgress?: boolean
  /**
   * asset 首对齐已失败：增量摘录成功也不写 idle+lastCompletedAt，
   * 由调用方落定 error（避免完成时间覆盖失败态）。
   */
  skipSettleOnSuccess?: boolean
  /** 退出同步后清空：摘录增量成功后阻塞冲刷媒体字节队列。 */
  flushMediaUploadForSignOut?: boolean
  /** 用户主动同步：清 mediaPushBackoff，闹钟路径不置位。 */
  clearMediaPushBackoff?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
  const epochAtStart = getMemorySyncEnableEpoch()
  const bindingAtStart = await getAccountBinding()
  if (!bindingAtStart) {
    return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
  }
  const prefsAtStart = await getSyncPrefs()
  if (!prefsAtStart.enabled) {
    // 关同步并发的 alarm：直接失败码，不写 runtime
    return {
      ok: false,
      errorCode: 'SYNC_INCREMENTAL_FAILED',
      error: 'sync_disabled'
    }
  }

  if (options?.clearMediaPushBackoff === true) {
    const hadPushBackoff = prefsAtStart.mediaPushBackoff
    const hadPullBackoff = prefsAtStart.mediaPullBackoff
    const hadExcerptBackoff = prefsAtStart.pushBackoff
    const deadLetterCount = prefsAtStart.pushDeadLetters
      ? Object.keys(prefsAtStart.pushDeadLetters).length
      : 0
    await clearMediaUploadBackoffForUserRetry()
    // P1-09：手动同步清摘录退避 + 死信，形成重试闭环
    await clearPushBackoffAndDeadLettersForUserRetry()
    if (hadPushBackoff || hadPullBackoff) {
      logger.info('MemorySync', '用户发起同步：已清除媒体退避', {
        previousPushRetryAt: hadPushBackoff?.nextRetryAt ?? null,
        previousPullRetryAt: hadPullBackoff?.nextRetryAt ?? null,
        pushAttemptCount: hadPushBackoff?.attemptCount ?? null,
        lastErrorCode: hadPushBackoff?.lastErrorCode ?? hadPullBackoff?.lastErrorCode ?? null
      })
    }
    if (hadExcerptBackoff || deadLetterCount > 0) {
      logger.info('MemorySync', '用户发起同步：已清除摘录退避与死信', {
        previousRetryAt: hadExcerptBackoff?.nextRetryAt ?? null,
        attemptCount: hadExcerptBackoff?.attemptCount ?? null,
        clearedDeadLetters: deadLetterCount
      })
    }
  }

  const accountIdAtStart = bindingAtStart.accountId
  // 写 running 前复检：await 间隙换号/关同步不得把旧代际标成 running
  if (!(await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart))) {
    logger.info('MemorySync', '增量启动前代际/绑定已失效，不写 running', {
      accountIdAtStart,
      epochAtStart,
      currentEpoch: getMemorySyncEnableEpoch()
    })
    return {
      ok: false,
      errorCode: 'SYNC_INCREMENTAL_FAILED',
      error: 'generation_invalidated'
    }
  }

  if (options?.carryProgress === true) {
    // 延续对齐 counted：只刷新 running，禁止 clearProgress / 禁止无计数开段
    await patchSyncRuntime(
      {
        state: 'running',
        startedAt: new Date().toISOString()
      },
      { clearLastErrorCode: true }
    )
  } else {
    // 独立增量首帧：running + 清计数；不抢写 pull 阶段名（空工作则全程通用「正在同步…」至 settle；
    // 有活后由 reportCountedSegmentOpen 立刻写 0/total 出条）。
    await patchSyncRuntime(
      {
        state: 'running',
        startedAt: new Date().toISOString()
      },
      { clearLastErrorCode: true, clearProgress: true }
    )
  }

  try {
    const result = await runIncrementalMemorySync({
      accountIdAtStart,
      epochAtStart,
      skipPreferenceAssetSync: options?.skipPreferenceAssetSync === true,
      carryProgress: options?.carryProgress === true,
      deferMediaQueueKick: options?.clearMediaPushBackoff === true
    })
    if (!(await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart))) {
      logger.info('MemorySync', '增量代际/绑定已失效，丢弃 runtime 回写', {
        accountIdAtStart,
        epochAtStart,
        currentEpoch: getMemorySyncEnableEpoch()
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }
    if (result.ok) {
      if (options?.clearMediaPushBackoff === true) {
        const mediaWait = await waitMediaQueuesForUserSync({
          ownerId: accountIdAtStart,
          probeTag: options.flushMediaUploadForSignOut === true ? 'sign_out' : 'user_sync',
          onProgress: async (processed, total) => {
            await reportMemorySyncProgress({
              progressPhase: 'media',
              progressProcessed: processed,
              progressTotal: total
            })
          }
        })
        if (!mediaWait.ok) {
          const mediaError = `media_${mediaWait.reason}`
          const runtimeLastErrorCode = mediaWait.lastErrorCode ?? mediaError
          logger.warn('MemorySync', '增量摘录完成但媒体队列未排空', {
            reason: mediaWait.reason,
            remaining: mediaWait.remaining,
            initialTotal: mediaWait.initialTotal,
            lastErrorCode: mediaWait.lastErrorCode ?? null
          })
          if (!(await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart))) {
            return {
              ok: false,
              errorCode: 'SYNC_INCREMENTAL_FAILED',
              error: 'generation_invalidated'
            }
          }
          await patchMemorySyncRuntimeSafe(
            {
              state: 'error',
              lastErrorCode: runtimeLastErrorCode,
              progressPhase: 'media',
              progressProcessed: Math.max(0, mediaWait.initialTotal - mediaWait.remaining),
              progressTotal: Math.max(mediaWait.initialTotal, 1)
            },
            { clearStartedAt: true, clearLastCompletedAt: true },
            '媒体队列未完成写 runtime 失败'
          )
          return {
            ok: false,
            // 响应 errorCode 闭集；媒体归因码进 error / runtime.lastErrorCode
            errorCode: 'SYNC_INCREMENTAL_FAILED',
            error: mediaError
          }
        }
      }
      if (options?.skipSettleOnSuccess === true) {
        // 调用方将落定 error：不写 lastCompletedAt
        return result
      }
      // 落定前必经满格，再 idle 收起
      await settleMemorySyncRuntimeSuccessSafe()
    } else {
      // 失败：保留 progress* 停在真实位置；清完成时间防冒充全成功
      await patchMemorySyncRuntimeSafe(
        {
          state: 'error',
          lastErrorCode: result.errorCode
        },
        { clearStartedAt: true, clearLastCompletedAt: true },
        '增量失败写 runtime 失败'
      )
    }
    return result
  } catch (error) {
    if (await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart)) {
      await patchMemorySyncRuntimeSafe(
        {
          state: 'error',
          lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
        },
        { clearStartedAt: true, clearLastCompletedAt: true },
        '增量异常写 runtime 失败'
      )
    }
    throw error
  }
}
