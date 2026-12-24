/**
 * 用户主动同步 / 退出冲刷：阻塞等待图片上传与云字节下拉队列排空（含超时与诚实失败）。
 */

import { MEMORY_MEDIA_UPLOAD_CONCURRENCY } from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { isPushBackoffActive } from '@/core/identity/sync-push-backoff'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { downloadCloudMediaRef } from '@/application/sync/media-byte-download'
import { runMediaRefPullRound } from '@/application/sync/media-byte-sync-pull'
import {
  clearMediaUploadBackoffForUserRetry,
  collectMediaUploadWork,
  isMediaQuotaBlocked,
  pushPendingMediaRefs,
  uploadMediaVariant
} from '@/application/sync/media-byte-sync'
import {
  kickMediaDownloadQueue,
  scheduleMediaDownloadAlarm
} from '@/application/sync/media-download-queue'
import {
  kickMediaUploadQueue,
  scheduleMediaUploadAlarm,
  snapshotMediaUploadingSha256
} from '@/application/sync/media-upload-queue'
import { recordExtensionMediaSyncProbe } from '@/infrastructure/sync/media-sync-probe'
import { logger } from '@/infrastructure/logging/logger'

/** 默认用户等待上限（毫秒）。 */
export const MEDIA_SYNC_USER_WAIT_TIMEOUT_MS = 120_000

export type MediaQueueWaitFailureReason =
  | 'sync_disabled'
  | 'not_authenticated'
  | 'privacy_blocked'
  | 'not_pro'
  | 'quota_blocked'
  | 'backoff'
  | 'timeout'
  | 'pending_after_errors'

export type WaitMediaQueuesForSyncResult =
  | { ok: true; initialTotal: number }
  | {
      ok: false
      reason: MediaQueueWaitFailureReason
      /** 等待结束时仍剩余的工作项（分母为进入媒体段时的 initialTotal） */
      remaining: number
      initialTotal: number
      lastErrorCode?: string
    }

export type MediaSyncQueueWorkSnapshot = {
  uploadPending: number
  downloadPending: number
  uploading: number
  total: number
}

type GateSnapshot = {
  syncEnabled: boolean
  privacyAcked: boolean
  proActive: boolean
  quotaBlocked: boolean
  uploadBackoff: boolean
  pullBackoff: boolean
  uploadBackoffCode?: string
  pullBackoffCode?: string
}

async function readGate(ownerId: string): Promise<GateSnapshot & { ownerId: string }> {
  const binding = await getAccountBinding()
  const prefs = await getSyncPrefs()
  const privacy = await getPrivacyPrefs()
  const nowMs = Date.now()
  return {
    ownerId,
    syncEnabled: prefs.enabled && Boolean(binding),
    privacyAcked: hasAckedImageSyncPrivacy(privacy),
    proActive: await isProActiveFromSnapshot(),
    quotaBlocked: isMediaQuotaBlocked(),
    uploadBackoff: isPushBackoffActive(prefs.mediaPushBackoff, nowMs),
    pullBackoff: isPushBackoffActive(prefs.mediaPullBackoff, nowMs),
    ...(prefs.mediaPushBackoff?.lastErrorCode
      ? { uploadBackoffCode: prefs.mediaPushBackoff.lastErrorCode }
      : {}),
    ...(prefs.mediaPullBackoff?.lastErrorCode
      ? { pullBackoffCode: prefs.mediaPullBackoff.lastErrorCode }
      : {})
  }
}

function countDueCloudPendingRefs(
  refs: Awaited<ReturnType<typeof memoryMediaRepository.listRefsByOwner>>
): number {
  const nowIso = new Date().toISOString()
  let n = 0
  for (const ref of refs) {
    if (ref.deletedAt != null || ref.blobSha256 == null) {
      continue
    }
    // 进行中也计入剩余，避免 wait 误以为已排空
    if (ref.status === 'cloud_fetching') {
      n += 1
      continue
    }
    if (ref.status === 'cloud_pending' && (ref.nextRetryAt == null || ref.nextRetryAt <= nowIso)) {
      n += 1
    }
  }
  return n
}

/** 全量待传变体数 + 云 pending 下拉 ref 数（认领队列；只读计数）。 */
export async function measureMediaSyncQueueWork(
  ownerId: string,
  options?: { bypassMediaPushBackoff?: boolean }
): Promise<MediaSyncQueueWorkSnapshot> {
  const uploadBatch = await collectMediaUploadWork(ownerId, 10_000, options)
  const refs = await memoryMediaRepository.listRefsByOwner(ownerId)
  const downloadPending = countDueCloudPendingRefs(refs)
  const uploading = snapshotMediaUploadingSha256().size
  const uploadPending = uploadBatch.length
  return {
    uploadPending,
    downloadPending,
    uploading,
    total: uploadPending + downloadPending + uploading
  }
}

type WaitMediaQueuesFailure = Extract<WaitMediaQueuesForSyncResult, { ok: false }>

function mapGateToFailure(
  gate: GateSnapshot,
  remaining: number,
  initialTotal: number,
  options?: { ignoreBackoff?: boolean }
): WaitMediaQueuesFailure | null {
  if (!gate.syncEnabled) {
    return { ok: false, reason: 'sync_disabled', remaining, initialTotal }
  }
  if (!gate.privacyAcked && remaining > 0) {
    return { ok: false, reason: 'privacy_blocked', remaining, initialTotal }
  }
  if (!gate.proActive && remaining > 0) {
    return { ok: false, reason: 'not_pro', remaining, initialTotal }
  }
  if (gate.quotaBlocked && remaining > 0) {
    return { ok: false, reason: 'quota_blocked', remaining, initialTotal }
  }
  if (
    options?.ignoreBackoff !== true &&
    (gate.uploadBackoff || gate.pullBackoff) &&
    remaining > 0
  ) {
    const lastErrorCode = gate.uploadBackoffCode ?? gate.pullBackoffCode
    return {
      ok: false,
      reason: 'backoff',
      remaining,
      initialTotal,
      ...(lastErrorCode ? { lastErrorCode } : {})
    }
  }
  return null
}

export type WaitMediaQueuesForSyncOptions = {
  ownerId: string
  timeoutMs?: number
  /** 写入 sync_runtime 原始计数（processed/total） */
  onProgress?: (processed: number, total: number) => void | Promise<void>
  probeTag?: 'user_sync' | 'sign_out'
}

/**
 * 阻塞排空媒体上传 + 云字节下拉；成功才应报「同步完成」。
 */
export async function waitMediaQueuesForUserSync(
  options: WaitMediaQueuesForSyncOptions
): Promise<WaitMediaQueuesForSyncResult> {
  const timeoutMs = options.timeoutMs ?? MEDIA_SYNC_USER_WAIT_TIMEOUT_MS
  const probeTag = options.probeTag ?? 'user_sync'
  const binding = await getAccountBinding()
  if (!binding) {
    return { ok: false, reason: 'not_authenticated', remaining: 0, initialTotal: 0 }
  }

  await clearMediaUploadBackoffForUserRetry()

  if (probeTag === 'sign_out') {
    recordExtensionMediaSyncProbe('sign_out_flush_started')
  } else {
    logger.info('MemorySync', '用户同步：等待媒体队列排空', { timeoutMs })
  }

  const startedMs = Date.now()
  let initialTotal = 0
  const report = async (remaining: number) => {
    if (initialTotal <= 0) {
      return
    }
    const processed = Math.min(initialTotal, Math.max(0, initialTotal - remaining))
    await options.onProgress?.(processed, initialTotal)
  }

  const measureOpts = { bypassMediaPushBackoff: true as const }
  const gateOpts = { ignoreBackoff: true as const }

  for (let round = 0; ; round += 1) {
    if (Date.now() - startedMs > timeoutMs) {
      const snap = await measureMediaSyncQueueWork(options.ownerId, measureOpts)
      if (snap.total > 0) {
        kickMediaUploadQueue()
        kickMediaDownloadQueue()
        void scheduleMediaUploadAlarm(0.5)
        void scheduleMediaDownloadAlarm(0.5)
        if (probeTag === 'sign_out') {
          recordExtensionMediaSyncProbe('sign_out_flush_done', {
            rounds: round,
            quotaBlocked: false
          })
        }
        logger.warn('MemorySync', '媒体队列等待超时，后台续跑', {
          remaining: snap.total,
          timeoutMs
        })
        await report(snap.total)
        return {
          ok: false,
          reason: 'timeout',
          remaining: snap.total,
          initialTotal: initialTotal || snap.total
        }
      }
      return { ok: true, initialTotal }
    }

    await clearMediaUploadBackoffForUserRetry()

    const gate = await readGate(options.ownerId)
    const work = await measureMediaSyncQueueWork(options.ownerId, measureOpts)
    if (initialTotal === 0 && work.total > 0) {
      initialTotal = work.total
    }
    await report(work.total)

    const blocked = mapGateToFailure(gate, work.total, initialTotal, gateOpts)
    if (blocked) {
      if (probeTag === 'sign_out') {
        recordExtensionMediaSyncProbe('sign_out_flush_skipped', { reason: blocked.reason })
      }
      return blocked
    }

    if (work.total === 0) {
      await pushPendingMediaRefs(options.ownerId)
      await runMediaRefPullRound(options.ownerId)
      const afterPull = await measureMediaSyncQueueWork(options.ownerId, measureOpts)
      if (afterPull.total === 0) {
        if (probeTag === 'sign_out') {
          recordExtensionMediaSyncProbe('sign_out_flush_done', {
            rounds: round,
            quotaBlocked: false
          })
        }
        return { ok: true, initialTotal }
      }
      if (initialTotal === 0) {
        initialTotal = afterPull.total
      }
      continue
    }

    let progressed = false
    let allUploadRetry = false
    let allDownloadRetry = false
    let downloadLastReasonCode: string | undefined

    const uploadBatch = await collectMediaUploadWork(
      options.ownerId,
      MEMORY_MEDIA_UPLOAD_CONCURRENCY,
      measureOpts
    )
    if (uploadBatch.length > 0) {
      const uploadOutcomes = await Promise.all(uploadBatch.map(item => uploadMediaVariant(item)))
      allUploadRetry =
        uploadOutcomes.length > 0 && uploadOutcomes.every(outcome => outcome === 'retry')
      if (uploadOutcomes.some(outcome => outcome === 'ok' || outcome === 'dead')) {
        progressed = true
      }
    }

    const downloadBatch = await memoryMediaRepository.claimCloudPendingRefs(
      MEMORY_MEDIA_UPLOAD_CONCURRENCY
    )
    if (downloadBatch.length > 0) {
      const downloadOutcomes = await Promise.all(
        downloadBatch.map(ref => downloadCloudMediaRef(ref))
      )
      allDownloadRetry =
        downloadOutcomes.length > 0 && downloadOutcomes.every(outcome => outcome === 'retry')
      if (downloadOutcomes.some(outcome => outcome === 'ok' || outcome === 'dead')) {
        progressed = true
      }
      if (allDownloadRetry) {
        downloadLastReasonCode = 'media_download_retry'
      }
    }

    if (allUploadRetry || allDownloadRetry) {
      const snap = await measureMediaSyncQueueWork(options.ownerId, measureOpts)
      await report(snap.total)
      const prefsAfter = await getSyncPrefs()
      const lastErrorCode =
        prefsAfter.mediaPushBackoff?.lastErrorCode ??
        prefsAfter.mediaPullBackoff?.lastErrorCode ??
        downloadLastReasonCode
      logger.warn('MemorySync', '媒体队列本轮全 retry，停止等待', {
        allUploadRetry,
        allDownloadRetry,
        remaining: snap.total,
        ...(lastErrorCode ? { lastErrorCode } : {})
      })
      return {
        ok: false,
        reason: 'pending_after_errors',
        remaining: snap.total,
        initialTotal: initialTotal || snap.total,
        ...(lastErrorCode ? { lastErrorCode } : {})
      }
    }

    if (!progressed) {
      await runMediaRefPullRound(options.ownerId)
      const afterIdle = await measureMediaSyncQueueWork(options.ownerId, measureOpts)
      await report(afterIdle.total)
      const gateAfter = await readGate(options.ownerId)
      const blockedAfter = mapGateToFailure(gateAfter, afterIdle.total, initialTotal, gateOpts)
      if (blockedAfter) {
        return blockedAfter
      }
      if (afterIdle.total === 0) {
        await pushPendingMediaRefs(options.ownerId)
        return { ok: true, initialTotal }
      }
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
}

/** 退出冲刷兼容：映射为旧 result 形。 */
export function mapWaitResultToSignOutFlush(
  result: WaitMediaQueuesForSyncResult
): import('@/application/sync/media-upload-queue').FlushMediaUploadForSignOutResult {
  if (result.ok) {
    return {
      syncDisabled: false,
      privacyBlocked: false,
      notPro: false,
      quotaBlocked: false
    }
  }
  switch (result.reason) {
    case 'sync_disabled':
    case 'not_authenticated':
      return {
        syncDisabled: true,
        privacyBlocked: false,
        notPro: false,
        quotaBlocked: false
      }
    case 'privacy_blocked':
      return {
        syncDisabled: false,
        privacyBlocked: true,
        notPro: false,
        quotaBlocked: false
      }
    case 'not_pro':
      return {
        syncDisabled: false,
        privacyBlocked: false,
        notPro: true,
        quotaBlocked: false
      }
    case 'quota_blocked':
      return {
        syncDisabled: false,
        privacyBlocked: false,
        notPro: false,
        quotaBlocked: true
      }
    case 'backoff':
    case 'timeout':
    case 'pending_after_errors':
      return {
        syncDisabled: false,
        privacyBlocked: false,
        notPro: false,
        quotaBlocked: false
      }
    default:
      return {
        syncDisabled: false,
        privacyBlocked: false,
        notPro: false,
        quotaBlocked: false
      }
  }
}
