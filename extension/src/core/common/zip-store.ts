/**
 * 纯 TS ZIP 写入（仅 store / 不压缩）。
 * 支持多文件、UTF-8 文件名、CRC32；零第三方依赖。
 * 写入预计算总长后用 Uint8Array + DataView 原地填（避免 number[] 每字节 8B 指针膨胀）。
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

/**
 * 组装 store 模式 ZIP（compression method = 0）。
 * 通用标志 bit11 = UTF-8 文件名。
 */
export function buildZipStore(entries: readonly ZipStoreEntry[]): Uint8Array {
  if (entries.length === 0) {
    throw new Error('zip_store_empty')
  }

  type Prepared = {
    nameBytes: Uint8Array
    data: Uint8Array
    checksum: number
    size: number
    localHeaderOffset: number
  }

  const prepared: Prepared[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.path)
    const data = entry.bytes
    const size = data.byteLength
    prepared.push({
      nameBytes,
      data,
      checksum: crc32(data),
      size,
      localHeaderOffset: offset
    })
    offset += 30 + nameBytes.length + size
  }

  const centralOffset = offset
  let centralSize = 0
  for (const p of prepared) {
    centralSize += 46 + p.nameBytes.length
  }
  const total = centralOffset + centralSize + 22
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)

  let cursor = 0
  const gpFlag = 0x0800 // UTF-8
  for (const p of prepared) {
    // Local file header
    view.setUint32(cursor, 0x04034b50, true)
    view.setUint16(cursor + 4, 20, true) // version needed
    view.setUint16(cursor + 6, gpFlag, true)
    view.setUint16(cursor + 8, 0, true) // method store
    view.setUint16(cursor + 10, 0, true) // modTime
    view.setUint16(cursor + 12, 0, true) // modDate
    view.setUint32(cursor + 14, p.checksum, true)
    view.setUint32(cursor + 18, p.size, true) // compressed
    view.setUint32(cursor + 22, p.size, true) // uncompressed
    view.setUint16(cursor + 26, p.nameBytes.length, true)
    view.setUint16(cursor + 28, 0, true) // extra length
    out.set(p.nameBytes, cursor + 30)
    out.set(p.data, cursor + 30 + p.nameBytes.length)
    cursor += 30 + p.nameBytes.length + p.size
  }

  for (const p of prepared) {
    view.setUint32(cursor, 0x02014b50, true)
    view.setUint16(cursor + 4, 20, true) // version made by
    view.setUint16(cursor + 6, 20, true) // version needed
    view.setUint16(cursor + 8, gpFlag, true)
    view.setUint16(cursor + 10, 0, true) // method
    view.setUint16(cursor + 12, 0, true)
    view.setUint16(cursor + 14, 0, true)
    view.setUint32(cursor + 16, p.checksum, true)
    view.setUint32(cursor + 20, p.size, true)
    view.setUint32(cursor + 24, p.size, true)
    view.setUint16(cursor + 28, p.nameBytes.length, true)
    view.setUint16(cursor + 30, 0, true) // extra
    view.setUint16(cursor + 32, 0, true) // comment
    view.setUint16(cursor + 34, 0, true) // disk start
    view.setUint16(cursor + 36, 0, true) // internal attr
    view.setUint32(cursor + 38, 0, true) // external attr
    view.setUint32(cursor + 42, p.localHeaderOffset, true)
    out.set(p.nameBytes, cursor + 46)
    cursor += 46 + p.nameBytes.length
  }

  // EOCD
  view.setUint32(cursor, 0x06054b50, true)
  view.setUint16(cursor + 4, 0, true)
  view.setUint16(cursor + 6, 0, true)
  view.setUint16(cursor + 8, entries.length, true)
  view.setUint16(cursor + 10, entries.length, true)
  view.setUint32(cursor + 12, centralSize, true)
  view.setUint32(cursor + 16, centralOffset, true)
  view.setUint16(cursor + 20, 0, true)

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
      // deflate 读写走异步路径 buildZipDeflateAsync / readZipStoreAsync；同步 API 保持 store-only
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

/** 拷到独立 ArrayBuffer，避免 SharedArrayBuffer 视图进不了 BlobPart。 */
function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([toArrayBufferView(bytes)])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([toArrayBufferView(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * 组装 deflate-raw 压缩 ZIP（method = 8；Chrome 103+ CompressionStream）。
 * 同步 `buildZipStore` 仍保持 store-only；导出/保全大文本可走本异步路径。
 */
export async function buildZipDeflateAsync(entries: readonly ZipStoreEntry[]): Promise<Uint8Array> {
  if (entries.length === 0) {
    throw new Error('zip_store_empty')
  }

  type Prepared = {
    nameBytes: Uint8Array
    data: Uint8Array
    compressed: Uint8Array
    checksum: number
    size: number
    compSize: number
    localHeaderOffset: number
  }

  const prepared: Prepared[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.path)
    const data = entry.bytes
    const compressed = await deflateRaw(data)
    const size = data.byteLength
    const compSize = compressed.byteLength
    prepared.push({
      nameBytes,
      data,
      compressed,
      checksum: crc32(data),
      size,
      compSize,
      localHeaderOffset: offset
    })
    offset += 30 + nameBytes.length + compSize
  }

  const centralOffset = offset
  let centralSize = 0
  for (const p of prepared) {
    centralSize += 46 + p.nameBytes.length
  }
  const total = centralOffset + centralSize + 22
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  const gpFlag = 0x0800
  let cursor = 0

  for (const p of prepared) {
    view.setUint32(cursor, 0x04034b50, true)
    view.setUint16(cursor + 4, 20, true)
    view.setUint16(cursor + 6, gpFlag, true)
    view.setUint16(cursor + 8, 8, true) // deflate
    view.setUint16(cursor + 10, 0, true)
    view.setUint16(cursor + 12, 0, true)
    view.setUint32(cursor + 14, p.checksum, true)
    view.setUint32(cursor + 18, p.compSize, true)
    view.setUint32(cursor + 22, p.size, true)
    view.setUint16(cursor + 26, p.nameBytes.length, true)
    view.setUint16(cursor + 28, 0, true)
    out.set(p.nameBytes, cursor + 30)
    out.set(p.compressed, cursor + 30 + p.nameBytes.length)
    cursor += 30 + p.nameBytes.length + p.compSize
  }

  for (const p of prepared) {
    view.setUint32(cursor, 0x02014b50, true)
    view.setUint16(cursor + 4, 20, true)
    view.setUint16(cursor + 6, 20, true)
    view.setUint16(cursor + 8, gpFlag, true)
    view.setUint16(cursor + 10, 8, true)
    view.setUint16(cursor + 12, 0, true)
    view.setUint16(cursor + 14, 0, true)
    view.setUint32(cursor + 16, p.checksum, true)
    view.setUint32(cursor + 20, p.compSize, true)
    view.setUint32(cursor + 24, p.size, true)
    view.setUint16(cursor + 28, p.nameBytes.length, true)
    view.setUint16(cursor + 30, 0, true)
    view.setUint16(cursor + 32, 0, true)
    view.setUint16(cursor + 34, 0, true)
    view.setUint16(cursor + 36, 0, true)
    view.setUint32(cursor + 38, 0, true)
    view.setUint32(cursor + 42, p.localHeaderOffset, true)
    out.set(p.nameBytes, cursor + 46)
    cursor += 46 + p.nameBytes.length
  }

  view.setUint32(cursor, 0x06054b50, true)
  view.setUint16(cursor + 4, 0, true)
  view.setUint16(cursor + 6, 0, true)
  view.setUint16(cursor + 8, entries.length, true)
  view.setUint16(cursor + 10, entries.length, true)
  view.setUint32(cursor + 12, centralSize, true)
  view.setUint32(cursor + 16, centralOffset, true)
  view.setUint16(cursor + 20, 0, true)

  return out
}

/** 异步读 ZIP：store (0) 与 deflate-raw (8) 均支持。 */
export async function readZipStoreAsync(buffer: Uint8Array): Promise<ZipStoreReadEntry[]> {
  if (buffer.byteLength < 22) {
    throw new Error('zip_too_small')
  }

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

    if (method !== 0 && method !== 8) {
      throw new Error(`zip_unsupported_method:${method}:${path}`)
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
    const raw = buffer.subarray(dataStart, dataStart + compSize)
    const bytes = method === 0 ? new Uint8Array(raw) : await inflateRaw(raw)
    if (crc32(bytes) !== checksum) {
      throw new Error(`zip_crc_mismatch:${path}`)
    }
    entries.push({ path, bytes, crc32: checksum })
  }

  return entries
}
