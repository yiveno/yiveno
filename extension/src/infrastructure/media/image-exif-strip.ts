/**
 * 容器级剥离 EXIF / XMP / 注释；保留原压缩码流（JPEG/PNG/WebP/GIF）。
 * 不新引入依赖。
 */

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

function readU32le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  )
}

function writeU32le(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff
  target[offset + 1] = (value >>> 8) & 0xff
  target[offset + 2] = (value >>> 16) & 0xff
  target[offset + 3] = (value >>> 24) & 0xff
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const c of chunks) {
    total += c.byteLength
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    out.set(c, o)
    o += c.byteLength
  }
  return out
}

function asciiAt(bytes: Uint8Array, offset: number, len: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + len))
}

/** JPEG：去掉 APP1(EXIF/XMP)、APP0 以外的 APP*、COM。 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return bytes
  }
  const out: number[] = [0xff, 0xd8]
  let i = 2
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      // 进入熵编码区，原样拷贝剩余
      for (let j = i; j < bytes.length; j += 1) {
        out.push(bytes[j] ?? 0)
      }
      break
    }
    const marker = bytes[i + 1] ?? 0
    if (marker === 0xd9) {
      out.push(0xff, 0xd9)
      break
    }
    if (marker === 0xda) {
      // SOS + 余下
      for (let j = i; j < bytes.length; j += 1) {
        out.push(bytes[j] ?? 0)
      }
      break
    }
    // 无长度 marker（RSTn / TEM）
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(0xff, marker)
      i += 2
      continue
    }
    const len = readU16be(bytes, i + 2)
    if (len < 2 || i + 2 + len > bytes.length) {
      break
    }
    const drop =
      marker === 0xfe || // COM
      marker === 0xe1 || // APP1 EXIF/XMP
      (marker >= 0xe2 && marker <= 0xef) // APP2–APP15
    if (!drop) {
      for (let j = i; j < i + 2 + len; j += 1) {
        out.push(bytes[j] ?? 0)
      }
    }
    i += 2 + len
  }
  return Uint8Array.from(out)
}

const PNG_DROP_TYPES = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'])

/** PNG：去掉 eXIf / 文本 / 时间块。 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8) {
    return bytes
  }
  const chunks: Uint8Array[] = [bytes.subarray(0, 8)]
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const len = readU32be(bytes, offset)
    const type = asciiAt(bytes, offset + 4, 4)
    const total = 12 + len
    if (offset + total > bytes.length) {
      break
    }
    if (!PNG_DROP_TYPES.has(type)) {
      chunks.push(bytes.subarray(offset, offset + total))
    }
    offset += total
    if (type === 'IEND') {
      break
    }
  }
  return concatChunks(chunks)
}

/** WebP：去掉 EXIF / XMP 块，重写 RIFF 大小。 */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12 || asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WEBP') {
    return bytes
  }
  const kept: Uint8Array[] = []
  let offset = 12
  while (offset + 8 <= bytes.length) {
    const fourcc = asciiAt(bytes, offset, 4)
    const size = readU32le(bytes, offset + 4)
    const padded = size + (size % 2)
    const total = 8 + padded
    if (offset + total > bytes.length) {
      break
    }
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') {
      kept.push(bytes.subarray(offset, offset + total))
    }
    offset += total
  }
  const body = concatChunks(kept)
  const out = new Uint8Array(12 + body.byteLength)
  out.set([0x52, 0x49, 0x46, 0x46], 0)
  writeU32le(out, 4, body.byteLength + 4)
  out.set([0x57, 0x45, 0x42, 0x50], 8)
  out.set(body, 12)
  return out
}

/** GIF：去掉注释扩展块（0x21 0xfe）。 */
export function stripGifMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 6) {
    return bytes
  }
  const out: number[] = []
  // 拷 header + LSD
  let i = 0
  while (i < 13 && i < bytes.length) {
    out.push(bytes[i] ?? 0)
    i += 1
  }
  // global color table?
  const packed = bytes[10] ?? 0
  if (packed & 0x80) {
    const gctSize = 3 * 2 ** ((packed & 7) + 1)
    for (let j = 0; j < gctSize && i < bytes.length; j += 1, i += 1) {
      out.push(bytes[i] ?? 0)
    }
  }
  while (i < bytes.length) {
    const b = bytes[i] ?? 0
    if (b === 0x3b) {
      out.push(0x3b)
      break
    }
    if (b === 0x21) {
      const label = bytes[i + 1] ?? 0
      if (label === 0xfe) {
        // skip comment
        i += 2
        while (i < bytes.length) {
          const block = bytes[i] ?? 0
          i += 1
          if (block === 0) {
            break
          }
          i += block
        }
        continue
      }
    }
    // 其余原样：简化——逐字节拷到结束（保守）
    out.push(b)
    i += 1
  }
  return Uint8Array.from(out)
}

export type StripMetadataResult = {
  bytes: Uint8Array
  /** 是否改动过容器 */
  changed: boolean
}

/** 按种类剥元数据；AVIF 直接原样返回（无通用轻量剥壳）。 */
export function stripImageContainerMetadata(
  bytes: ArrayBuffer | Uint8Array,
  kind: 'jpeg' | 'png' | 'webp' | 'gif' | 'avif'
): StripMetadataResult {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let stripped: Uint8Array
  switch (kind) {
    case 'jpeg':
      stripped = stripJpegMetadata(view)
      break
    case 'png':
      stripped = stripPngMetadata(view)
      break
    case 'webp':
      stripped = stripWebpMetadata(view)
      break
    case 'gif':
      stripped = stripGifMetadata(view)
      break
    default:
      return { bytes: view, changed: false }
  }
  const changed =
    stripped.byteLength !== view.byteLength || stripped.some((b, idx) => b !== (view[idx] ?? 0))
  return { bytes: stripped, changed }
}
