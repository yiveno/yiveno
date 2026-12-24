/**
 * 云端媒体字节下拉（G）：presign GET → R2 → sha256/byteSize 复验 → 落盘 + 缩略图。
 */

import { sha256HexOfBytes } from '@/core/excerpt-format/sha256-hex'
import { hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { presignMediaGet } from '@/infrastructure/messaging/media-sync-api-client'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import type { MemoryMediaRefRecord } from '@/infrastructure/indexeddb/memory-media-types'
import { MEMORY_MEDIA_RETRY_MAX_EXTRA } from '@/infrastructure/indexeddb/memory-media-types'
import { regenerateThumbFromEncodedBytes } from '@/infrastructure/media/image-encode-pipeline'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { recordExtensionMediaSyncProbe } from '@/infrastructure/sync/media-sync-probe'
import { logger } from '@/infrastructure/logging/logger'

let pullQuotaFused = false

/** 测试：重置下拉配额熔断。 */
export function resetMediaPullQuotaFusedForTests(): void {
  pullQuotaFused = false
}

export function isMediaPullQuotaFused(): boolean {
  return pullQuotaFused
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error ? String((error as { name: unknown }).name) : ''
  const message = error instanceof Error ? error.message : String(error)
  return name === 'QuotaExceededError' || /quota/i.test(message) || /QuotaExceeded/i.test(message)
}

/** 可重试退避：首败立刻可认领；其后 5s / 20s；超限 exhausted。 */
function nextCloudRetry(attemptCount: number): { nextRetryAt: string | null; exhausted: boolean } {
  const extra = Math.max(0, attemptCount - 1)
  if (extra > MEMORY_MEDIA_RETRY_MAX_EXTRA) {
    return { nextRetryAt: null, exhausted: true }
  }
  if (extra === 0) {
    return { nextRetryAt: null, exhausted: false }
  }
  const delayMs = extra === 1 ? 5_000 : 20_000
  return { nextRetryAt: new Date(Date.now() + delayMs).toISOString(), exhausted: false }
}

async function requireToken(): Promise<string | null> {
  const device = await getDeviceSession()
  return device?.deviceToken ?? null
}

/** 门禁未开：放回 cloud_pending，避免卡死在 cloud_fetching。 */
async function softGateRetry(refId: string): Promise<'retry'> {
  await memoryMediaRepository.releaseCloudFetchingToPending(refId)
  return 'retry'
}

/** 拉取并落库单条 cloud_fetching ref。 */
export async function downloadCloudMediaRef(
  ref: MemoryMediaRefRecord
): Promise<'ok' | 'retry' | 'dead'> {
  if (!ref.blobSha256) {
    await memoryMediaRepository.markCloudRefFailed({
      refId: ref.id,
      failureCode: 'decode_failed',
      nextRetryAt: null,
      requeue: false
    })
    return 'dead'
  }
  const prefs = await getSyncPrefs()
  if (!prefs.enabled) {
    return softGateRetry(ref.id)
  }
  if (!hasAckedImageSyncPrivacy(await getPrivacyPrefs())) {
    return softGateRetry(ref.id)
  }
  if (!(await isProActiveFromSnapshot())) {
    return softGateRetry(ref.id)
  }
  if (pullQuotaFused) {
    return softGateRetry(ref.id)
  }

  const token = await requireToken()
  if (!token) {
    return softGateRetry(ref.id)
  }

  const stub = await memoryMediaRepository.getBlob(ref.ownerId, ref.blobSha256)
  if (!stub) {
    await memoryMediaRepository.markCloudRefFailed({
      refId: ref.id,
      failureCode: 'decode_failed',
      nextRetryAt: null,
      requeue: false
    })
    return 'dead'
  }
  const expectedSha = ref.blobSha256
  const expectedSize = stub.byteSize

  try {
    const signed = await presignMediaGet(token, { sha256: expectedSha, variant: 'web' })
    const response = await fetch(signed.url, { method: 'GET' })
    if (!response.ok) {
      throw new Error(`r2_get_failed_${response.status}`)
    }
    const bytes = await response.arrayBuffer()
    const actualSha = await sha256HexOfBytes(bytes)
    if (actualSha !== expectedSha || bytes.byteLength !== expectedSize) {
      recordExtensionMediaSyncProbe('download_verify_failed')
      await memoryMediaRepository.markCloudRefFailed({
        refId: ref.id,
        failureCode: 'decode_failed',
        nextRetryAt: null,
        requeue: false
      })
      return 'dead'
    }

    const thumb = await regenerateThumbFromEncodedBytes(bytes)
    const nowIso = new Date().toISOString()
    const blob = {
      ...stub,
      bytes,
      bytesLocalPending: undefined,
      thumbBytes: thumb.buffer,
      thumbByteSize: thumb.buffer.byteLength,
      thumbWidth: thumb.width,
      thumbHeight: thumb.height,
      thumbMimeType: thumb.mimeType,
      lastAccessedAt: nowIso
    }
    try {
      await memoryMediaRepository.commitCloudDownloadedBlob({ ref, blob })
    } catch (error) {
      if (isQuotaError(error)) {
        await pagePreviewRepository.clearOwner(ref.ownerId)
        try {
          await memoryMediaRepository.commitCloudDownloadedBlob({ ref, blob })
        } catch (retryError) {
          if (isQuotaError(retryError)) {
            pullQuotaFused = true
            recordExtensionMediaSyncProbe('download_quota_fused')
            await memoryMediaRepository.markCloudRefFailed({
              refId: ref.id,
              failureCode: 'quota_exceeded',
              nextRetryAt: null,
              requeue: false
            })
            return 'dead'
          }
          throw retryError
        }
      } else {
        throw error
      }
    }
    recordExtensionMediaSyncProbe('download_success')
    return 'ok'
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    logger.warn('MemorySync', '云媒体字节下拉失败', {
      refId: ref.id,
      reasonCode: msg.startsWith('r2_get_failed_') ? msg : 'media_download_failed',
      error: msg
    })
    recordExtensionMediaSyncProbe('download_failed')
    const retry = nextCloudRetry(ref.attemptCount)
    await memoryMediaRepository.markCloudRefFailed({
      refId: ref.id,
      failureCode: 'network_retryable',
      nextRetryAt: retry.nextRetryAt,
      requeue: !retry.exhausted
    })
    return retry.exhausted ? 'dead' : 'retry'
  }
}
