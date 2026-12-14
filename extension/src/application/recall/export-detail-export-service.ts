/**
 * Detail export：按 id 加载 MemoryItem 并构建 JSON + Markdown（含本机图时 zip）。
 */

import { isCodedError } from '@/core/common/coded-error'
import { buildZipStore, type ZipStoreEntry } from '@/core/common/zip-store'
import { memoryItemService } from '@/application/memory/memory-item-service'
import {
  buildDetailExport,
  renderDetailExportMarkdown,
  validateDetailExportSelectionCount,
  type DetailExport,
  type DetailExportItem
} from '@/core/recall/detail-export'
import {
  buildDetailExportAssetFileName,
  buildDetailExportDownloadFileName,
  mediaUrlMatchKey,
  rewriteDetailExportImages,
  sanitizeDetailExportSelectedText,
  type DetailExportLocalImageAsset
} from '@/core/recall/detail-export-media'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export class DetailExportError extends Error {
  readonly errorCode:
    | 'DETAIL_EXPORT_INVALID_COUNT'
    | 'DETAIL_EXPORT_ITEM_NOT_FOUND'
    | 'DETAIL_EXPORT_OPERATION_FAILED'

  constructor(
    errorCode:
      | 'DETAIL_EXPORT_INVALID_COUNT'
      | 'DETAIL_EXPORT_ITEM_NOT_FOUND'
      | 'DETAIL_EXPORT_OPERATION_FAILED',
    message?: string
  ) {
    super(message ?? errorCode)
    this.name = 'DetailExportError'
    this.errorCode = errorCode
  }
}

function assertExportErrorCode(error: unknown): DetailExportError['errorCode'] {
  if (error instanceof DetailExportError) {
    return error.errorCode
  }
  if (isCodedError(error) && error.errorCode === 'MEMORY_NOT_FOUND') {
    return 'DETAIL_EXPORT_ITEM_NOT_FOUND'
  }
  return 'DETAIL_EXPORT_OPERATION_FAILED'
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

function clonePackWithExcerptText(
  pack: DetailExport,
  rewrite: (item: DetailExportItem & { type: 'text_excerpt' }) => string
): DetailExport {
  return {
    ...pack,
    items: pack.items.map(item => {
      if (item.type !== 'text_excerpt') {
        return item
      }
      return { ...item, selectedText: rewrite(item) }
    })
  }
}

type ReadyAssetLoad = {
  assetsByItemId: Map<string, Map<string, DetailExportLocalImageAsset>>
  zipFiles: ZipStoreEntry[]
  /** 成功写入 zip 的图数（去重按 sha） */
  imageCount: number
  /** ready 但读失败 / 字节不符的次数 */
  missingImageCount: number
}

/** 为所选摘录加载 ready 本机图；失败单图缺失不整单失败。 */
async function loadReadyAssetsForExport(
  items: { id: string; type: string; ownerId: string }[]
): Promise<ReadyAssetLoad> {
  const assetsByItemId = new Map<string, Map<string, DetailExportLocalImageAsset>>()
  const zipFiles: ZipStoreEntry[] = []
  const usedPaths = new Set<string>()
  let imageCount = 0
  let missingImageCount = 0

  for (const item of items) {
    if (item.type !== 'text_excerpt') {
      continue
    }
    const refs = await memoryMediaRepository.listRefsByItem(item.ownerId, item.id)
    const perItem = new Map<string, DetailExportLocalImageAsset>()

    for (const ref of refs) {
      if (ref.status !== 'ready' || !ref.blobSha256) {
        continue
      }
      const sourceKey = mediaUrlMatchKey(ref.sourceUrl)
      if (!sourceKey) {
        continue
      }

      try {
        const blob = await memoryMediaRepository.getBlob(item.ownerId, ref.blobSha256)
        if (!blob) {
          logger.warn('DetailExport', '导出读图：ready ref 缺 blob', {
            itemId: item.id,
            refId: ref.id,
            sha256: ref.blobSha256
          })
          missingImageCount += 1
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
          missingImageCount += 1
          continue
        }

        const fileName = buildDetailExportAssetFileName(blob.sha256, blob.mimeType)
        const relativePath = `assets/${fileName}`
        if (!usedPaths.has(relativePath)) {
          usedPaths.add(relativePath)
          zipFiles.push({ path: relativePath, bytes })
          imageCount += 1
        }
        perItem.set(sourceKey, { sourceUrlKey: sourceKey, relativePath })
      } catch (error) {
        logger.warn('DetailExport', '导出读图失败（单图缺失）', {
          itemId: item.id,
          refId: ref.id,
          error: error instanceof Error ? error.message : String(error)
        })
        missingImageCount += 1
      }
    }

    if (perItem.size > 0) {
      assetsByItemId.set(item.id, perItem)
    }
  }

  return { assetsByItemId, zipFiles, imageCount, missingImageCount }
}

export type DetailExportResult = {
  pack: DetailExport
  /** 下载用 Markdown（相对路径或去签外部地址 + 明示） */
  markdown: string
  /** 剪贴板用 Markdown（图片位不含外部地址） */
  clipboardMarkdown: string
  /** 有 ready 本机图时的 zip base64；否则省略 */
  zipBase64?: string
  /** 建议下载文件名（含扩展名） */
  downloadFileName: string
  /** zip 内成功写入的图片数 */
  imageCount: number
  /** ready 但缺失/损坏未写入的次数 */
  missingImageCount: number
}

/** 按 id 列表构建 Detail export（≥1 条；不含软删）。 */
export async function exportDetailExport(ids: string[]): Promise<DetailExportResult> {
  const startedAt = flowStart('DetailExport', '导出', { count: ids.length })
  const uniqueIds = [...new Set(ids.map(id => id.trim()).filter(Boolean))]
  if (!validateDetailExportSelectionCount(uniqueIds.length)) {
    flowFail('DetailExport', '导出', startedAt, new Error('invalid_count'))
    throw new DetailExportError('DETAIL_EXPORT_INVALID_COUNT')
  }

  try {
    const loaded = await Promise.all(uniqueIds.map(id => memoryItemService.getById(id)))
    for (const item of loaded) {
      if (!item || item.deletedAt) {
        throw new DetailExportError('DETAIL_EXPORT_ITEM_NOT_FOUND')
      }
    }
    const items = loaded.filter((item): item is NonNullable<typeof item> => item !== null)
    const pack = buildDetailExport(items)
    const assetLoad = await loadReadyAssetsForExport(
      items.map(item => ({ id: item.id, type: item.type, ownerId: item.ownerId }))
    )

    let missingImageCount = 0
    const downloadPack = clonePackWithExcerptText(pack, item => {
      const assets = assetLoad.assetsByItemId.get(item.id) ?? new Map()
      const rewritten = rewriteDetailExportImages(item.selectedText, {
        mode: 'download',
        assetsBySourceUrl: assets
      })
      missingImageCount += rewritten.missingLocalCount
      return rewritten.text
    })
    const clipboardPack = clonePackWithExcerptText(pack, item => {
      const assets = assetLoad.assetsByItemId.get(item.id) ?? new Map()
      return rewriteDetailExportImages(item.selectedText, {
        mode: 'clipboard',
        assetsBySourceUrl: assets
      }).text
    })
    // JSON 包正文零签名参数（不改库内 selectedText）
    const sanitizedPack = clonePackWithExcerptText(pack, item =>
      sanitizeDetailExportSelectedText(item.selectedText)
    )

    const markdown = renderDetailExportMarkdown(downloadPack)
    const clipboardMarkdown = renderDetailExportMarkdown(clipboardPack)
    const dateIsoDay = new Date().toISOString().slice(0, 10)
    const singleExcerpt = pack.items.length === 1 ? pack.items[0] : null
    const titlePart =
      singleExcerpt?.type === 'text_excerpt'
        ? singleExcerpt.pageTitle.trim() ||
          singleExcerpt.sourceLabel?.trim() ||
          singleExcerpt.selectedText
            .split('\n')
            .find(l => l.trim())
            ?.trim() ||
          ''
        : singleExcerpt?.type === 'bookmark'
          ? singleExcerpt.title
          : ''

    const hasZip = assetLoad.zipFiles.length > 0
    let zipBase64: string | undefined
    let downloadFileName: string
    if (hasZip) {
      const exportMdBytes = new TextEncoder().encode(markdown)
      const zipBytes = buildZipStore([
        { path: 'export.md', bytes: exportMdBytes },
        ...assetLoad.zipFiles
      ])
      zipBase64 = bytesToBase64(zipBytes)
      downloadFileName = buildDetailExportDownloadFileName({
        format: 'zip',
        dateIsoDay,
        titlePart
      })
    } else {
      downloadFileName = buildDetailExportDownloadFileName({
        format: 'md',
        dateIsoDay,
        titlePart
      })
    }

    flowOk('DetailExport', '导出', startedAt, {
      itemCount: pack.items.length,
      types: pack.items.map(item => item.type),
      imageCount: assetLoad.imageCount,
      missingImageCount,
      blobReadMisses: assetLoad.missingImageCount,
      zip: hasZip
    })
    return {
      pack: sanitizedPack,
      markdown,
      clipboardMarkdown,
      ...(zipBase64 ? { zipBase64 } : {}),
      downloadFileName,
      imageCount: assetLoad.imageCount,
      missingImageCount
    }
  } catch (error) {
    if (error instanceof DetailExportError) {
      flowFail('DetailExport', '导出', startedAt, error)
      throw error
    }
    const code = assertExportErrorCode(error)
    flowFail('DetailExport', '导出', startedAt, error)
    throw new DetailExportError(code, error instanceof Error ? error.message : String(error))
  }
}
