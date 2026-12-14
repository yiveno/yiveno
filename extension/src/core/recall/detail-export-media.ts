/**
 * Detail export 媒体改写：签名脱敏、相对路径、剪贴板明示、文件名安全化。
 * 纯函数；不改 selectedText 存储。
 */

import {
  findMarkdownImagesAll,
  normalizeMarkdownImageUrl
} from '@/core/excerpt-format/extract-markdown-images'
import { stripSignedUrlQueryParams, urlLooksSigned } from '@/core/excerpt-format/excerpt-media-url'

/** 导出 Markdown 固定英文化（人读；与 detail-export 其它标题同口径）。 */
export const DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE = '*(Image not saved on this device.)*' as const

export const DETAIL_EXPORT_IMAGE_URL_MAY_EXPIRED_NOTE =
  '*(Original URL may have expired.)*' as const

/** 剪贴板：图片位替换后缀（引导用导出；不含外部地址）。 */
export const DETAIL_EXPORT_CLIPBOARD_IMAGE_OMITTED_SUFFIX =
  ' — local images not included; use Export to download with images' as const

/**
 * 导出图匹配键：先剥签名参数再 normalize（去 fragment）。
 * 避免库内带签 sourceUrl 对不上已脱敏正文。
 */
export function mediaUrlMatchKey(url: string): string {
  const stripped = stripSignedUrlQueryParams(url)
  return normalizeMarkdownImageUrl(stripped) || stripped.trim()
}

/** 本机 ready 图 → zip 内相对路径。 */
export type DetailExportLocalImageAsset = {
  /** mediaUrlMatchKey(sourceUrl) */
  sourceUrlKey: string
  /** 如 `assets/abcdef0123456789.png` */
  relativePath: string
}

export type RewriteDetailExportImagesMode = 'download' | 'clipboard'

export type RewriteDetailExportImagesResult = {
  text: string
  /** 正文图片总数（不去重扫描次数） */
  imageOccurrenceCount: number
  /** 成功改写为相对路径的次数 */
  localReadyCount: number
  /** 无本机图或读失败、按缺失明示的次数 */
  missingLocalCount: number
}

function escapeMarkdownLinkDestination(href: string): string {
  // 相对路径通常无需尖括号；含空格时用尖括号包裹
  if (/[\s()]/.test(href)) {
    return `<${href}>`
  }
  return href
}

function rebuildImageMarkdown(input: {
  alt: string
  href: string
  title: string | null
  wrapperHref: string | null
}): string {
  const dest = escapeMarkdownLinkDestination(input.href)
  const titlePart = input.title ? ` "${input.title.replace(/"/g, '\\"')}"` : ''
  const inner = `![${input.alt}](${dest}${titlePart})`
  if (!input.wrapperHref) {
    return inner
  }
  const wrapDest = escapeMarkdownLinkDestination(stripSignedUrlQueryParams(input.wrapperHref))
  return `[${inner}](${wrapDest})`
}

/**
 * 改写摘录正文中的图片语法。
 * - download + 有本机资产 → 相对路径；alt 保留
 * - download + 无本机 → 去签外部地址 + 尚未存入明示；曾签名再加可能过期
 * - clipboard → alt + 未含本机图明示（绝不保留外部地址）
 */
export function rewriteDetailExportImages(
  text: string,
  options: {
    mode: RewriteDetailExportImagesMode
    assetsBySourceUrl: ReadonlyMap<string, DetailExportLocalImageAsset>
  }
): RewriteDetailExportImagesResult {
  if (!text) {
    return {
      text,
      imageOccurrenceCount: 0,
      localReadyCount: 0,
      missingLocalCount: 0
    }
  }

  const hits = findMarkdownImagesAll(text)
  if (hits.length === 0) {
    return {
      text,
      imageOccurrenceCount: 0,
      localReadyCount: 0,
      missingLocalCount: 0
    }
  }

  let result = text
  let localReadyCount = 0
  let missingLocalCount = 0

  for (let k = hits.length - 1; k >= 0; k -= 1) {
    const hit = hits[k]
    if (!hit) {
      continue
    }
    const key = mediaUrlMatchKey(hit.rawUrl)
    const asset = key ? options.assetsBySourceUrl.get(key) : undefined
    // 以改写前原文判定是否曾像签名（JSON 包可能已去签）
    const wasSigned = urlLooksSigned(hit.rawUrl)

    if (options.mode === 'clipboard') {
      const label = hit.alt.trim() || 'image'
      const replacement = `${label}${DETAIL_EXPORT_CLIPBOARD_IMAGE_OMITTED_SUFFIX}`
      result = result.slice(0, hit.start) + replacement + result.slice(hit.end)
      if (asset) {
        localReadyCount += 1
      } else {
        missingLocalCount += 1
      }
      continue
    }

    // download
    if (asset) {
      const rebuilt = rebuildImageMarkdown({
        alt: hit.alt,
        href: asset.relativePath,
        title: hit.title,
        wrapperHref: hit.wrapperHref
      })
      result = result.slice(0, hit.start) + rebuilt + result.slice(hit.end)
      localReadyCount += 1
      continue
    }

    const stripped = stripSignedUrlQueryParams(hit.rawUrl)
    let rebuilt = rebuildImageMarkdown({
      alt: hit.alt,
      href: stripped,
      title: hit.title,
      wrapperHref: hit.wrapperHref
    })
    const notes: string[] = [DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE]
    if (wasSigned) {
      notes.push(DETAIL_EXPORT_IMAGE_URL_MAY_EXPIRED_NOTE)
    }
    rebuilt = `${rebuilt}\n\n${notes.join(' ')}`
    result = result.slice(0, hit.start) + rebuilt + result.slice(hit.end)
    missingLocalCount += 1
  }

  return {
    text: result,
    imageOccurrenceCount: hits.length,
    localReadyCount,
    missingLocalCount
  }
}

/** 导出 JSON/正文：剥离图片地址签名参数（保留非签名 query）。 */
export function sanitizeDetailExportSelectedText(selectedText: string): string {
  const hits = findMarkdownImagesAll(selectedText)
  if (hits.length === 0) {
    return selectedText
  }
  let result = selectedText
  for (let k = hits.length - 1; k >= 0; k -= 1) {
    const hit = hits[k]
    if (!hit) {
      continue
    }
    const stripped = stripSignedUrlQueryParams(hit.rawUrl)
    const wrap = hit.wrapperHref != null ? stripSignedUrlQueryParams(hit.wrapperHref) : null
    const rebuilt = rebuildImageMarkdown({
      alt: hit.alt,
      href: stripped,
      title: hit.title,
      wrapperHref: wrap
    })
    result = result.slice(0, hit.start) + rebuilt + result.slice(hit.end)
  }
  return result
}

/** MIME → 真实扩展名（无点）。 */
export function extensionFromMediaMime(mimeType: string): string {
  const mime = mimeType.trim().toLowerCase()
  switch (mime) {
    case 'image/png':
      return 'png'
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg'
    case 'image/webp':
      return 'webp'
    case 'image/gif':
      return 'gif'
    case 'image/avif':
      return 'avif'
    default:
      return 'bin'
  }
}

/** blob sha256 前 16 位 + 扩展名 → assets 文件名。 */
export function buildDetailExportAssetFileName(sha256: string, mimeType: string): string {
  const hex = sha256.trim().toLowerCase()
  const stem = hex.slice(0, 16) || 'unknown'
  return `${stem}.${extensionFromMediaMime(mimeType)}`
}

/**
 * 导出文件名安全化：去路径穿越与 Windows 非法字符，压空白，限长。
 */
export function sanitizeDetailExportFileNamePart(raw: string, maxLen = 48): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  const cleaned = trimmed
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\.\.+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) {
    return ''
  }
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned
}

/** 组装下载文件名（含日期；可选标题）。 */
export function buildDetailExportDownloadFileName(input: {
  format: 'md' | 'json' | 'zip'
  dateIsoDay: string
  titlePart?: string
}): string {
  const safeTitle = input.titlePart ? sanitizeDetailExportFileNamePart(input.titlePart) : ''
  const base = safeTitle
    ? `yiveno-detail-export-${safeTitle}-${input.dateIsoDay}`
    : `yiveno-detail-export-${input.dateIsoDay}`
  return `${base}.${input.format}`
}
