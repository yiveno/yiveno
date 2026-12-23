/**
 * 本机 ready 媒体装入 ZIP（Detail Export / 退出保全共用）。
 * 禁止第二套媒体遍历；调用方用 failOnReadyBlobMiss 区分软缺与硬失败。
 */

import { buildZipStore, type ZipStoreEntry } from '@/core/common/zip-store'
import {
  buildDetailExportAssetFileName,
  mediaUrlMatchKey,
  type DetailExportLocalImageAsset
} from '@/core/recall/detail-export-media'
import { isCloudMediaPullRefStatus } from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { logger } from '@/infrastructure/logging/logger'

export type ReadyMediaAssetLoad = {
  assetsByItemId: Map<string, Map<string, DetailExportLocalImageAsset>>
  zipFiles: ZipStoreEntry[]
  /** 成功写入 zip 的图数（去重按 sha） */
  imageCount: number
  /** ready 但读失败 / 字节不符 / 未就绪引用的次数 */
  missingImageCount: number
  /** 未就绪或缺失的引用（manifest 用） */
  missingRefs: Array<{
    ownerId: string
    memoryItemId: string
    refId: string
    reason: 'not_ready' | 'blob_missing' | 'byte_mismatch' | 'read_failed'
  }>
}

export class ReadyMediaBlobReadError extends Error {
  readonly errorCode = 'READY_MEDIA_BLOB_READ_FAILED' as const

  constructor(message: string) {
    super(message)
    this.name = 'ReadyMediaBlobReadError'
  }
}

/**
 * 为所选条目加载 ready 本机图写入 zip 条目。
 * @param failOnReadyBlobMiss true：已 ready 的 blob 读失败则整单抛错（退出保全）
 */
export async function loadReadyMediaAssetsForZip(
  items: { id: string; type: string; ownerId: string }[],
  options: { failOnReadyBlobMiss?: boolean } = {}
): Promise<ReadyMediaAssetLoad> {
  const failHard = options.failOnReadyBlobMiss === true
  const assetsByItemId = new Map<string, Map<string, DetailExportLocalImageAsset>>()
  const zipFiles: ZipStoreEntry[] = []
  const usedPaths = new Set<string>()
  const missingRefs: ReadyMediaAssetLoad['missingRefs'] = []
  let imageCount = 0
  let missingImageCount = 0

  for (const item of items) {
    if (item.type !== 'text_excerpt') {
      continue
    }
    const refs = await memoryMediaRepository.listRefsByItem(item.ownerId, item.id)
    const perItem = new Map<string, DetailExportLocalImageAsset>()

    for (const ref of refs) {
      if (isCloudMediaPullRefStatus(ref.status)) {
        missingRefs.push({
          ownerId: item.ownerId,
          memoryItemId: item.id,
          refId: ref.id,
          reason: 'not_ready'
        })
        continue
      }
      if (ref.status !== 'ready' || !ref.blobSha256) {
        // 未就绪：记入 manifest；不计 detail-export 的 missingImageCount（与旧口径一致）
        missingRefs.push({
          ownerId: item.ownerId,
          memoryItemId: item.id,
          refId: ref.id,
          reason: 'not_ready'
        })
        continue
      }
      // Detail Export：无 match key 则跳过（旧口径）。
      // 保全 failHard：仍装入 zip；sourceKey 只影响 assetsByItemId 映射。
      const sourceKey = mediaUrlMatchKey(ref.sourceUrl)
      if (!sourceKey && !failHard) {
        continue
      }

      try {
        const blob = await memoryMediaRepository.getBlob(item.ownerId, ref.blobSha256)
        if (blob?.bytesLocalPending) {
          missingRefs.push({
            ownerId: item.ownerId,
            memoryItemId: item.id,
            refId: ref.id,
            reason: 'not_ready'
          })
          continue
        }
        if (!blob) {
          logger.warn('DetailExport', '导出读图：ready ref 缺 blob', {
            itemId: item.id,
            refId: ref.id,
            sha256: ref.blobSha256
          })
          if (failHard) {
            throw new ReadyMediaBlobReadError(
              `ready blob missing: owner=${item.ownerId} sha=${ref.blobSha256}`
            )
          }
          missingImageCount += 1
          missingRefs.push({
            ownerId: item.ownerId,
            memoryItemId: item.id,
            refId: ref.id,
            reason: 'blob_missing'
          })
          continue
        }
        const bytes = new Uint8Array(blob.bytes)
        if (bytes.byteLength !== blob.byteSize) {
          logger.warn('DetailExport', '导出读图：字节与元数据不符', {
            itemId: item.id,
            refId: ref.id,
            expected: blob.byteSize,
            actual: bytes.byteLength
          })
          if (failHard) {
            throw new ReadyMediaBlobReadError(
              `ready blob byte mismatch: owner=${item.ownerId} sha=${ref.blobSha256}`
            )
          }
          missingImageCount += 1
          missingRefs.push({
            ownerId: item.ownerId,
            memoryItemId: item.id,
            refId: ref.id,
            reason: 'byte_mismatch'
          })
          continue
        }

        const fileName = buildDetailExportAssetFileName(blob.sha256, blob.mimeType)
        const relativePath = `assets/${fileName}`
        if (!usedPaths.has(relativePath)) {
          usedPaths.add(relativePath)
          zipFiles.push({ path: relativePath, bytes })
          imageCount += 1
        }
        if (sourceKey) {
          perItem.set(sourceKey, { sourceUrlKey: sourceKey, relativePath })
        }
      } catch (error) {
        if (error instanceof ReadyMediaBlobReadError) {
          throw error
        }
        logger.warn('DetailExport', '导出读图失败', {
          itemId: item.id,
          refId: ref.id,
          error: error instanceof Error ? error.message : String(error)
        })
        if (failHard) {
          throw new ReadyMediaBlobReadError(error instanceof Error ? error.message : String(error))
        }
        missingImageCount += 1
        missingRefs.push({
          ownerId: item.ownerId,
          memoryItemId: item.id,
          refId: ref.id,
          reason: 'read_failed'
        })
      }
    }

    if (perItem.size > 0) {
      assetsByItemId.set(item.id, perItem)
    }
  }

  return { assetsByItemId, zipFiles, imageCount, missingImageCount, missingRefs }
}

/** 将 zip 条目列表打成 store 模式 ZIP（至少含一份非空条目）。 */
export function buildExportZip(entries: readonly ZipStoreEntry[]): Uint8Array {
  return buildZipStore(entries)
}
