/**
 * Detail export：按 id 加载 MemoryItem 并构建 JSON + Markdown（含本机图时 zip）。
 */

import { isCodedError } from '@/core/common/coded-error'
import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import { buildZipStore } from '@/core/common/zip-store'
import { loadReadyMediaAssetsForZip } from '@/application/capture/export-ready-media-assets'
import { memoryItemService } from '@/application/memory/memory-item-service'
import {
  buildDetailExport,
  renderDetailExportMarkdown,
  validateDetailExportSelectionCount,
  type DetailExport,
  type DetailExportItem
} from '@/core/recall/detail-export'
import {
  buildDetailExportDownloadFileName,
  rewriteDetailExportImages,
  sanitizeDetailExportSelectedText
} from '@/core/recall/detail-export-media'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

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

/** 不依赖 Uint8Array.toBase64（CI vitest/Node 可能无该 API）。 */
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

/** 为所选摘录加载 ready 本机图；失败单图缺失不整单失败（复用共用遍历）。 */
async function loadReadyAssetsForExport(items: { id: string; type: string; ownerId: string }[]) {
  return loadReadyMediaAssetsForZip(items, { failOnReadyBlobMiss: false })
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
    // 与面单同一本地日历日函数（禁 toISOString UTC 日戳）
    const dateIsoDay = formatLocalCalendarDay(new Date())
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
