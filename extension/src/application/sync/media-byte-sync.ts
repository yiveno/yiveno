/**
 * 摘录图片字节上传（ADR-035 · F）：独立水位与队列；不进 memorySyncLifecycleTail。
 * 顺序：presign → R2 PUT → confirm → refs push；web 先于 orig。
 */

import type { MediaBlobVariant } from '@/core/sync/media-blob-variant'
import { putMediaBytesToR2PresignedUrl, R2PresignPutFailure } from '@/core/sync/r2-presign-put'
import {
  checksumBase64FromBytes,
  sha256HexToChecksumBase64
} from '@/core/sync/media-sha256-checksum'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { buildNextPushBackoff, isPushBackoffActive } from '@/core/identity/sync-push-backoff'
import {
  mergePushDeadLetterEntry,
  type PushDeadLetterEntry
} from '@/core/identity/sync-push-dead-letter'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import {
  clearMediaSyncBackoffFieldsInPrefs,
  getSyncPrefs,
  patchSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import {
  confirmMediaUpload,
  presignMediaPut,
  pushMediaRefs,
  type UserMediaRefAssetPayload
} from '@/infrastructure/messaging/media-sync-api-client'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import type {
  MemoryMediaBlobRecord,
  MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { recordExtensionMediaSyncProbe } from '@/infrastructure/sync/media-sync-probe'
import { logger } from '@/infrastructure/logging/logger'

export type MediaUploadWorkItem = {
  ownerId: string
  sha256: string
  variant: MediaBlobVariant
}

let quotaBlockedUntilAck = false

/** 测试：重置配额阻断记忆。 */
export function resetMediaQuotaBlockedForTests(): void {
  quotaBlockedUntilAck = false
}

/** 用户主动重试上传前：清内存侧配额熔断（与 mediaPushBackoff 持久退避一并由 handler 清）。 */
export function clearMediaUploadRetryGate(): void {
  quotaBlockedUntilAck = false
}

/** 用户主动同步：清持久媒体退避（物理删键）+ 内存配额门。 */
export async function clearMediaUploadBackoffForUserRetry(): Promise<void> {
  clearMediaUploadRetryGate()
  await clearMediaSyncBackoffFieldsInPrefs()
}

export function isMediaQuotaBlocked(): boolean {
  return quotaBlockedUntilAck
}

function deadLetterKey(sha256: string, variant: MediaBlobVariant): string {
  return `${sha256}:${variant}`
}

function variantUploadedAt(
  blob: MemoryMediaBlobRecord,
  variant: MediaBlobVariant
): string | null | undefined {
  return variant === 'web' ? blob.cloudUploadedWebAt : blob.cloudUploadedOrigAt
}

function bytesForVariant(
  blob: MemoryMediaBlobRecord,
  variant: MediaBlobVariant
): ArrayBuffer | null {
  if (variant === 'web') {
    return blob.bytes
  }
  if (blob.originalBytes instanceof ArrayBuffer) {
    return blob.originalBytes
  }
  if (blob.encodedKind === 'original') {
    return blob.bytes
  }
  return null
}

export type CollectMediaUploadWorkOptions = {
  /** 用户主动同步排空：忽略 mediaPushBackoff，由调用方负责先清退避。 */
  bypassMediaPushBackoff?: boolean
}

/** 收集下一批待传变体（web 优先）。 */
export async function collectMediaUploadWork(
  ownerId: string,
  limit: number,
  options?: CollectMediaUploadWorkOptions
): Promise<MediaUploadWorkItem[]> {
  const prefs = await getSyncPrefs()
  if (!prefs.enabled) {
    return []
  }
  const privacy = await getPrivacyPrefs()
  if (!hasAckedImageSyncPrivacy(privacy)) {
    recordExtensionMediaSyncProbe('privacy_blocked')
    return []
  }
  if (!(await isProActiveFromSnapshot())) {
    return []
  }
  if (quotaBlockedUntilAck) {
    return []
  }
  const nowMs = Date.now()
  if (
    options?.bypassMediaPushBackoff !== true &&
    isPushBackoffActive(prefs.mediaPushBackoff, nowMs)
  ) {
    return []
  }
  const deadLetters = prefs.mediaPushDeadLetters ?? {}
  const blobs = await memoryMediaRepository.listBlobsByOwner(ownerId)
  const refs = await memoryMediaRepository.listRefsByOwner(ownerId)
  const liveReadySha = new Set(
    refs
      .filter(r => r.status === 'ready' && r.blobSha256 && r.deletedAt == null)
      .map(r => r.blobSha256 as string)
  )
  const work: MediaUploadWorkItem[] = []
  for (const blob of blobs) {
    if (!liveReadySha.has(blob.sha256)) {
      continue
    }
    if (variantUploadedAt(blob, 'web') == null) {
      if (!deadLetters[deadLetterKey(blob.sha256, 'web')]) {
        work.push({ ownerId, sha256: blob.sha256, variant: 'web' })
      }
    } else if (variantUploadedAt(blob, 'orig') == null) {
      const origBytes = bytesForVariant(blob, 'orig')
      if (origBytes && !deadLetters[deadLetterKey(blob.sha256, 'orig')]) {
        work.push({ ownerId, sha256: blob.sha256, variant: 'orig' })
      }
    }
    if (work.length >= limit) {
      break
    }
  }
  return work.slice(0, limit)
}

function mediaUploadFailureDetail(error: unknown): {
  reasonCode: string
  httpStatus?: number
  s3ErrorCode?: string
  stage: 'put' | 'confirm' | 'presign' | 'unknown'
} {
  if (error instanceof R2PresignPutFailure) {
    return {
      reasonCode: error.reasonCode,
      httpStatus: error.httpStatus,
      ...(error.s3ErrorCode != null ? { s3ErrorCode: error.s3ErrorCode } : {}),
      stage: 'put'
    }
  }
  if (error instanceof FetchFailureError) {
    const reasonCode = error.message.trim() || 'fetch_failed'
    const stage =
      reasonCode.startsWith('media_confirm') || reasonCode === 'media_confirm_object_missing'
        ? 'confirm'
        : reasonCode.startsWith('media_presign') || reasonCode === 'media_presign_failed'
          ? 'presign'
          : 'unknown'
    return {
      reasonCode,
      ...(error.status !== undefined ? { httpStatus: error.status } : {}),
      stage
    }
  }
  const msg = error instanceof Error ? error.message : String(error)
  const stage = msg.startsWith('r2_put') ? 'put' : 'unknown'
  return { reasonCode: msg, stage }
}

async function requireDeviceAccessToken(): Promise<{ accessToken: string } | null> {
  const device = await getDeviceSession()
  if (!device?.deviceToken) {
    return null
  }
  return { accessToken: device.deviceToken }
}

/** 上传单变体；成功写本地已传标记。 */
export async function uploadMediaVariant(
  item: MediaUploadWorkItem
): Promise<'ok' | 'retry' | 'dead'> {
  const token = await requireDeviceAccessToken()
  if (!token) {
    return 'retry'
  }
  const blob = await memoryMediaRepository.getBlob(item.ownerId, item.sha256)
  if (!blob) {
    return 'dead'
  }
  const bytes = bytesForVariant(blob, item.variant)
  if (!bytes) {
    if (item.variant === 'orig') {
      await memoryMediaRepository.markCloudVariantUploaded({
        ownerId: item.ownerId,
        sha256: item.sha256,
        variant: 'orig',
        confirmedAt: new Date().toISOString()
      })
      return 'ok'
    }
    return 'dead'
  }
  const byteSize = bytes.byteLength
  const checksumForPut = await checksumBase64FromBytes(bytes)
  const shaCheck = sha256HexToChecksumBase64(item.sha256)
  if (checksumForPut !== shaCheck && item.variant === 'web') {
    logger.warn('MemorySync', 'web 变体 sha256 与字节不一致，PUT 用实字节 checksum', {
      sha256: item.sha256
    })
  }
  if (blob.byteSize > 0 && blob.byteSize !== byteSize) {
    logger.warn('MemorySync', 'blob.byteSize 与字节长度不一致，预签用实长', {
      sha256: item.sha256,
      metaByteSize: blob.byteSize,
      actualByteSize: byteSize
    })
  }
  try {
    const signed = await presignMediaPut(token.accessToken, {
      sha256: item.sha256,
      variant: item.variant,
      byteSize,
      checksumSha256Base64: checksumForPut
    })
    await putMediaBytesToR2PresignedUrl(signed, bytes)
    await confirmMediaUpload(token.accessToken, {
      sha256: item.sha256,
      variant: item.variant
    })
    const confirmedAt = new Date().toISOString()
    await memoryMediaRepository.markCloudVariantUploaded({
      ownerId: item.ownerId,
      sha256: item.sha256,
      variant: item.variant,
      confirmedAt
    })
    await clearMediaSyncBackoffFieldsInPrefs()
    recordExtensionMediaSyncProbe('upload_success', { variant: item.variant })
    return 'ok'
  } catch (error) {
    const failure = mediaUploadFailureDetail(error)
    const { reasonCode: code, httpStatus: status, s3ErrorCode, stage } = failure
    if (stage === 'put') {
      logger.warn('MemorySync', 'R2 PUT 失败', {
        httpStatus: status,
        s3ErrorCode: s3ErrorCode ?? null,
        reasonCode: code,
        byteSize
      })
    } else if (stage === 'confirm') {
      logger.warn('MemorySync', '媒体 confirm 失败', {
        httpStatus: status,
        reasonCode: code
      })
    }
    if (code === 'media_quota_exceeded' || status === 413) {
      quotaBlockedUntilAck = true
      recordExtensionMediaSyncProbe('quota_blocked')
      return 'retry'
    }
    if (code === 'invalid_payload' || code === 'owner_mismatch') {
      await markMediaDeadLetter(
        item,
        code === 'owner_mismatch' ? 'owner_mismatch' : 'invalid_payload'
      )
      recordExtensionMediaSyncProbe('upload_dead_letter')
      return 'dead'
    }
    const nowMs = Date.now()
    const prefs = await getSyncPrefs()
    const nextBackoff = buildNextPushBackoff({
      previous: prefs.mediaPushBackoff,
      nowMs,
      lastErrorCode: code
    })
    await patchSyncPrefs({ mediaPushBackoff: nextBackoff })
    recordExtensionMediaSyncProbe('upload_failed', {
      reasonCode: code,
      stage,
      ...(status !== undefined ? { httpStatus: status } : {}),
      ...(s3ErrorCode ? { s3ErrorCode } : {})
    })
    return 'retry'
  }
}

async function markMediaDeadLetter(
  item: MediaUploadWorkItem,
  reason: 'invalid_payload' | 'owner_mismatch'
): Promise<void> {
  const prefs = await getSyncPrefs()
  const key = deadLetterKey(item.sha256, item.variant)
  const existing = prefs.mediaPushDeadLetters?.[key]
  const nowIso = new Date().toISOString()
  const entry: PushDeadLetterEntry = mergePushDeadLetterEntry(existing, {
    reason,
    nowIso,
    updatedAtAtFailure: nowIso
  })
  await patchSyncPrefs({
    mediaPushDeadLetters: {
      ...(prefs.mediaPushDeadLetters ?? {}),
      [key]: entry
    }
  })
}

function refToAsset(
  ref: MemoryMediaRefRecord,
  blob: MemoryMediaBlobRecord
): UserMediaRefAssetPayload {
  return {
    ownerId: ref.ownerId,
    memoryItemId: ref.memoryItemId,
    sha256: ref.blobSha256!,
    sourceUrl: ref.sourceUrl,
    alt: ref.alt,
    width: blob.width,
    height: blob.height,
    mimeType: blob.mimeType,
    byteSize: blob.byteSize,
    encodedKind: blob.encodedKind,
    isAnimated: blob.isAnimated,
    hasAlpha: blob.hasAlpha,
    originalByteSize: blob.originalByteSize,
    originalMimeType: blob.originalMimeType,
    updatedAt: ref.updatedAt,
    ...(ref.deletedAt ? { deletedAt: ref.deletedAt } : {})
  }
}

/** 推送 refs 并推进 mediaRefLastPushedAt；成功后收割墓碑。 */
export async function pushPendingMediaRefs(ownerId: string): Promise<void> {
  const prefs = await getSyncPrefs()
  if (!prefs.enabled) {
    return
  }
  if (!hasAckedImageSyncPrivacy(await getPrivacyPrefs())) {
    return
  }
  const token = await requireDeviceAccessToken()
  if (!token) {
    return
  }
  const since = prefs.mediaRefLastPushedAt
  const refs = await memoryMediaRepository.listRefsByOwner(ownerId)
  const blobs = await memoryMediaRepository.listBlobsByOwner(ownerId)
  const blobMap = new Map(blobs.map(b => [b.sha256, b]))
  const toPush = refs.filter(ref => {
    if (!ref.blobSha256) {
      return false
    }
    const blob = blobMap.get(ref.blobSha256)
    if (!blob) {
      return false
    }
    if (ref.deletedAt == null && ref.status !== 'ready') {
      return false
    }
    if (ref.deletedAt == null && blob.cloudUploadedWebAt == null) {
      return false
    }
    if (since && ref.updatedAt <= since && ref.deletedAt == null) {
      return false
    }
    return true
  })
  if (toPush.length === 0) {
    return
  }
  const payloads: UserMediaRefAssetPayload[] = []
  for (const ref of toPush.slice(0, 500)) {
    const blob = blobMap.get(ref.blobSha256!)!
    payloads.push(refToAsset(ref, blob))
  }
  await pushMediaRefs(token.accessToken, payloads)
  let maxUpdated = since ?? payloads[0]!.updatedAt
  for (const p of payloads) {
    if (p.updatedAt > maxUpdated) {
      maxUpdated = p.updatedAt
    }
    if (p.deletedAt && p.deletedAt > maxUpdated) {
      maxUpdated = p.deletedAt
    }
  }
  await patchSyncPrefs({ mediaRefLastPushedAt: maxUpdated })
  await memoryMediaRepository.harvestTombstonedRefs(ownerId, maxUpdated)
}

/** 清媒体水位与已传标记（删云 / 换号路径）。 */
export async function resetLocalMediaSyncState(ownerId: string): Promise<void> {
  quotaBlockedUntilAck = false
  await memoryMediaRepository.clearCloudUploadMarkersForOwner(ownerId)
  await clearMediaSyncBackoffFieldsInPrefs()
  await patchSyncPrefs({
    mediaRefLastPulledAt: undefined,
    mediaRefLastPushedAt: undefined,
    mediaPushDeadLetters: undefined
  })
}

/** 账号桶上传一轮：先字节后 refs。 */
export async function runMediaByteUploadRound(): Promise<void> {
  const binding = await getAccountBinding()
  if (!binding) {
    return
  }
  const ownerId = binding.accountId
  const work = await collectMediaUploadWork(ownerId, 4)
  for (const item of work) {
    const outcome = await uploadMediaVariant(item)
    if (outcome === 'retry') {
      break
    }
  }
  await pushPendingMediaRefs(ownerId)
}
