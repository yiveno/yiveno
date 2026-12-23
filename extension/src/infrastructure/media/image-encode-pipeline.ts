/**
 * 摘录图片编码管线：≤2MB 剥 EXIF；超限重编码；缩略图；首帧动图标记。
 */

import { sha256HexOfBytes } from '@/core/excerpt-format/sha256-hex'
import {
  MEMORY_MEDIA_ENCODED_MAX_BYTES,
  MEMORY_MEDIA_THUMB_MAX_EDGE,
  type MemoryMediaEncodedKind
} from '@/infrastructure/indexeddb/memory-media-types'
import { parseContainerDimensions } from '@/infrastructure/media/image-container-dimensions'
import { sniffImageMagic } from '@/infrastructure/media/image-magic-sniff'
import { stripImageContainerMetadata } from '@/infrastructure/media/image-exif-strip'
import type { MemoryMediaFailureCode } from '@/infrastructure/indexeddb/memory-media-types'

export type EncodedImageArtifact = {
  bytes: ArrayBuffer
  mimeType: string
  encodedKind: MemoryMediaEncodedKind
  width: number
  height: number
  originalByteSize: number
  originalMimeType: string
  isAnimated: boolean
  hasAlpha: boolean
  firstFrameOnly: boolean
  sha256: string
  thumbBytes: ArrayBuffer
  thumbWidth: number
  thumbHeight: number
  thumbMimeType: string
}

export type EncodePipelineResult =
  { ok: true; artifact: EncodedImageArtifact } | { ok: false; failureCode: MemoryMediaFailureCode }

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength)
  copy.set(view)
  return copy.buffer
}

async function bitmapFromBytes(
  bytes: ArrayBuffer,
  options?: ImageBitmapOptions
): Promise<ImageBitmap> {
  const blob = new Blob([new Uint8Array(bytes)])
  return createImageBitmap(blob, options)
}

async function canvasToBuffer(
  bitmap: ImageBitmap,
  mime: 'image/webp' | 'image/png' | 'image/jpeg',
  quality: number | undefined,
  maxEdge: number | null
): Promise<{ buffer: ArrayBuffer; width: number; height: number }> {
  let width = bitmap.width
  let height = bitmap.height
  if (maxEdge != null && Math.max(width, height) > maxEdge) {
    const scale = maxEdge / Math.max(width, height)
    width = Math.max(1, Math.round(width * scale))
    height = Math.max(1, Math.round(height * scale))
  }
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('OffscreenCanvas 2d 不可用')
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  const blob =
    quality == null
      ? await canvas.convertToBlob({ type: mime })
      : await canvas.convertToBlob({ type: mime, quality })
  return { buffer: await blob.arrayBuffer(), width, height }
}

async function makeThumb(bytes: ArrayBuffer): Promise<{
  buffer: ArrayBuffer
  width: number
  height: number
  mimeType: string
}> {
  const bitmap = await bitmapFromBytes(bytes)
  try {
    const encoded = await canvasToBuffer(bitmap, 'image/webp', 0.8, MEMORY_MEDIA_THUMB_MAX_EDGE)
    return {
      buffer: encoded.buffer,
      width: encoded.width,
      height: encoded.height,
      mimeType: 'image/webp'
    }
  } finally {
    bitmap.close()
  }
}

/**
 * 校验 + 剥 EXIF / 重编码 + 缩略图。
 * `preferScreenshotPath`：含 alpha 或调用方标为截图文字类 → 长边 2560。
 */
export async function processFetchedImageBytes(
  raw: ArrayBuffer,
  options?: { preferScreenshotPath?: boolean }
): Promise<EncodePipelineResult> {
  const sniff = sniffImageMagic(raw)
  if (!sniff.ok) {
    return { ok: false, failureCode: sniff.reason }
  }

  const dims = parseContainerDimensions(raw, sniff.kind)
  if (!dims.ok) {
    return { ok: false, failureCode: dims.reason }
  }

  const originalByteSize = raw.byteLength
  const originalMimeType = sniff.mimeType
  const { width, height, orientation, isAnimated, hasAlpha } = dims.dims
  const preferScreenshot = options?.preferScreenshotPath === true || hasAlpha

  try {
    // —— 动图 ——
    if (isAnimated) {
      if (originalByteSize <= MEMORY_MEDIA_ENCODED_MAX_BYTES) {
        const stripped = stripImageContainerMetadata(raw, sniff.kind)
        const finalBytes = toArrayBuffer(stripped.bytes)
        if (finalBytes.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
          return { ok: false, failureCode: 'encoded_too_large' }
        }
        const sha256 = await sha256HexOfBytes(finalBytes)
        const thumb = await makeThumb(finalBytes)
        return {
          ok: true,
          artifact: {
            bytes: finalBytes,
            mimeType: sniff.mimeType,
            encodedKind: 'original',
            width,
            height,
            originalByteSize,
            originalMimeType,
            isAnimated: true,
            hasAlpha,
            firstFrameOnly: false,
            sha256,
            thumbBytes: thumb.buffer,
            thumbWidth: thumb.width,
            thumbHeight: thumb.height,
            thumbMimeType: thumb.mimeType
          }
        }
      }
      // 超 2MB 动图 → 首帧静图
      const bitmap = await bitmapFromBytes(raw, { imageOrientation: 'from-image' })
      try {
        const mime: 'image/webp' | 'image/png' = hasAlpha ? 'image/png' : 'image/webp'
        const quality = hasAlpha ? undefined : 0.82
        const encoded = await canvasToBuffer(bitmap, mime, quality, hasAlpha ? 2560 : 2048)
        let outBuf = encoded.buffer
        let outMime = mime
        let encodedKind: MemoryMediaEncodedKind = hasAlpha ? 'png' : 'webp'
        if (outBuf.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES && hasAlpha) {
          const again = await canvasToBuffer(bitmap, 'image/webp', 0.92, 2560)
          outBuf = again.buffer
          outMime = 'image/webp'
          encodedKind = 'webp'
          encoded.width = again.width
          encoded.height = again.height
        }
        if (outBuf.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
          return { ok: false, failureCode: 'encoded_too_large' }
        }
        const sha256 = await sha256HexOfBytes(outBuf)
        const thumb = await makeThumb(outBuf)
        return {
          ok: true,
          artifact: {
            bytes: outBuf,
            mimeType: outMime,
            encodedKind,
            width: encoded.width,
            height: encoded.height,
            originalByteSize,
            originalMimeType,
            isAnimated: false,
            hasAlpha,
            firstFrameOnly: true,
            sha256,
            thumbBytes: thumb.buffer,
            thumbWidth: thumb.width,
            thumbHeight: thumb.height,
            thumbMimeType: thumb.mimeType
          }
        }
      } finally {
        bitmap.close()
      }
    }

    // —— 静图 ≤2MB：容器剥 EXIF；Orientation≠1 则旋正重编码 ——
    if (originalByteSize <= MEMORY_MEDIA_ENCODED_MAX_BYTES) {
      const needReorient = orientation !== 1 || sniff.kind === 'avif'
      if (!needReorient) {
        const stripped = stripImageContainerMetadata(raw, sniff.kind)
        const finalBytes = toArrayBuffer(stripped.bytes)
        // 粗检：JPEG 剥完后不应再含 Exif\0\0
        if (sniff.kind === 'jpeg') {
          const text = new TextDecoder('latin1').decode(new Uint8Array(finalBytes).slice(0, 65536))
          if (text.includes('Exif\0\0') || text.includes('GPS')) {
            // 再强制解码重编码清掉
            const bitmap = await bitmapFromBytes(finalBytes, { imageOrientation: 'from-image' })
            try {
              const enc = await canvasToBuffer(
                bitmap,
                hasAlpha ? 'image/png' : 'image/jpeg',
                hasAlpha ? undefined : 0.92,
                null
              )
              if (enc.buffer.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
                return { ok: false, failureCode: 'encoded_too_large' }
              }
              const sha256 = await sha256HexOfBytes(enc.buffer)
              const thumb = await makeThumb(enc.buffer)
              return {
                ok: true,
                artifact: {
                  bytes: enc.buffer,
                  mimeType: hasAlpha ? 'image/png' : 'image/jpeg',
                  encodedKind: hasAlpha ? 'png' : 'jpeg',
                  width: enc.width,
                  height: enc.height,
                  originalByteSize,
                  originalMimeType,
                  isAnimated: false,
                  hasAlpha,
                  firstFrameOnly: false,
                  sha256,
                  thumbBytes: thumb.buffer,
                  thumbWidth: thumb.width,
                  thumbHeight: thumb.height,
                  thumbMimeType: thumb.mimeType
                }
              }
            } finally {
              bitmap.close()
            }
          }
        }
        if (finalBytes.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
          return { ok: false, failureCode: 'encoded_too_large' }
        }
        const sha256 = await sha256HexOfBytes(finalBytes)
        const thumb = await makeThumb(finalBytes)
        return {
          ok: true,
          artifact: {
            bytes: finalBytes,
            mimeType: sniff.mimeType,
            encodedKind: 'original',
            width,
            height,
            originalByteSize,
            originalMimeType,
            isAnimated: false,
            hasAlpha,
            firstFrameOnly: false,
            sha256,
            thumbBytes: thumb.buffer,
            thumbWidth: thumb.width,
            thumbHeight: thumb.height,
            thumbMimeType: thumb.mimeType
          }
        }
      }

      // Orientation 非 1：from-image 旋正后重编码（透明不转 JPEG）
      const bitmap = await bitmapFromBytes(raw, { imageOrientation: 'from-image' })
      try {
        const mime: 'image/webp' | 'image/png' | 'image/jpeg' = hasAlpha
          ? 'image/png'
          : 'image/jpeg'
        const enc = await canvasToBuffer(bitmap, mime, hasAlpha ? undefined : 0.92, null)
        if (enc.buffer.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
          return { ok: false, failureCode: 'encoded_too_large' }
        }
        const sha256 = await sha256HexOfBytes(enc.buffer)
        const thumb = await makeThumb(enc.buffer)
        return {
          ok: true,
          artifact: {
            bytes: enc.buffer,
            mimeType: mime,
            encodedKind: hasAlpha ? 'png' : 'jpeg',
            width: enc.width,
            height: enc.height,
            originalByteSize,
            originalMimeType,
            isAnimated: false,
            hasAlpha,
            firstFrameOnly: false,
            sha256,
            thumbBytes: thumb.buffer,
            thumbWidth: thumb.width,
            thumbHeight: thumb.height,
            thumbMimeType: thumb.mimeType
          }
        }
      } finally {
        bitmap.close()
      }
    }

    // —— 静图 >2MB ——
    const bitmap = await bitmapFromBytes(raw, { imageOrientation: 'from-image' })
    try {
      if (!preferScreenshot && !hasAlpha) {
        // 照片类：长边 2048 → WebP 0.82
        const enc = await canvasToBuffer(bitmap, 'image/webp', 0.82, 2048)
        if (enc.buffer.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
          return { ok: false, failureCode: 'encoded_too_large' }
        }
        const sha256 = await sha256HexOfBytes(enc.buffer)
        const thumb = await makeThumb(enc.buffer)
        return {
          ok: true,
          artifact: {
            bytes: enc.buffer,
            mimeType: 'image/webp',
            encodedKind: 'webp',
            width: enc.width,
            height: enc.height,
            originalByteSize,
            originalMimeType,
            isAnimated: false,
            hasAlpha: false,
            firstFrameOnly: false,
            sha256,
            thumbBytes: thumb.buffer,
            thumbWidth: thumb.width,
            thumbHeight: thumb.height,
            thumbMimeType: thumb.mimeType
          }
        }
      }

      // 含 alpha / 截图文字：长边 2560 先 PNG，仍超 → WebP 0.92
      let enc = await canvasToBuffer(bitmap, 'image/png', undefined, 2560)
      let mime: 'image/png' | 'image/webp' = 'image/png'
      let encodedKind: MemoryMediaEncodedKind = 'png'
      if (enc.buffer.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
        enc = await canvasToBuffer(bitmap, 'image/webp', 0.92, 2560)
        mime = 'image/webp'
        encodedKind = 'webp'
      }
      if (enc.buffer.byteLength > MEMORY_MEDIA_ENCODED_MAX_BYTES) {
        return { ok: false, failureCode: 'encoded_too_large' }
      }
      const sha256 = await sha256HexOfBytes(enc.buffer)
      const thumb = await makeThumb(enc.buffer)
      return {
        ok: true,
        artifact: {
          bytes: enc.buffer,
          mimeType: mime,
          encodedKind,
          width: enc.width,
          height: enc.height,
          originalByteSize,
          originalMimeType,
          isAnimated: false,
          hasAlpha,
          firstFrameOnly: false,
          sha256,
          thumbBytes: thumb.buffer,
          thumbWidth: thumb.width,
          thumbHeight: thumb.height,
          thumbMimeType: thumb.mimeType
        }
      }
    } finally {
      bitmap.close()
    }
  } catch {
    return { ok: false, failureCode: 'decode_failed' }
  }
}

/** 云下拉已编码 web 变体后本地再生缩略图（不复编码主图）。 */
export async function regenerateThumbFromEncodedBytes(bytes: ArrayBuffer): Promise<{
  buffer: ArrayBuffer
  width: number
  height: number
  mimeType: string
}> {
  return makeThumb(bytes)
}
