/**
 * 详情读图：按 owner + memoryItemId 读 refs / blob，ready 时本机生成 ObjectURL。
 * 禁止经 runtime message 传 base64；调用方卸载时必须 revokeAll。
 */

import { normalizeMarkdownImageUrl } from '@/core/excerpt-format/extract-markdown-images'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import type {
  MemoryMediaFailureCode,
  MemoryMediaRefStatus
} from '@/infrastructure/indexeddb/memory-media-types'
import { logger } from '@/infrastructure/logging/logger'

export type { MemoryMediaFailureCode, MemoryMediaRefStatus }

/** 详情单张媒体展示态（无 ArrayBuffer / 无 base64）。 */
export type ExcerptMediaDisplayEntry = {
  refId: string
  refKey: string
  sourceUrl: string
  status: MemoryMediaRefStatus
  failureCode: MemoryMediaFailureCode | null
  firstFrameOnly: boolean
  /** ready 且读到 blob 时有值 */
  width: number | null
  height: number | null
  /** ready 本机副本 ObjectURL；非 ready 为 null */
  objectUrl: string | null
}

export type ExcerptMediaDisplaySnapshot = {
  entries: readonly ExcerptMediaDisplayEntry[]
  /** 释放本快照内全部 ObjectURL（可重复调用，幂等） */
  revokeAll: () => void
}

const TERMINAL_STATUSES: ReadonlySet<MemoryMediaRefStatus> = new Set([
  'ready',
  'failed',
  'blocked_unsafe',
  'cloud_failed'
])

/** 是否仍有未终态 ref（用于轮询门控）。 */
export function excerptMediaSnapshotNeedsPoll(
  entries: readonly ExcerptMediaDisplayEntry[]
): boolean {
  return entries.some(e => !TERMINAL_STATUSES.has(e.status))
}

/** 规范化后匹配 imageHref → display entry。 */
export function findExcerptMediaDisplayEntry(
  entries: readonly ExcerptMediaDisplayEntry[],
  imageHref: string | null | undefined
): ExcerptMediaDisplayEntry | null {
  if (!imageHref) {
    return null
  }
  const trimmed = imageHref.trim()
  if (!trimmed) {
    return null
  }
  const normalized = normalizeMarkdownImageUrl(trimmed) || trimmed
  for (const entry of entries) {
    if (entry.sourceUrl === trimmed || entry.sourceUrl === normalized) {
      return entry
    }
    const entryNorm = normalizeMarkdownImageUrl(entry.sourceUrl) || entry.sourceUrl
    if (entryNorm === normalized || entryNorm === trimmed) {
      return entry
    }
  }
  return null
}

/**
 * 读取条目全部媒体 refs；ready 时读 blob 字节并生成 ObjectURL。
 * 大图不经 message；只在调用方（详情页）进程内读 IDB。
 */
export async function loadExcerptMediaDisplaySnapshot(
  ownerId: string,
  memoryItemId: string
): Promise<ExcerptMediaDisplaySnapshot> {
  const started = Date.now()
  const refs = await memoryMediaRepository.listRefsByItem(ownerId, memoryItemId)
  const objectUrls: string[] = []
  const entries: ExcerptMediaDisplayEntry[] = []

  for (const ref of refs) {
    let objectUrl: string | null = null
    let width: number | null = null
    let height: number | null = null
    /** ready 且 blob 行不存在 → 死态（非 bytesLocalPending 在途） */
    let readyBlobMissing = false

    if (ref.blobSha256) {
      try {
        const blob = await memoryMediaRepository.getBlob(ownerId, ref.blobSha256)
        if (blob) {
          width = blob.width
          height = blob.height
          if (ref.status === 'ready' && !blob.bytesLocalPending) {
            const file = new Blob([blob.bytes], {
              type: blob.mimeType || 'application/octet-stream'
            })
            objectUrl = URL.createObjectURL(file)
            objectUrls.push(objectUrl)
          } else if (ref.status === 'ready' && blob.bytesLocalPending) {
            logger.warn('Memory', '详情读图：ready ref 字节仍待拉', {
              refId: ref.id,
              sha256: ref.blobSha256
            })
          }
        } else if (ref.status === 'ready') {
          readyBlobMissing = true
          logger.warn('Memory', '详情读图：ready ref 缺 blob', {
            refId: ref.id,
            sha256: ref.blobSha256
          })
        }
      } catch (error) {
        logger.warn('Memory', '详情读图：读 blob 失败', {
          refId: ref.id,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }

    entries.push({
      refId: ref.id,
      refKey: ref.refKey,
      sourceUrl: ref.sourceUrl,
      status: readyBlobMissing ? 'failed' : ref.status,
      failureCode: readyBlobMissing ? 'decode_failed' : ref.failureCode,
      firstFrameOnly: ref.firstFrameOnly,
      width,
      height,
      objectUrl
    })
  }

  let revoked = false
  const revokeAll = (): void => {
    if (revoked) {
      return
    }
    revoked = true
    for (const url of objectUrls) {
      try {
        URL.revokeObjectURL(url)
      } catch {
        // ignore
      }
    }
    objectUrls.length = 0
  }

  logger.info('Memory', '详情读图快照', {
    ownerId,
    memoryItemId,
    refCount: entries.length,
    readyWithUrl: entries.filter(e => e.objectUrl).length,
    elapsedMs: Date.now() - started
  })

  return { entries, revokeAll }
}
