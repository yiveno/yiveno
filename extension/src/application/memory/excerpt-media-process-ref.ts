/**
 * 处理单条媒体 ref：安全抓取 → 编码 → 原子落库（复查未软删）→ 配额失败清 page preview 重试。
 */

import { MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import { buildMemoryMediaBlobId } from '@/infrastructure/indexeddb/memory-media-types'
import {
  MEMORY_MEDIA_RETRY_MAX_EXTRA,
  type MemoryMediaFailureCode,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { processFetchedImageBytes } from '@/infrastructure/media/image-encode-pipeline'
import { safeFetchImageBytes } from '@/infrastructure/media/safe-image-fetch'
import { logger } from '@/infrastructure/logging/logger'

const RETRYABLE = new Set<MemoryMediaFailureCode>(['network_retryable', 'auth_required'])

/**
 * 可重试失败的下次认领时刻。
 * `attemptCount` 为认领后已含本次的次数：1→5s、2→20s；超过 {@link MEMORY_MEDIA_RETRY_MAX_EXTRA} 则耗尽。
 * 队列 catch 路径复用，禁止另造无限 5s 循环。
 */
export function nextRetryIsoForExcerptMedia(attemptCount: number): string | null {
  if (attemptCount > MEMORY_MEDIA_RETRY_MAX_EXTRA) {
    return null
  }
  const delayMs = attemptCount <= 1 ? 5_000 : 20_000
  return new Date(Date.now() + delayMs).toISOString()
}

/** @deprecated 内部别名；新代码用 {@link nextRetryIsoForExcerptMedia} */
function nextRetryIso(attemptCount: number): string | null {
  return nextRetryIsoForExcerptMedia(attemptCount)
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error ? String((error as { name: unknown }).name) : ''
  const message = error instanceof Error ? error.message : String(error)
  return name === 'QuotaExceededError' || /quota/i.test(message) || /QuotaExceeded/i.test(message)
}

export type ProcessExcerptMediaRefResult =
  | { outcome: 'ready'; refId: string; sha256: string; firstFrameOnly: boolean }
  | { outcome: 'failed'; refId: string; failureCode: MemoryMediaFailureCode }
  | { outcome: 'blocked'; refId: string; failureCode: MemoryMediaFailureCode }
  | { outcome: 'discarded'; refId: string; reason: 'item_missing_or_deleted' }
  | { outcome: 'skipped'; refId: string; reason: string }

async function persistArtifact(
  ref: MemoryMediaRefRecord,
  artifact: Awaited<ReturnType<typeof processFetchedImageBytes>> & { ok: true }
): Promise<ProcessExcerptMediaRefResult> {
  const nowIso = new Date().toISOString()
  const blob = {
    id: buildMemoryMediaBlobId(ref.ownerId, artifact.artifact.sha256),
    ownerId: ref.ownerId,
    sha256: artifact.artifact.sha256,
    mimeType: artifact.artifact.mimeType,
    byteSize: artifact.artifact.bytes.byteLength,
    width: artifact.artifact.width,
    height: artifact.artifact.height,
    originalByteSize: artifact.artifact.originalByteSize,
    originalMimeType: artifact.artifact.originalMimeType,
    encodedKind: artifact.artifact.encodedKind,
    isAnimated: artifact.artifact.isAnimated,
    hasAlpha: artifact.artifact.hasAlpha,
    thumbByteSize: artifact.artifact.thumbBytes.byteLength,
    thumbWidth: artifact.artifact.thumbWidth,
    thumbHeight: artifact.artifact.thumbHeight,
    thumbMimeType: artifact.artifact.thumbMimeType,
    createdAt: nowIso,
    lastAccessedAt: nowIso,
    bytes: artifact.artifact.bytes,
    thumbBytes: artifact.artifact.thumbBytes
  }

  const readyRef: MemoryMediaRefRecord = {
    ...ref,
    status: 'ready',
    blobSha256: artifact.artifact.sha256,
    failureCode: null,
    firstFrameOnly: artifact.artifact.firstFrameOnly,
    nextRetryAt: null,
    updatedAt: nowIso
  }

  const tryPut = async () =>
    memoryMediaRepository.putBlobWithRefsIfItemAlive({
      blob,
      refs: [readyRef],
      memoryItemStoreName: MEMORY_ITEM_STORE
    })

  try {
    const result = await tryPut()
    if (!result.committed) {
      logger.info('Memory', '媒体落库丢弃：摘录已软删或缺失', { refId: ref.id })
      return { outcome: 'discarded', refId: ref.id, reason: 'item_missing_or_deleted' }
    }
    return {
      outcome: 'ready',
      refId: ref.id,
      sha256: artifact.artifact.sha256,
      firstFrameOnly: artifact.artifact.firstFrameOnly
    }
  } catch (error) {
    if (!isQuotaError(error)) {
      throw error
    }
    logger.warn('Memory', '媒体落库配额失败，清 page preview 后重试一次', {
      refId: ref.id,
      ownerId: ref.ownerId
    })
    try {
      await pagePreviewRepository.clearOwner(ref.ownerId)
    } catch (clearError) {
      logger.warn('Memory', '清 page preview 失败', {
        error: clearError instanceof Error ? clearError.message : String(clearError)
      })
    }
    try {
      const result = await tryPut()
      if (!result.committed) {
        return { outcome: 'discarded', refId: ref.id, reason: 'item_missing_or_deleted' }
      }
      return {
        outcome: 'ready',
        refId: ref.id,
        sha256: artifact.artifact.sha256,
        firstFrameOnly: artifact.artifact.firstFrameOnly
      }
    } catch (retryError) {
      if (isQuotaError(retryError)) {
        await memoryMediaRepository.markRefFailed({
          refId: ref.id,
          failureCode: 'quota_exceeded',
          nextRetryAt: null
        })
        return { outcome: 'failed', refId: ref.id, failureCode: 'quota_exceeded' }
      }
      throw retryError
    }
  }
}

function sourceUrlIsHttp(url: string): boolean {
  const parsed = URL.parse(url)
  return parsed?.protocol === 'http:'
}

/** 处理已 claim 为 fetching 的单条 ref。 */
export async function processExcerptMediaRef(
  ref: MemoryMediaRefRecord,
  options?: {
    fetchImpl?: typeof fetch
    /**
     * 用户点按手动保存 http 图时由队列传入。
     * 未显式允许时 http 仍拒（不自动抓存）。
     */
    allowHttp?: boolean
  }
): Promise<ProcessExcerptMediaRefResult> {
  if (ref.status !== 'fetching' && ref.status !== 'pending') {
    return { outcome: 'skipped', refId: ref.id, reason: `status_${ref.status}` }
  }

  const allowHttp = options?.allowHttp === true
  if (sourceUrlIsHttp(ref.sourceUrl) && !allowHttp) {
    return settleFailure(ref, 'http_not_auto_fetched')
  }

  const fetched = await safeFetchImageBytes(ref.sourceUrl, {
    ...optionalFetch(options?.fetchImpl),
    allowHttp
  })
  if (!fetched.ok) {
    return settleFailure(ref, fetched.failureCode)
  }

  const encoded = await processFetchedImageBytes(fetched.bytes)
  if (!encoded.ok) {
    // 类型/尺寸类 → blocked；编码过大 / 解码失败 → failed
    if (
      encoded.failureCode === 'unsupported_type' ||
      encoded.failureCode === 'dimension_exceeded' ||
      encoded.failureCode === 'private_host'
    ) {
      await memoryMediaRepository.markRefBlocked({
        refId: ref.id,
        failureCode: encoded.failureCode
      })
      return { outcome: 'blocked', refId: ref.id, failureCode: encoded.failureCode }
    }
    return settleFailure(ref, encoded.failureCode)
  }

  return persistArtifact(ref, encoded)
}

function optionalFetch(fetchImpl?: typeof fetch): { fetchImpl?: typeof fetch } {
  return fetchImpl ? { fetchImpl } : {}
}

async function settleFailure(
  ref: MemoryMediaRefRecord,
  failureCode: MemoryMediaFailureCode
): Promise<ProcessExcerptMediaRefResult> {
  if (
    failureCode === 'unsupported_type' ||
    failureCode === 'dimension_exceeded' ||
    failureCode === 'private_host' ||
    failureCode === 'unsupported_protocol' ||
    failureCode === 'http_not_auto_fetched' ||
    failureCode === 'size_exceeded' ||
    failureCode === 'redirect_limit' ||
    failureCode === 'gone'
  ) {
    // size_exceeded / gone / redirect：记 failed 但不自动重试（或 gone 永久）
    const permanent =
      failureCode === 'unsupported_type' ||
      failureCode === 'dimension_exceeded' ||
      failureCode === 'private_host' ||
      failureCode === 'unsupported_protocol' ||
      failureCode === 'http_not_auto_fetched' ||
      failureCode === 'size_exceeded' ||
      failureCode === 'redirect_limit' ||
      failureCode === 'gone'
    if (
      failureCode === 'private_host' ||
      failureCode === 'unsupported_protocol' ||
      failureCode === 'http_not_auto_fetched'
    ) {
      await memoryMediaRepository.markRefBlocked({ refId: ref.id, failureCode })
      return { outcome: 'blocked', refId: ref.id, failureCode }
    }
    if (permanent && !RETRYABLE.has(failureCode)) {
      await memoryMediaRepository.markRefFailed({
        refId: ref.id,
        failureCode,
        nextRetryAt: null
      })
      return { outcome: 'failed', refId: ref.id, failureCode }
    }
  }

  const retryAt = RETRYABLE.has(failureCode) ? nextRetryIso(ref.attemptCount) : null
  await memoryMediaRepository.markRefFailed({
    refId: ref.id,
    failureCode,
    nextRetryAt: retryAt
  })
  return { outcome: 'failed', refId: ref.id, failureCode }
}
