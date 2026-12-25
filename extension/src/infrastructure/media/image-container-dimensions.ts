/**
 * 解码前纯 JS 解析容器尺寸；超限直接拒绝，不进 createImageBitmap。
 */

import {
  MEMORY_MEDIA_MAX_DIMENSION,
  MEMORY_MEDIA_MAX_PIXELS
} from '@/infrastructure/indexeddb/memory-media-types'
import type { SniffedImageKind } from '@/infrastructure/media/image-magic-sniff'

export type ContainerDimensions = {
  width: number
  height: number
  /** JPEG EXIF Orientation（1–8）；非 JPEG 或缺省为 1 */
  orientation: number
  isAnimated: boolean
  hasAlpha: boolean
}

export type ContainerDimensionResult =
  | { ok: true; dims: ContainerDimensions }
  | { ok: false; reason: 'dimension_exceeded' | 'unsupported_type' }

function readU16be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0)
}

function readU32be(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  )
}

function readU16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

function readU32le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  )
}

function gate(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false
  }
  if (width > MEMORY_MEDIA_MAX_DIMENSION || height > MEMORY_MEDIA_MAX_DIMENSION) {
    return false
  }
  if (width * height > MEMORY_MEDIA_MAX_PIXELS) {
    return false
  }
  return true
}

function parseJpeg(bytes: Uint8Array): ContainerDimensionResult {
  let i = 2
  let orientation = 1
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1
      continue
    }
    const marker = bytes[i + 1] ?? 0
    if (marker === 0xd8 || marker === 0xd9) {
      i += 2
      continue
    }
    if (marker === 0x00 || marker === 0xff) {
      i += 1
      continue
    }
    const len = readU16be(bytes, i + 2)
    if (len < 2 || i + 2 + len > bytes.length) {
      break
    }
    // APP1 EXIF Orientation
    if (marker === 0xe1 && len >= 16) {
      const payload = bytes.subarray(i + 4, i + 2 + len)
      const head = new TextDecoder('ascii', { fatal: false }).decode(payload.slice(0, 6))
      if (head.startsWith('Exif\0\0')) {
        const tiff = payload.subarray(6)
        const le = tiff[0] === 0x49 && tiff[1] === 0x49
        const be = tiff[0] === 0x4d && tiff[1] === 0x4d
        if (le || be) {
          const u16 = (o: number) => (le ? readU16le(tiff, o) : readU16be(tiff, o))
          const u32 = (o: number) => (le ? readU32le(tiff, o) : readU32be(tiff, o))
          const ifd0 = u32(4)
          if (ifd0 + 2 <= tiff.length) {
            const count = u16(ifd0)
            for (let e = 0; e < count; e += 1) {
              const off = ifd0 + 2 + e * 12
              if (off + 12 > tiff.length) {
                break
              }
              const tag = u16(off)
              if (tag === 0x0112) {
                orientation = u16(off + 8) || 1
                break
              }
            }
          }
        }
      }
    }
    // SOF0 / SOF2 等
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = readU16be(bytes, i + 5)
      const width = readU16be(bytes, i + 7)
      if (!gate(width, height)) {
        return { ok: false, reason: 'dimension_exceeded' }
      }
      return {
        ok: true,
        dims: { width, height, orientation, isAnimated: false, hasAlpha: false }
      }
    }
    i += 2 + len
  }
  return { ok: false, reason: 'unsupported_type' }
}

function parsePng(bytes: Uint8Array): ContainerDimensionResult {
  if (bytes.length < 24) {
    return { ok: false, reason: 'unsupported_type' }
  }
  const width = readU32be(bytes, 16)
  const height = readU32be(bytes, 20)
  if (!gate(width, height)) {
    return { ok: false, reason: 'dimension_exceeded' }
  }
  const colorType = bytes[25] ?? 0
  const hasAlpha = colorType === 4 || colorType === 6
  // 扫 apNG acTL
  let isAnimated = false
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const len = readU32be(bytes, offset)
    const type = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0
    )
    if (type === 'acTL') {
      isAnimated = true
      break
    }
    if (type === 'IEND') {
      break
    }
    offset += 12 + len
    if (offset > bytes.length) {
      break
    }
  }
  return {
    ok: true,
    dims: { width, height, orientation: 1, isAnimated, hasAlpha }
  }
}

function parseGif(bytes: Uint8Array): ContainerDimensionResult {
  if (bytes.length < 10) {
    return { ok: false, reason: 'unsupported_type' }
  }
  const width = readU16le(bytes, 6)
  const height = readU16le(bytes, 8)
  if (!gate(width, height)) {
    return { ok: false, reason: 'dimension_exceeded' }
  }
  // 粗判动画：第二个 image separator
  let images = 0
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x2c) {
      images += 1
      if (images > 1) {
        break
      }
    }
  }
  return {
    ok: true,
    dims: {
      width,
      height,
      orientation: 1,
      isAnimated: images > 1,
      hasAlpha: true
    }
  }
}

function parseWebp(bytes: Uint8Array): ContainerDimensionResult {
  if (bytes.length < 30) {
    return { ok: false, reason: 'unsupported_type' }
  }
  // RIFF size WEBP
  let offset = 12
  let width = 0
  let height = 0
  let hasAlpha = false
  let isAnimated = false
  while (offset + 8 <= bytes.length) {
    const fourcc = String.fromCharCode(
      bytes[offset] ?? 0,
      bytes[offset + 1] ?? 0,
      bytes[offset + 2] ?? 0,
      bytes[offset + 3] ?? 0
    )
    const size = readU32le(bytes, offset + 4)
    const dataStart = offset + 8
    const dataEnd = dataStart + size
    if (dataEnd > bytes.length) {
      break
    }
    if (fourcc === 'VP8X' && size >= 10) {
      const flags = bytes[dataStart] ?? 0
      hasAlpha = (flags & 0x10) !== 0
      isAnimated = (flags & 0x02) !== 0
      width =
        1 +
        ((bytes[dataStart + 4] ?? 0) |
          ((bytes[dataStart + 5] ?? 0) << 8) |
          ((bytes[dataStart + 6] ?? 0) << 16))
      height =
        1 +
        ((bytes[dataStart + 7] ?? 0) |
          ((bytes[dataStart + 8] ?? 0) << 8) |
          ((bytes[dataStart + 9] ?? 0) << 16))
    } else if (fourcc === 'VP8 ' && size >= 10 && width === 0) {
      // lossy frame
      width = readU16le(bytes, dataStart + 6) & 0x3fff
      height = readU16le(bytes, dataStart + 8) & 0x3fff
    } else if (fourcc === 'VP8L' && size >= 5 && width === 0) {
      const b0 = bytes[dataStart + 1] ?? 0
      const b1 = bytes[dataStart + 2] ?? 0
      const b2 = bytes[dataStart + 3] ?? 0
      const b3 = bytes[dataStart + 4] ?? 0
      width = 1 + (((b1 & 0x3f) << 8) | b0)
      height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
      hasAlpha = ((b3 >> 4) & 1) === 1
    } else if (fourcc === 'ANIM') {
      isAnimated = true
    }
    offset = dataEnd + (size % 2)
  }
  if (!gate(width, height)) {
    return { ok: false, reason: width > 0 ? 'dimension_exceeded' : 'unsupported_type' }
  }
  return {
    ok: true,
    dims: { width, height, orientation: 1, isAnimated, hasAlpha }
  }
}

/** isobmff 常见容器（子 box 嵌套；ispe 多在 meta>iprp>ipco）。 */
const ISOBMFF_CONTAINER_TYPES = new Set([
  'moov',
  'mdia',
  'minf',
  'stbl',
  'dinf',
  'udta',
  'meta',
  'iprp',
  'ipco',
  'iref',
  'iinf'
])

/** FullBox：头 12 字节（size+type+version/flags）后才是子内容。 */
const ISOBMFF_FULLBOX_CONTAINERS = new Set(['meta'])

function readIsobmffType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset + 4] ?? 0,
    bytes[offset + 5] ?? 0,
    bytes[offset + 6] ?? 0,
    bytes[offset + 7] ?? 0
  )
}

/**
 * 在 [start, end) 内递归找 ispe（宽高）。
 * 顶层-only 扫会漏嵌套 ispe → 合法 AVIF 被误杀为 unsupported_type。
 */
function findAvifIspeDims(
  bytes: Uint8Array,
  start: number,
  end: number
): { width: number; height: number } | null {
  let i = start
  while (i + 8 <= end) {
    const sizeField = readU32be(bytes, i)
    const type = readIsobmffType(bytes, i)
    let headerSize = 8
    let boxSize: number
    if (sizeField === 1) {
      if (i + 16 > end) {
        break
      }
      boxSize = Number(readU32be(bytes, i + 8)) // 简化：仅用高 32；超大箱少见
      headerSize = 16
    } else if (sizeField === 0) {
      boxSize = end - i
    } else {
      boxSize = sizeField
    }
    if (!Number.isFinite(boxSize) || boxSize < 8 || i + boxSize > end) {
      break
    }

    if (type === 'ispe' && i + 20 <= end) {
      return {
        width: readU32be(bytes, i + 12),
        height: readU32be(bytes, i + 16)
      }
    }

    if (ISOBMFF_CONTAINER_TYPES.has(type)) {
      const childStart =
        i + (ISOBMFF_FULLBOX_CONTAINERS.has(type) ? Math.max(headerSize, 12) : headerSize)
      const nested = findAvifIspeDims(bytes, childStart, i + boxSize)
      if (nested) {
        return nested
      }
    }

    i += boxSize
  }
  return null
}

function parseAvif(bytes: Uint8Array): ContainerDimensionResult {
  const dims = findAvifIspeDims(bytes, 0, bytes.length)
  if (!dims) {
    return { ok: false, reason: 'unsupported_type' }
  }
  if (!gate(dims.width, dims.height)) {
    return { ok: false, reason: 'dimension_exceeded' }
  }
  return {
    ok: true,
    dims: {
      width: dims.width,
      height: dims.height,
      orientation: 1,
      isAnimated: false,
      hasAlpha: true
    }
  }
}

/** 按魔数种类解析容器尺寸；超限返回 dimension_exceeded。 */
export function parseContainerDimensions(
  bytes: ArrayBuffer | Uint8Array,
  kind: SniffedImageKind
): ContainerDimensionResult {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  switch (kind) {
    case 'jpeg':
      return parseJpeg(view)
    case 'png':
      return parsePng(view)
    case 'gif':
      return parseGif(view)
    case 'webp':
      return parseWebp(view)
    case 'avif':
      return parseAvif(view)
    default:
      return { ok: false, reason: 'unsupported_type' }
  }
}
