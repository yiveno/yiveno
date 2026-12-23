/**
 * 云端媒体 refs 下拉（G）：独立水位；与 memory_items 乱序容忍；不推 ready 冒充已同步。
 */

import { hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { buildNextPushBackoff, isPushBackoffActive } from '@/core/identity/sync-push-backoff'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import {
  pullMediaRefs,
  type UserMediaRefAssetPayload
} from '@/infrastructure/messaging/media-sync-api-client'
import { MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import type { MemoryMediaEncodedKind } from '@/infrastructure/indexeddb/memory-media-types'
import type { MemoryMediaRefRecord } from '@/infrastructure/indexeddb/memory-media-types'
import {
  refKeyFromRemoteMediaAsset,
  sourceUrlFromRemoteMediaAsset
} from '@/application/sync/media-ref-key-from-remote'
import { kickMediaDownloadQueue } from '@/application/sync/media-download-queue'
import { recordExtensionMediaSyncProbe } from '@/infrastructure/sync/media-sync-probe'
import { logger } from '@/infrastructure/logging/logger'

async function requireToken(): Promise<string | null> {
  const device = await getDeviceSession()
  return device?.deviceToken ?? null
}

function buildPendingRef(
  asset: UserMediaRefAssetPayload,
  refKey: string,
  sourceUrl: string
): MemoryMediaRefRecord {
  const nowIso = new Date().toISOString()
  return {
    id: `${asset.ownerId}\0${asset.memoryItemId}\0${refKey}`,
    ownerId: asset.ownerId,
    memoryItemId: asset.memoryItemId,
    refKey,
    sourceKind: 'markdown_image',
    sourceUrl,
    sourceUrlHash: asset.sha256.slice(0, 32),
    urlLooksSigned: false,
    alt: asset.alt,
    status: 'cloud_pending',
    blobSha256: asset.sha256,
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: nowIso,
    updatedAt: asset.updatedAt,
    deletedAt: asset.deletedAt ?? null
  }
}

/** 单轮 refs 下拉并落 cloud_pending；成功才推进 mediaRefLastPulledAt。 */
export async function runMediaRefPullRound(ownerId: string): Promise<void> {
  const prefs = await getSyncPrefs()
  if (!prefs.enabled) {
    return
  }
  if (!hasAckedImageSyncPrivacy(await getPrivacyPrefs())) {
    recordExtensionMediaSyncProbe('privacy_blocked')
    return
  }
  if (!(await isProActiveFromSnapshot())) {
    return
  }
  const token = await requireToken()
  if (!token) {
    return
  }
  const nowMs = Date.now()
  if (isPushBackoffActive(prefs.mediaPullBackoff, nowMs)) {
    return
  }

  let remoteRefs: UserMediaRefAssetPayload[] = []
  try {
    const since = prefs.mediaRefLastPulledAt
    const pulled = await pullMediaRefs(token, since ? { since } : undefined)
    remoteRefs = pulled.refs.filter(r => r.ownerId === ownerId)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    const nextBackoff = buildNextPushBackoff({
      previous: prefs.mediaPullBackoff,
      nowMs,
      lastErrorCode: msg
    })
    await patchSyncPrefs({ mediaPullBackoff: nextBackoff })
    recordExtensionMediaSyncProbe('pull_failed')
    logger.warn('MemorySync', '媒体 refs 下拉失败', { error: msg })
    return
  }

  if (remoteRefs.length === 0) {
    return
  }

  let maxAppliedUpdated = prefs.mediaRefLastPulledAt ?? remoteRefs[0]!.updatedAt
  let applied = 0

  for (const asset of remoteRefs) {
    if (asset.deletedAt) {
      const tombstoned = await memoryMediaRepository.applyRemoteMediaRefTombstone({
        ownerId: asset.ownerId,
        memoryItemId: asset.memoryItemId,
        sha256: asset.sha256,
        deletedAt: asset.deletedAt,
        updatedAt: asset.updatedAt
      })
      if (tombstoned) {
        applied += 1
        if (asset.updatedAt > maxAppliedUpdated) {
          maxAppliedUpdated = asset.updatedAt
        }
        if (asset.deletedAt > maxAppliedUpdated) {
          maxAppliedUpdated = asset.deletedAt
        }
      }
      continue
    }

    const refKey = await refKeyFromRemoteMediaAsset(asset)
    const sourceUrl = sourceUrlFromRemoteMediaAsset(asset)
    const ref = buildPendingRef(asset, refKey, sourceUrl)
    const uploadedAt = new Date().toISOString()
    const written = await memoryMediaRepository.upsertCloudPendingRefWithStub({
      ref,
      blobMeta: {
        id: `${asset.ownerId}\0${asset.sha256}`,
        ownerId: asset.ownerId,
        sha256: asset.sha256,
        mimeType: asset.mimeType,
        byteSize: asset.byteSize,
        width: asset.width,
        height: asset.height,
        originalByteSize: asset.originalByteSize,
        originalMimeType: asset.originalMimeType,
        encodedKind: asset.encodedKind as MemoryMediaEncodedKind,
        isAnimated: asset.isAnimated,
        hasAlpha: asset.hasAlpha,
        thumbByteSize: 0,
        thumbWidth: 0,
        thumbHeight: 0,
        thumbMimeType: null,
        createdAt: uploadedAt,
        lastAccessedAt: uploadedAt,
        cloudUploadedWebAt: uploadedAt,
        cloudUploadedOrigAt: null
      },
      memoryItemStoreName: MEMORY_ITEM_STORE
    })
    if (written === 'written') {
      applied += 1
      if (asset.updatedAt > maxAppliedUpdated) {
        maxAppliedUpdated = asset.updatedAt
      }
    } else if (written === 'skipped_lww') {
      if (asset.updatedAt > maxAppliedUpdated) {
        maxAppliedUpdated = asset.updatedAt
      }
    }
  }

  if (applied > 0 || remoteRefs.length > 0) {
    await patchSyncPrefs({
      mediaRefLastPulledAt: maxAppliedUpdated,
      mediaPullBackoff: undefined
    })
    recordExtensionMediaSyncProbe('pull_success', { applied })
    kickMediaDownloadQueue()
  }
}
