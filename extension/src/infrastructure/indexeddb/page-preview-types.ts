/**
 * `memory_page_previews`：库内 URL 的本机截图预览（Blob；不进 Backup / 云同步）。
 */

import { z } from 'zod'

/** 预览来源闭集。 */
export const PagePreviewSourceSchema = z.enum([
  'capture', // 保存书签/摘录时截
  'open_backfill' // 打开库内 URL 后补图
])

export type PagePreviewSource = z.infer<typeof PagePreviewSourceSchema>

/** 主键：`` `${ownerId}\0${urlKey}` `` */
export function buildPagePreviewId(ownerId: string, urlKey: string): string {
  return `${ownerId}\0${urlKey}`
}

/**
 * 规范化预览 URL 键：仅 http(s)；去 hash；host 小写；非根 path 去尾 `/`。
 * 不可截 / 非 http(s) → null。
 */
export function normalizePagePreviewUrlKey(url: string): string | null {
  const parsed = URL.parse(url.trim())
  if (!parsed) {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1)
  }
  return parsed.toString()
}

/**
 * 是否允许 captureVisibleTab：仅公网 http(s)；排除 Web Store / 明显不可截页。
 * chrome://、扩展页在 normalize 阶段已排除。
 */
export function isCapturablePagePreviewUrl(url: string): boolean {
  const key = normalizePagePreviewUrlKey(url)
  if (!key) {
    return false
  }
  const parsed = URL.parse(key)
  if (!parsed) {
    return false
  }
  if (parsed.hostname === 'chromewebstore.google.com') {
    return false
  }
  if (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) {
    return false
  }
  return true
}

/** 元数据 schema（Blob 单独校验，避免 Zod 在部分环境对 Blob 不稳）。 */
export const PagePreviewMetaSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().uuid(),
  urlKey: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** ISO：写入时间 */
  capturedAt: z.string().datetime(),
  /** ISO：最近一次展示（悬停浮层）；LRU 用 */
  lastShownAt: z.string().datetime(),
  source: PagePreviewSourceSchema
})

export type PagePreviewMeta = z.infer<typeof PagePreviewMetaSchema>

/** 完整预览行（API 面用 Blob；IDB 落盘为 ArrayBuffer，见 repository）。 */
export type PagePreviewRecord = PagePreviewMeta & {
  blob: Blob
}

/** IDB 落盘形状：二进制用 ArrayBuffer（避免 fake-indexeddb / 跨 realm 丢 Blob.size）。 */
export type PagePreviewStoredRow = PagePreviewMeta & {
  bytes: ArrayBuffer
  mimeType: string
}

/** LRU：条数上限。 */
export const PAGE_PREVIEW_MAX_ENTRIES = 2000

/** LRU：字节上限（约 200MB）。 */
export const PAGE_PREVIEW_MAX_BYTES = 200 * 1024 * 1024

/** 打开补图：同一 URL 最短间隔（7 天）。 */
export const PAGE_PREVIEW_OPEN_BACKFILL_MIN_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000

/** 打开后等待再截（毫秒）：tab 稳定可见。 */
export const PAGE_PREVIEW_OPEN_BACKFILL_DELAY_MS = 3000

/** 缩略图目标宽（px）。 */
export const PAGE_PREVIEW_TARGET_WIDTH_PX = 320

/** JPEG 质量（0–1）。 */
export const PAGE_PREVIEW_JPEG_QUALITY = 0.5

/**
 * ArrayBuffer → data URL（base64）。
 * 扩展消息通道 JSON 序列化，Blob/ArrayBuffer 到不了面板；须编成字符串再回传。
 * 空 bytes（byteLength 0）返回空字符串。
 * 分块 String.fromCharCode：单次 apply 有参数上限（块大小 0x8000）。
 * 不依赖 Uint8Array.toBase64（CI vitest/Node 可能无该 API）。
 */
export function bytesToDataUrl(bytes: ArrayBuffer, mimeType: string): string {
  if (bytes.byteLength === 0) {
    return ''
  }
  const CHUNK = 0x8000
  const view = new Uint8Array(bytes)
  let binary = ''
  for (let offset = 0; offset < view.length; offset += CHUNK) {
    const end = Math.min(offset + CHUNK, view.length)
    const chunk = view.subarray(offset, end)
    binary += String.fromCharCode.apply(null, chunk as unknown as number[])
  }
  return `data:${mimeType};base64,${btoa(binary)}`
}

/**
 * JPEG data URL → bytes；非 jpeg / 非法 base64 返回 null。
 * P2-05：确认层预览入库时复用，避免再截导致不一致。
 */
export function jpegDataUrlToBytes(dataUrl: string): ArrayBuffer | null {
  const match = /^data:image\/jpeg;base64,(.+)$/i.exec(dataUrl.trim())
  if (!match?.[1]) {
    return null
  }
  try {
    const binary = atob(match[1])
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes.byteLength > 0 ? bytes.buffer : null
  } catch {
    return null
  }
}
