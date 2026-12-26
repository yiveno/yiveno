import { crc32, readZipStore, type ZipStoreReadEntry } from '@/core/common/zip-store'
import type { ImportSkippedEntry } from '@/core/import/import-candidate'
import {
  IMPORT_ZIP_MAX_COMPRESSION_RATIO,
  IMPORT_ZIP_MAX_ENTRIES,
  IMPORT_ZIP_MAX_UNCOMPRESSED_TOTAL
} from '@/core/import/import-limits'

export type ImportZipEntry = ZipStoreReadEntry & {
  /** central directory 记录的压缩大小（store 时等于未压缩大小）。 */
  compressedSize: number
}

/** 静默忽略的路径前缀/文件名（不计 skipped）。 */
function isZipNoisePath(path: string): boolean {
  const norm = path.replace(/\\/g, '/')
  if (norm.includes('__MACOSX/') || norm.endsWith('.DS_Store') || norm.includes('/.DS_Store')) {
    return true
  }
  return false
}

function hasPathTraversal(path: string): boolean {
  const norm = path.replace(/\\/g, '/')
  return norm.split('/').some(seg => seg === '..')
}

/**
 * deflate-raw 解压。
 * 必须 writer 与 reader 并行：扩展页 DecompressionStream 有背压，
 * 先 await write/close 再读 readable 会死锁（hang）。
 */
async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const chunk = new Uint8Array(compressed.byteLength)
  chunk.set(compressed)
  const stream = new DecompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()

  const writeDone = (async () => {
    await writer.write(chunk)
    await writer.close()
  })()

  const chunks: Uint8Array[] = []
  let total = 0
  const readDone = (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (value) {
        chunks.push(value)
        total += value.byteLength
      }
    }
  })()

  await Promise.all([writeDone, readDone])
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of chunks) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

/** 支持 store(0) 与 deflate(8)；与 readZipStore 语义对齐并扩展压缩条目。 */
async function readZipWithDeflateAsync(buffer: Uint8Array): Promise<ImportZipEntry[]> {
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
  const entries: ImportZipEntry[] = []
  let cursor = centralOffset
  const centralEnd = centralOffset + centralSize

  for (let n = 0; n < entryCount; n += 1) {
    if (cursor + 46 > centralEnd) {
      throw new Error('zip_central_truncated')
    }
    const method = view.getUint16(cursor + 10, true)
    const checksum = view.getUint32(cursor + 16, true)
    const compSize = view.getUint32(cursor + 20, true)
    const uncompSize = view.getUint32(cursor + 24, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)
    const nameBytes = buffer.subarray(cursor + 46, cursor + 46 + nameLen)
    const path = new TextDecoder('utf-8').decode(nameBytes)
    cursor += 46 + nameLen + extraLen + commentLen

    if (method !== 0 && method !== 8) {
      throw new Error(`zip_unsupported_method:${path}`)
    }
    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const compressed = buffer.subarray(dataStart, dataStart + compSize)
    let bytes: Uint8Array
    if (method === 0) {
      bytes = new Uint8Array(compressed)
    } else {
      bytes = await inflateDeflateRaw(compressed)
    }
    if (bytes.byteLength !== uncompSize && uncompSize > 0) {
      // 部分 ZIP 工具 uncompSize 为 0；有声明时不一致则仍采用解压结果
    }
    if (uncompSize > 0 && crc32(bytes) !== checksum) {
      throw new Error(`zip_crc_mismatch:${path}`)
    }
    entries.push({
      path,
      bytes,
      crc32: crc32(bytes),
      compressedSize: method === 0 ? bytes.byteLength : compSize
    })
  }
  return entries
}

/**
 * 读取 ZIP 条目（store + deflate）。
 * 契约对齐任务中的 readZipStoreAsync：仓内 zip-store 尚无异步版，此处为 import 专用实现。
 */
export async function readZipStoreAsync(buffer: Uint8Array): Promise<ImportZipEntry[]> {
  try {
    return readZipStore(buffer).map(entry => ({
      ...entry,
      compressedSize: entry.bytes.byteLength
    }))
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.startsWith('zip_not_store:') || msg.includes('zip_unsupported')) {
      return readZipWithDeflateAsync(buffer)
    }
    throw error
  }
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif'])

function extensionOf(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : ''
}

export function isNestedArchivePath(path: string): boolean {
  const ext = extensionOf(path)
  return ext === 'zip' || ext === 'gz' || ext === '7z' || ext === 'rar'
}

export function isAttachmentPath(path: string): boolean {
  const ext = extensionOf(path)
  if (IMAGE_EXT.has(ext)) {
    return true
  }
  return ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'mp3', 'mp4', 'mov'].includes(ext)
}

export type FilterZipEntriesResult = {
  entries: ImportZipEntry[]
  skipped: ImportSkippedEntry[]
}

/** 路径/条目数/解压总量/压缩比护栏；静默忽略 macOS 噪声路径。 */
export function filterZipEntriesWithLimits(
  rawEntries: readonly ImportZipEntry[],
  zipLabel: string
): FilterZipEntriesResult {
  const skipped: ImportSkippedEntry[] = []
  const entries: ImportZipEntry[] = []
  let uncompressedTotal = 0
  let seenEntries = 0

  for (const entry of rawEntries) {
    if (isZipNoisePath(entry.path)) {
      continue
    }
    seenEntries += 1
    if (seenEntries > IMPORT_ZIP_MAX_ENTRIES) {
      skipped.push({ path: entry.path, reason: 'too_large' })
      continue
    }
    if (hasPathTraversal(entry.path)) {
      skipped.push({ path: entry.path, reason: 'path_traversal' })
      continue
    }
    if (isNestedArchivePath(entry.path)) {
      skipped.push({ path: entry.path, reason: 'nested_archive' })
      continue
    }
    if (isAttachmentPath(entry.path)) {
      skipped.push({ path: entry.path, reason: 'attachment' })
      continue
    }
    const size = entry.bytes.byteLength
    if (isZipEntryOverCompressionRatio(size, entry.compressedSize)) {
      skipped.push({ path: entry.path, reason: 'too_large' })
      continue
    }
    if (uncompressedTotal + size > IMPORT_ZIP_MAX_UNCOMPRESSED_TOTAL) {
      skipped.push({ path: entry.path, reason: 'too_large' })
      continue
    }
    uncompressedTotal += size
    entries.push(entry)
  }

  if (entries.length === 0 && skipped.length === 0 && rawEntries.length > 0) {
    skipped.push({ path: zipLabel, reason: 'empty' })
  }

  return { entries, skipped }
}

function isZipEntryOverCompressionRatio(
  uncompressedBytes: number,
  compressedBytes: number
): boolean {
  if (compressedBytes <= 0) {
    return false
  }
  return uncompressedBytes / compressedBytes > IMPORT_ZIP_MAX_COMPRESSION_RATIO
}
