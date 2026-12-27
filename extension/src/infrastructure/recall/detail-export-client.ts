import type {
  ExportDetailExportSuccessResponse,
  MemoryErrorCode
} from '@/core/messaging/memory-messages'
import {
  base64ToUint8Array,
  copyTextToClipboard,
  downloadBinaryFile,
  downloadTextFile
} from '@/infrastructure/browser/clipboard-and-download'
import { exportDetailExport } from '@/infrastructure/messaging/background-client'
import { shortChecksumHex, utf8Bytes } from '@/ui/export-package-ritual-meta'

function isExportDetailExportSuccess(
  response: Awaited<ReturnType<typeof exportDetailExport>>
): response is ExportDetailExportSuccessResponse {
  return (
    response.ok &&
    'pack' in response &&
    'markdown' in response &&
    'clipboardMarkdown' in response &&
    'downloadFileName' in response
  )
}

async function fetchDetailExport(ids: string[]): Promise<
  | {
      ok: true
      pack: ExportDetailExportSuccessResponse['pack']
      markdown: string
      clipboardMarkdown: string
      zipBase64?: string
      downloadFileName: string
      imageCount: number
      missingImageCount: number
    }
  | { ok: false; errorCode: MemoryErrorCode }
> {
  const response = await exportDetailExport({ ids })
  if (!isExportDetailExportSuccess(response)) {
    return {
      ok: false,
      errorCode: response.ok ? 'DETAIL_EXPORT_OPERATION_FAILED' : response.errorCode
    }
  }
  return {
    ok: true,
    pack: response.pack,
    markdown: response.markdown,
    clipboardMarkdown: response.clipboardMarkdown,
    ...(response.zipBase64 ? { zipBase64: response.zipBase64 } : {}),
    downloadFileName: response.downloadFileName,
    imageCount: response.imageCount,
    missingImageCount: response.missingImageCount
  }
}

export type DetailExportClientOk = {
  ok: true
  imageCount: number
  missingImageCount: number
  /** markdown 下载是否走了 zip */
  usedZip: boolean
  /** 导出条目数（所选 ids） */
  itemCount: number
  /** 已下载文件字节数（仪式标签） */
  byteLength: number
  /** 短校验（仪式标签） */
  checksumShort: string
  /** 日戳 ISO（仪式标签；取下载触发时刻） */
  exportedAt: string
}

/** 经 Background 构建并触发浏览器下载。 */
export async function downloadDetailExport(
  ids: string[],
  format: 'json' | 'markdown'
): Promise<DetailExportClientOk | { ok: false; errorCode: MemoryErrorCode }> {
  const fetched = await fetchDetailExport(ids)
  if (!fetched.ok) {
    return fetched
  }
  const exportedAt = new Date().toISOString()
  const itemCount = ids.length
  if (format === 'json') {
    const date = fetched.downloadFileName.replace(/\.(zip|md)$/i, '.json')
    const content = JSON.stringify(fetched.pack)
    const bytes = utf8Bytes(content)
    downloadTextFile({
      filename: date.endsWith('.json') ? date : `yiveno-detail-export.json`,
      content,
      mimeType: 'application/json;charset=utf-8'
    })
    return {
      ok: true,
      imageCount: fetched.imageCount,
      missingImageCount: fetched.missingImageCount,
      usedZip: false,
      itemCount,
      byteLength: bytes.byteLength,
      checksumShort: shortChecksumHex(bytes),
      exportedAt
    }
  }

  if (fetched.zipBase64) {
    const bytes = base64ToUint8Array(fetched.zipBase64)
    downloadBinaryFile({
      filename: fetched.downloadFileName.endsWith('.zip')
        ? fetched.downloadFileName
        : fetched.downloadFileName.replace(/\.md$/i, '.zip'),
      bytes,
      mimeType: 'application/zip'
    })
    return {
      ok: true,
      imageCount: fetched.imageCount,
      missingImageCount: fetched.missingImageCount,
      usedZip: true,
      itemCount,
      byteLength: bytes.byteLength,
      checksumShort: shortChecksumHex(bytes),
      exportedAt
    }
  }

  const bytes = utf8Bytes(fetched.markdown)
  downloadTextFile({
    filename: fetched.downloadFileName.endsWith('.md')
      ? fetched.downloadFileName
      : fetched.downloadFileName.replace(/\.zip$/i, '.md'),
    content: fetched.markdown,
    mimeType: 'text/markdown;charset=utf-8'
  })
  return {
    ok: true,
    imageCount: fetched.imageCount,
    missingImageCount: fetched.missingImageCount,
    usedZip: false,
    itemCount,
    byteLength: bytes.byteLength,
    checksumShort: shortChecksumHex(bytes),
    exportedAt
  }
}

/** 经 Background 构建并写入剪贴板（含图时用明示文案，不假装完整）。 */
export async function copyDetailExportToClipboard(
  ids: string[],
  format: 'json' | 'markdown'
): Promise<DetailExportClientOk | { ok: false; errorCode: MemoryErrorCode }> {
  const fetched = await fetchDetailExport(ids)
  if (!fetched.ok) {
    return fetched
  }
  const content = format === 'json' ? JSON.stringify(fetched.pack) : fetched.clipboardMarkdown
  const copied = await copyTextToClipboard(content)
  if (!copied) {
    return { ok: false, errorCode: 'DETAIL_EXPORT_OPERATION_FAILED' }
  }
  return {
    ok: true,
    imageCount: fetched.imageCount,
    missingImageCount: fetched.missingImageCount,
    usedZip: false,
    itemCount: ids.length,
    byteLength: 0,
    checksumShort: '',
    exportedAt: new Date().toISOString()
  }
}
