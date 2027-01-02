import type {
  ExportDetailExportMessage,
  ExportDetailExportSuccessResponse,
  MemoryErrorCode
} from '@/core/messaging/memory-messages'
import {
  base64ToUint8Array,
  copyTextToClipboard
} from '@/infrastructure/browser/clipboard-and-download'
import { exportDetailExport } from '@/infrastructure/messaging/background-client'
import { shortChecksumHex, utf8Bytes } from '@/core/memory/export-checksum'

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

export type DetailExportRequest = ExportDetailExportMessage['payload']

async function fetchDetailExport(request: DetailExportRequest): Promise<
  | {
      ok: true
      pack: ExportDetailExportSuccessResponse['pack']
      markdown: string
      clipboardMarkdown: string
      zipBase64?: string
      downloadFileName: string
      imageCount: number
      missingImageCount: number
      itemCount: number
    }
  | { ok: false; errorCode: MemoryErrorCode }
> {
  const response = await exportDetailExport(request)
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
    missingImageCount: response.missingImageCount,
    itemCount: response.pack.items.length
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
  /** 文件字节数（仪式标签） */
  byteLength: number
  /** 短校验（仪式标签） */
  checksumShort: string
  /** 日戳 ISO（仪式标签；取组包时刻） */
  exportedAt: string
}

export type PreparedDetailExport = DetailExportClientOk & {
  filename: string
  blob: Blob
}

/** 经 Background 构建文件 Blob，不触发浏览器下载（Vault 确认中间态）。 */
export async function prepareDetailExport(
  request: DetailExportRequest | string[],
  format: 'json' | 'markdown'
): Promise<PreparedDetailExport | { ok: false; errorCode: MemoryErrorCode }> {
  const payload: DetailExportRequest = Array.isArray(request) ? { ids: request } : request
  const fetched = await fetchDetailExport(payload)
  if (!fetched.ok) {
    return fetched
  }
  const exportedAt = new Date().toISOString()
  const itemCount = fetched.itemCount
  if (format === 'json') {
    const date = fetched.downloadFileName.replace(/\.(zip|md)$/i, '.json')
    const content = JSON.stringify(fetched.pack)
    const bytes = utf8Bytes(content)
    const filename = date.endsWith('.json') ? date : `yiveno-detail-export.json`
    return {
      ok: true,
      imageCount: fetched.imageCount,
      missingImageCount: fetched.missingImageCount,
      usedZip: false,
      itemCount,
      byteLength: bytes.byteLength,
      checksumShort: shortChecksumHex(bytes),
      exportedAt,
      filename,
      blob: new Blob([content], { type: 'application/json;charset=utf-8' })
    }
  }

  if (fetched.zipBase64) {
    const bytes = base64ToUint8Array(fetched.zipBase64)
    const filename = fetched.downloadFileName.endsWith('.zip')
      ? fetched.downloadFileName
      : fetched.downloadFileName.replace(/\.md$/i, '.zip')
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    return {
      ok: true,
      imageCount: fetched.imageCount,
      missingImageCount: fetched.missingImageCount,
      usedZip: true,
      itemCount,
      byteLength: bytes.byteLength,
      checksumShort: shortChecksumHex(bytes),
      exportedAt,
      filename,
      blob: new Blob([copy], { type: 'application/zip' })
    }
  }

  const bytes = utf8Bytes(fetched.markdown)
  const filename = fetched.downloadFileName.endsWith('.md')
    ? fetched.downloadFileName
    : fetched.downloadFileName.replace(/\.zip$/i, '.md')
  return {
    ok: true,
    imageCount: fetched.imageCount,
    missingImageCount: fetched.missingImageCount,
    usedZip: false,
    itemCount,
    byteLength: bytes.byteLength,
    checksumShort: shortChecksumHex(bytes),
    exportedAt,
    filename,
    blob: new Blob([fetched.markdown], { type: 'text/markdown;charset=utf-8' })
  }
}

/** 经 Background 构建并写入剪贴板（含图时用明示文案，不假装完整）。 */
export async function copyDetailExportToClipboard(
  request: DetailExportRequest | string[],
  format: 'json' | 'markdown'
): Promise<DetailExportClientOk | { ok: false; errorCode: MemoryErrorCode }> {
  const payload: DetailExportRequest = Array.isArray(request) ? { ids: request } : request
  const fetched = await fetchDetailExport(payload)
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
    itemCount: fetched.itemCount,
    byteLength: 0,
    checksumShort: '',
    exportedAt: new Date().toISOString()
  }
}
