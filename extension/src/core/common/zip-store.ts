/**
 * 纯 TS ZIP 写入（仅 store / 不压缩）。
 * 支持多文件、UTF-8 文件名、CRC32；零第三方依赖。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

/** IEEE CRC32（ZIP 用；初值/终值按 PKZIP）。 */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff]! ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

export type ZipStoreEntry = {
  /** 条目路径（可用 `/`；勿含盘符或 `..`） */
  path: string
  /** 文件字节 */
  bytes: Uint8Array
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function u16(n: number): [number, number] {
  return [n & 0xff, (n >>> 8) & 0xff]
}

function u32(n: number): [number, number, number, number] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
}

function pushBytes(out: number[], bytes: Uint8Array | number[]): void {
  for (let i = 0; i < bytes.length; i += 1) {
    out.push(bytes[i] ?? 0)
  }
}

/**
 * 组装 store 模式 ZIP（compression method = 0）。
 * 通用标志 bit11 = UTF-8 文件名。
 */
export function buildZipStore(entries: readonly ZipStoreEntry[]): Uint8Array {
  if (entries.length === 0) {
    throw new Error('zip_store_empty')
  }

  const localParts: number[] = []
  const centralParts: number[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.path)
    const data = entry.bytes
    const checksum = crc32(data)
    const size = data.byteLength
    const gpFlag = 0x0800 // UTF-8
    const method = 0
    const modTime = 0
    const modDate = 0

    const localHeaderOffset = offset
    // Local file header
    pushBytes(localParts, [0x50, 0x4b, 0x03, 0x04]) // signature
    pushBytes(localParts, u16(20)) // version needed
    pushBytes(localParts, u16(gpFlag))
    pushBytes(localParts, u16(method))
    pushBytes(localParts, u16(modTime))
    pushBytes(localParts, u16(modDate))
    pushBytes(localParts, u32(checksum))
    pushBytes(localParts, u32(size)) // compressed
    pushBytes(localParts, u32(size)) // uncompressed
    pushBytes(localParts, u16(nameBytes.length))
    pushBytes(localParts, u16(0)) // extra length
    pushBytes(localParts, nameBytes)
    pushBytes(localParts, data)

    const localLen = 30 + nameBytes.length + size
    offset += localLen

    // Central directory header
    pushBytes(centralParts, [0x50, 0x4b, 0x01, 0x02])
    pushBytes(centralParts, u16(20)) // version made by
    pushBytes(centralParts, u16(20)) // version needed
    pushBytes(centralParts, u16(gpFlag))
    pushBytes(centralParts, u16(method))
    pushBytes(centralParts, u16(modTime))
    pushBytes(centralParts, u16(modDate))
    pushBytes(centralParts, u32(checksum))
    pushBytes(centralParts, u32(size))
    pushBytes(centralParts, u32(size))
    pushBytes(centralParts, u16(nameBytes.length))
    pushBytes(centralParts, u16(0)) // extra
    pushBytes(centralParts, u16(0)) // comment
    pushBytes(centralParts, u16(0)) // disk start
    pushBytes(centralParts, u16(0)) // internal attr
    pushBytes(centralParts, u32(0)) // external attr
    pushBytes(centralParts, u32(localHeaderOffset))
    pushBytes(centralParts, nameBytes)
  }

  const centralOffset = offset
  const centralSize = centralParts.length
  const end: number[] = []
  pushBytes(end, [0x50, 0x4b, 0x05, 0x06]) // EOCD
  pushBytes(end, u16(0)) // disk
  pushBytes(end, u16(0)) // disk with CD
  pushBytes(end, u16(entries.length))
  pushBytes(end, u16(entries.length))
  pushBytes(end, u32(centralSize))
  pushBytes(end, u32(centralOffset))
  pushBytes(end, u16(0)) // comment length

  const total = localParts.length + centralParts.length + end.length
  const out = new Uint8Array(total)
  out.set(localParts, 0)
  out.set(centralParts, localParts.length)
  out.set(end, localParts.length + centralParts.length)
  return out
}

export type ZipStoreReadEntry = {
  path: string
  bytes: Uint8Array
  crc32: number
}

/** 只读解析 store 模式 ZIP（测往返用；遇压缩条目抛错）。 */
export function readZipStore(buffer: Uint8Array): ZipStoreReadEntry[] {
  if (buffer.byteLength < 22) {
    throw new Error('zip_too_small')
  }

  // 找 EOCD（无 zip 注释时在末尾）
  let eocd = -1
  for (let i = buffer.byteLength - 22; i >= 0; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocd = i
      break
    }
  }
  if (eocd < 0) {
    throw new Error('zip_eocd_missing')
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  const entryCount = view.getUint16(eocd + 8, true)
  const centralSize = view.getUint32(eocd + 12, true)
  const centralOffset = view.getUint32(eocd + 16, true)

  const entries: ZipStoreReadEntry[] = []
  let cursor = centralOffset
  const centralEnd = centralOffset + centralSize

  for (let n = 0; n < entryCount; n += 1) {
    if (cursor + 46 > centralEnd) {
      throw new Error('zip_central_truncated')
    }
    if (
      buffer[cursor] !== 0x50 ||
      buffer[cursor + 1] !== 0x4b ||
      buffer[cursor + 2] !== 0x01 ||
      buffer[cursor + 3] !== 0x02
    ) {
      throw new Error('zip_central_sig')
    }
    const method = view.getUint16(cursor + 10, true)
    const checksum = view.getUint32(cursor + 16, true)
    const compSize = view.getUint32(cursor + 20, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)
    const nameBytes = buffer.subarray(cursor + 46, cursor + 46 + nameLen)
    const path = new TextDecoder('utf-8').decode(nameBytes)
    cursor += 46 + nameLen + extraLen + commentLen

    if (method !== 0) {
      throw new Error(`zip_not_store:${path}`)
    }
    if (
      buffer[localOffset] !== 0x50 ||
      buffer[localOffset + 1] !== 0x4b ||
      buffer[localOffset + 2] !== 0x03 ||
      buffer[localOffset + 3] !== 0x04
    ) {
      throw new Error(`zip_local_sig:${path}`)
    }
    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const bytes = buffer.subarray(dataStart, dataStart + compSize)
    if (crc32(bytes) !== checksum) {
      throw new Error(`zip_crc_mismatch:${path}`)
    }
    entries.push({ path, bytes: new Uint8Array(bytes), crc32: checksum })
  }

  return entries
}
