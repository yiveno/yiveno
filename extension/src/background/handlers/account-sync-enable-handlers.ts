/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { alignPreferenceAssets } from '@/application/sync/preference-asset-sync'
import type {
  AccountSyncErrorCode,
  SetSyncEnabledResponse
} from '@/core/messaging/account-sync-messages'
import { resolveAlignOpenTotal } from '@/core/identity/sync-align-progress'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { patchSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { hasAckedBaseSyncPrivacy } from '@/core/identity/privacy-prefs'
import { kickMediaDownloadQueue } from '@/application/sync/media-download-queue'
import { kickMediaUploadQueue } from '@/application/sync/media-upload-queue'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import { requireAccessToken } from '@/background/handlers/account-sync-shared'

import { handleGetSyncStatus } from '@/background/handlers/account-sync-status-handlers'
import { handleIncrementalMemorySyncUnlocked } from '@/background/handlers/account-sync-incremental-wrap-handlers'
import { handleSyncMergeLocalAndRemote } from '@/background/handlers/account-sync-merge-handlers'
import {
  handleSyncReplaceWithLocal,
  handleSyncReplaceWithRemote
} from '@/background/handlers/account-sync-replace-handlers'
import type { MemorySyncGeneration } from '@/background/handlers/account-sync-lifecycle'
import {
  bumpMemorySyncEnableEpoch,
  enqueueMemorySyncLifecycle,
  getMemorySyncEnableEpoch,
  isMemorySyncGenerationValid,
  patchMemorySyncRuntimeSafe,
  readSyncPrefsSafe,
  remapLocalProfileCatchingPreferenceLimit,
  shouldDiscardStaleMemorySyncWrite
} from '@/background/handlers/account-sync-lifecycle'

export function handleSetSyncEnabled(enabled: boolean): Promise<SetSyncEnabledResponse> {
  return enqueueMemorySyncLifecycle(() => handleSetSyncEnabledUnlocked(enabled))
}

/**
 * SET_SYNC_ENABLED 无锁实现（已在串行队列内）。
 * 开启：对齐提交前不写 enabled=true；提交点=对齐末尾 patch / 两边皆空显式 patch；
 * 再挂 alarm，再跑增量（无锁版）。关闭：写 enabled=false 后清 alarm。
 */
async function handleSetSyncEnabledUnlocked(enabled: boolean): Promise<SetSyncEnabledResponse> {
  const startedAt = flowStart('MemorySync', 'SET_SYNC_ENABLED', { enabled })
  /** 对齐已提交且 alarm 已挂：增量失败也保开；catch 不得再 failOpen。 */
  let alignmentCommitted = false
  /** 已写 running：门禁阶段抛错不得污染 runtime。 */
  let runtimeStarted = false
  /** 增量已成功写 idle：后续抛错不得覆写 error。 */
  let incrementalSucceeded = false
  // 每次 setEnabled 递增代际，作废进行中旧增量的回写资格
  bumpMemorySyncEnableEpoch()
  const epochAtStart = getMemorySyncEnableEpoch()
  let generation: MemorySyncGeneration | null = null

  try {
    const binding = await getAccountBinding()
    if (!binding) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    generation = { accountIdAtStart: binding.accountId, epochAtStart }

    // 开同步须有效 Pro（Normative：同步 = Pro + 登录 + 开关）
    if (enabled) {
      if (!(await isProActiveFromSnapshot())) {
        flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, new Error('SYNC_PRO_REQUIRED'))
        return { ok: false, errorCode: 'SYNC_PRO_REQUIRED' }
      }
      const privacyPrefs = await getPrivacyPrefs()
      if (!hasAckedBaseSyncPrivacy(privacyPrefs)) {
        flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, new Error('PRIVACY_NOTICE_REQUIRED'))
        return { ok: false, errorCode: 'PRIVACY_NOTICE_REQUIRED' }
      }
    }

    if (!enabled) {
      // 关闭：先持久化 enabled=false；alarm 清失败则回滚，避免 SW 关 UI 开
      if (await shouldDiscardStaleMemorySyncWrite('set_enabled_off_prefs', generation)) {
        return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
      }
      const syncPrefs = await patchSyncPrefs({ enabled: false })
      try {
        if (await shouldDiscardStaleMemorySyncWrite('set_enabled_off_alarm', generation)) {
          return {
            ok: false,
            errorCode: 'SYNC_PREFS_UPDATE_FAILED',
            error: 'generation_invalidated'
          }
        }
        await ensureMemoryCloudSyncAlarm(false)
      } catch (alarmError) {
        logger.warn('MemorySync', '关闭同步清 alarm 失败，回滚 enabled', alarmError)
        try {
          if (!(await shouldDiscardStaleMemorySyncWrite('set_enabled_off_rollback', generation))) {
            await patchSyncPrefs({ enabled: true })
          }
        } catch (rollbackError) {
          logger.warn('MemorySync', '关闭同步回滚 enabled 失败', rollbackError)
        }
        return {
          ok: false,
          errorCode: 'SYNC_PREFS_UPDATE_FAILED',
          ...(alarmError instanceof Error ? { error: alarmError.message } : {})
        }
      }
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, { enabled: false })
      return {
        ok: true,
        syncPrefs,
        localCount: 0,
        remoteCount: 0
      }
    }

    // 开启：对齐 + 紧跟增量共用同一 running 周期（中间不写 idle）
    // 对齐提交前不写 enabled=true（SW 被杀时保持 false、alarm 不挂）
    // 先读 status 再写 running+counted 同帧，避免首帧「正在同步…」无条。
    if (await shouldDiscardStaleMemorySyncWrite('set_enabled_runtime_start', generation)) {
      return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
    }

    // 对齐提交前失败 → failOpen：关回开关、清 alarm、runtime error（代际失效则不回滚新账号）
    // 失败保留 progress*（若已写入）以便状态行停在真实位置
    const failOpen = async (
      errorCode: AccountSyncErrorCode,
      error?: string
    ): Promise<SetSyncEnabledResponse> => {
      if (await shouldDiscardStaleMemorySyncWrite('set_enabled_fail_open', generation!)) {
        return { ok: false, errorCode, error: error ?? 'generation_invalidated' }
      }
      await patchSyncPrefs({ enabled: false })
      await ensureMemoryCloudSyncAlarm(false)
      await patchSyncRuntime(
        { state: 'error', lastErrorCode: errorCode },
        { clearStartedAt: true, clearLastCompletedAt: true }
      )
      return {
        ok: false,
        errorCode,
        ...(error ? { error } : {})
      }
    }

    const statusBefore = await handleGetSyncStatus()
    if (!statusBefore.ok) {
      return {
        ok: false,
        errorCode: statusBefore.errorCode,
        ...(statusBefore.error ? { error: statusBefore.error } : {})
      }
    }
    // 远端未知不得误判两边皆空或本机盖云
    if (statusBefore.remoteStatusUnknown) {
      return { ok: false, errorCode: 'SYNC_STATUS_FAILED', error: 'remote_status_unknown' }
    }

    const runningStartedAt = new Date().toISOString()
    // 方案 A：四象限判定纳入本机未回收软删墓碑。
    // 当本机存活为 0 但仍有未回收墓碑且云端有数时，走 align_merge 而非 align_remote，
    // 由 LWW 将本地删除墓碑推上云端，防止全删后重开同步整侧拉回复活。
    const localTombstoneCount = statusBefore.localTombstoneCount ?? 0
    const hasLocalTombstones = localTombstoneCount > 0

    if (statusBefore.localCount > 0 && statusBefore.remoteCount === 0) {
      // 对齐段 counted：开段并集=本机条数；与 running 同写
      const alignTotal = resolveAlignOpenTotal({
        branch: 'align_local',
        localCount: statusBefore.localCount,
        remoteCount: statusBefore.remoteCount
      })
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'align_local',
          progressProcessed: 0,
          progressTotal: alignTotal
        },
        { clearLastErrorCode: true }
      )
      runtimeStarted = true
      const replaced = await handleSyncReplaceWithLocal(generation, {
        alignProgressTotal: alignTotal
      })
      if (!replaced.ok) {
        return failOpen(replaced.errorCode, replaced.error)
      }
    } else if (
      statusBefore.localCount === 0 &&
      !hasLocalTombstones &&
      statusBefore.remoteCount > 0
    ) {
      // 开段并集=云端条数；与 running 同写
      const alignTotal = resolveAlignOpenTotal({
        branch: 'align_remote',
        localCount: statusBefore.localCount,
        remoteCount: statusBefore.remoteCount
      })
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'align_remote',
          progressProcessed: 0,
          progressTotal: alignTotal
        },
        { clearLastErrorCode: true }
      )
      runtimeStarted = true
      const replaced = await handleSyncReplaceWithRemote(generation, {
        alignProgressTotal: alignTotal
      })
      if (!replaced.ok) {
        return failOpen(replaced.errorCode, replaced.error)
      }
    } else if (
      (statusBefore.localCount > 0 || hasLocalTombstones) &&
      statusBefore.remoteCount > 0
    ) {
      // 开段并集上界=local(+tombstones)+remote；与 running 同写
      const alignTotal = resolveAlignOpenTotal({
        branch: 'align_merge',
        localCount: statusBefore.localCount + localTombstoneCount,
        remoteCount: statusBefore.remoteCount
      })
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'align_merge',
          progressProcessed: 0,
          progressTotal: alignTotal
        },
        { clearLastErrorCode: true }
      )
      runtimeStarted = true
      const merged = await handleSyncMergeLocalAndRemote(generation, {
        alignProgressTotal: alignTotal
      })
      if (!merged.ok) {
        return failOpen(merged.errorCode, merged.error)
      }
    } else {
      // 两边皆空：仅阶段（无合成分母）；落定走 settle（无计数可直接清）
      if (await shouldDiscardStaleMemorySyncWrite('set_enabled_empty_both_prefs', generation)) {
        return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
      }
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'pull'
        },
        { clearLastErrorCode: true, clearProgressCounts: true }
      )
      runtimeStarted = true
      await patchSyncPrefs({ enabled: true })
    }

    // 摘录对齐之后、asset 首对齐之前：统一 remap localProfile（含双边皆空仅有偏好）
    // 超限走 ASSET_MERGE_BLOCKED：跳过 align，保留阻断态，不推进 asset 水位
    let assetRemapBlocked = false
    let assetAlignAttempted = false
    if (!(await shouldDiscardStaleMemorySyncWrite('set_enabled_asset_remap', generation))) {
      const profileForAsset = await getOrCreateLocalProfile()
      const remapResult = await remapLocalProfileCatchingPreferenceLimit({
        localProfileId: profileForAsset.localProfileId,
        accountId: binding.accountId,
        generation,
        discardResource: 'set_enabled_asset_remap_limit'
      })
      if (remapResult.preferenceMergeBlocked) {
        assetRemapBlocked = true
        assetAlignAttempted = true
      }
    }

    // 亲写偏好 asset 四象限（失败不回滚摘录/开关；超限阻断仅记状态）
    // 重新取 token 后须 token.userId === binding.accountId，且代际仍有效
    // asset 失败：本轮单次尝试、不紧循环重试；落定后写 runtime error（部分失败），禁止冒充全成功
    const assetGeneration = generation!
    let assetPartialFailureCode: string | null = null
    if (
      !assetRemapBlocked &&
      !(await shouldDiscardStaleMemorySyncWrite('set_enabled_asset_token', assetGeneration))
    ) {
      const assetToken = await requireAccessToken()
      if (
        assetToken &&
        assetToken.userId === binding.accountId &&
        (await isMemorySyncGenerationValid(
          assetGeneration.accountIdAtStart,
          assetGeneration.epochAtStart
        ))
      ) {
        assetAlignAttempted = true
        const assetAlign = await alignPreferenceAssets({
          accessToken: assetToken.accessToken,
          ownerId: binding.accountId,
          isGenerationValid: () =>
            isMemorySyncGenerationValid(
              assetGeneration.accountIdAtStart,
              assetGeneration.epochAtStart
            )
        })
        if (!assetAlign.ok) {
          assetPartialFailureCode = assetAlign.errorCode
          logger.warn('MemorySync', 'SET_SYNC_ENABLED 后 asset 对齐未完成（摘录已提交）', {
            errorCode: assetAlign.errorCode,
            error: assetAlign.error ?? null
          })
        }
      } else if (assetToken && assetToken.userId !== binding.accountId) {
        logger.info('MemorySync', 'SET_SYNC_ENABLED asset 段 token/账号不一致，中止 asset', {
          tokenUserId: assetToken.userId,
          bindingAccountId: binding.accountId
        })
      }
    }

    // 先挂 alarm，成功后再置 alignmentCommitted；alarm 失败不得保开无 alarm
    if (await shouldDiscardStaleMemorySyncWrite('set_enabled_alarm_on', generation)) {
      return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
    }
    await ensureMemoryCloudSyncAlarm(true)
    alignmentCommitted = true
    kickMediaUploadQueue()
    kickMediaDownloadQueue()

    // 紧跟增量（无锁）；本轮已跑过 asset 对齐则跳过同秒重复拉推。
    // carryProgress：对齐段 counted 延续到增量 pull，避免中途条消失。
    // asset 已失败：禁止增量 settle 写 lastCompletedAt（否则会冒充全成功，且与 UI 读竞态）。
    const incremental = await handleIncrementalMemorySyncUnlocked({
      skipPreferenceAssetSync: assetAlignAttempted,
      carryProgress: true,
      skipSettleOnSuccess: Boolean(assetPartialFailureCode)
    })
    if (!incremental.ok) {
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
        enabled: true,
        incrementalFailed: true,
        incrementalErrorCode: incremental.errorCode,
        assetPartialFailure: assetPartialFailureCode
      })
      const statusAfterFail = await handleGetSyncStatus()
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: statusAfterFail.ok ? statusAfterFail.localCount : 0,
        remoteCount: statusAfterFail.ok ? statusAfterFail.remoteCount : 0
      }
    }
    incrementalSucceeded = true

    // 摘录增量已成功但 asset 首对齐失败：落定 error，清完成时间，禁止冒充全成功
    if (assetPartialFailureCode) {
      await patchMemorySyncRuntimeSafe(
        {
          state: 'error',
          lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
        },
        { clearStartedAt: true, clearLastCompletedAt: true },
        'asset 部分失败写 runtime 失败'
      )
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
        enabled: true,
        assetPartialFailure: assetPartialFailureCode
      })
      const statusAfterAssetFail = await handleGetSyncStatus()
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: statusAfterAssetFail.ok ? statusAfterAssetFail.localCount : 0,
        remoteCount: statusAfterAssetFail.ok ? statusAfterAssetFail.remoteCount : 0
      }
    }

    const status = await handleGetSyncStatus()
    if (!status.ok) {
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
        enabled: true,
        statusReadFailed: true,
        statusErrorCode: status.errorCode
      })
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: 0,
        remoteCount: 0
      }
    }

    flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
      enabled,
      localCount: status.localCount,
      remoteCount: status.remoteCount
    })

    return {
      ok: true,
      syncPrefs: await readSyncPrefsSafe(true),
      localCount: status.localCount,
      remoteCount: status.remoteCount
    }
  } catch (error) {
    flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, error)
    if (incrementalSucceeded) {
      // 增量已成功：保留 idle+lastCompletedAt；不得覆写 error
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: 0,
        remoteCount: 0
      }
    }
    if (enabled && alignmentCommitted) {
      try {
        if (
          generation &&
          !(await shouldDiscardStaleMemorySyncWrite('set_enabled_catch_after_align', generation))
        ) {
          await patchSyncRuntime(
            {
              state: 'error',
              lastErrorCode: 'SYNC_PREFS_UPDATE_FAILED'
            },
            { clearStartedAt: true, clearLastCompletedAt: true }
          )
        }
      } catch (runtimeError) {
        logger.warn('MemorySync', '对齐后异常写 runtime 失败', runtimeError)
      }
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: 0,
        remoteCount: 0
      }
    }
    if (enabled && !alignmentCommitted && runtimeStarted) {
      try {
        if (
          generation &&
          !(await shouldDiscardStaleMemorySyncWrite('set_enabled_catch_rollback', generation))
        ) {
          await patchSyncPrefs({ enabled: false })
          await ensureMemoryCloudSyncAlarm(false)
          await patchSyncRuntime(
            {
              state: 'error',
              lastErrorCode: 'SYNC_PREFS_UPDATE_FAILED'
            },
            { clearStartedAt: true, clearLastCompletedAt: true }
          )
        }
      } catch (rollbackError) {
        logger.warn('MemorySync', '对齐前提交失败回滚异常', rollbackError)
      }
    }
    // 门禁读阶段（binding/Pro/privacy）抛错且尚未写 running：不污染 runtime
    return {
      ok: false,
      errorCode: 'SYNC_PREFS_UPDATE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 本机 ∪ 云端按 id 合并，写回本机与云端（开同步双边都有时）。
 * 同 id：updatedAt 较新胜；相等保留云端。孤儿桶不动。
 * 先写云端再写本机；pull 空但 status 有数则中止，防止 454→5。
 */
