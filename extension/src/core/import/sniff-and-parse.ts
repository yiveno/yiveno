import { decodeImportText } from '@/core/import/decode-import-text'
import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import { detectBookmarkHtml, parseGenericHtmlImport } from '@/core/import/html'
import type {
  ImportCandidate,
  ImportParseResult,
  ImportSkippedEntry
} from '@/core/import/import-candidate'
import { filterZipEntriesWithLimits, readZipStoreAsync } from '@/core/import/import-zip'
import {
  IMPORT_INPUT_MAX_BYTES,
  IMPORT_MAX_CANDIDATES,
  IMPORT_MAX_TEXT_CHARS
} from '@/core/import/import-limits'
import { parseMarkdownImport } from '@/core/import/markdown'
import {
  isZipMagic,
  looksBinary,
  sniffImportFormat,
  type SniffedFormat
} from '@/core/import/sniff-import-format'
import { parseCsvImport, parseJsonImport } from '@/core/import/tabular'
import {
  LocalMemoryBackupParseError,
  parseLocalMemoryBackup
} from '@/core/memory/parse-local-memory-export'
import {
  isLocalMemoryBackupContentTooLarge,
  looksLikeLocalMemoryBackup
} from '@/core/memory/sniff-local-memory-envelope'

export type ParseImportFileInput = {
  fileName: string
  bytes: Uint8Array
}

function extensionOfPath(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : ''
}

function pushCandidate(
  acc: {
    candidates: ImportCandidate[]
    skipped: ImportSkippedEntry[]
  },
  candidate: ImportCandidate | null,
  path: string,
  reason: ImportSkippedEntry['reason']
): void {
  if (acc.candidates.length >= IMPORT_MAX_CANDIDATES) {
    acc.skipped.push({ path, reason: 'too_large' })
    return
  }
  if (!candidate || !candidate.text.trim()) {
    acc.skipped.push({ path, reason: reason === 'parse_error' ? reason : 'empty' })
    return
  }
  if (candidate.text.length >= IMPORT_MAX_TEXT_CHARS) {
    acc.skipped.push({ path, reason: 'too_large' })
    return
  }
  acc.candidates.push(candidate)
}

function plainTextCandidate(text: string, originPath: string): ImportCandidate {
  const trimmed = text.trim()
  return {
    text: trimmed,
    tags: [],
    originPath,
    dedupeKey: buildImportDedupeKey(trimmed, undefined)
  }
}

function parseTextByFormat(
  format: SniffedFormat,
  text: string,
  originPath: string
):
  | { kind: 'bookmark_html'; bookmarkCount: number }
  | { kind: 'candidates'; candidates: ImportCandidate[]; skipped: ImportSkippedEntry[] } {
  if (format === 'html') {
    const bookmark = detectBookmarkHtml(text)
    if (bookmark) {
      return { kind: 'bookmark_html', bookmarkCount: bookmark.bookmarkCount }
    }
    const one = parseGenericHtmlImport(text, originPath)
    return { kind: 'candidates', candidates: one ? [one] : [], skipped: [] }
  }
  if (format === 'markdown') {
    const md = parseMarkdownImport(text, originPath)
    return { kind: 'candidates', candidates: md.candidates, skipped: md.skipped }
  }
  if (format === 'csv') {
    return { kind: 'candidates', candidates: parseCsvImport(text, originPath), skipped: [] }
  }
  if (format === 'json') {
    // 自家 Backup 由 parseImportFile 顶层分流；此处仅通用条目数组
    return { kind: 'candidates', candidates: parseJsonImport(text, originPath), skipped: [] }
  }
  const one = plainTextCandidate(text, originPath)
  return { kind: 'candidates', candidates: text.trim() ? [one] : [], skipped: [] }
}

function sniffEntryFormat(path: string, bytes: Uint8Array, text: string): SniffedFormat {
  const ext = extensionOfPath(path)
  if (ext === 'md' || ext === 'markdown') {
    return 'markdown'
  }
  if (ext === 'csv' || ext === 'tsv') {
    return 'csv'
  }
  if (ext === 'json') {
    return 'json'
  }
  if (ext === 'html' || ext === 'htm') {
    return 'html'
  }
  if (ext === 'txt') {
    return 'plain_text'
  }
  return sniffImportFormat(bytes, path, text)
}

async function parseZipBytes(fileName: string, bytes: Uint8Array): Promise<ImportParseResult> {
  let rawEntries
  try {
    rawEntries = await readZipStoreAsync(bytes)
  } catch {
    throw new Error('import_zip_unreadable')
  }
  if (rawEntries.length === 0) {
    throw new Error('import_zip_empty')
  }
  // 嗅探退出保全 zip（顶层含 backup.json 且为自家 Backup 信封）
  const backupEntry = rawEntries.find(entry => entry.path === 'backup.json')
  if (backupEntry && backupEntry.bytes.byteLength > 0 && !looksBinary(backupEntry.bytes)) {
    try {
      const backupText = decodeImportText(backupEntry.bytes)
      const backupResult = tryParseLocalMemoryBackupFile(backupText)
      if (backupResult) {
        return backupResult.kind === 'local_memory_backup'
          ? { ...backupResult, backupZipBytes: bytes }
          : backupResult
      }
    } catch {
      // 无法按 UTF-8 解码则按普通 zip 处理
    }
  }
  const { entries, skipped } = filterZipEntriesWithLimits(rawEntries, fileName)
  const candidates: ImportCandidate[] = []
  for (const entry of entries) {
    if (candidates.length >= IMPORT_MAX_CANDIDATES) {
      skipped.push({ path: entry.path, reason: 'too_large' })
      continue
    }
    if (entry.bytes.byteLength === 0) {
      skipped.push({ path: entry.path, reason: 'empty' })
      continue
    }
    if (looksBinary(entry.bytes)) {
      skipped.push({ path: entry.path, reason: 'binary' })
      continue
    }
    let text: string
    try {
      text = decodeImportText(entry.bytes)
    } catch {
      skipped.push({ path: entry.path, reason: 'parse_error' })
      continue
    }
    const format = sniffEntryFormat(entry.path, entry.bytes, text)
    const parsed = parseTextByFormat(format, text, entry.path)
    if (parsed.kind === 'bookmark_html') {
      skipped.push({ path: entry.path, reason: 'unsupported' })
      continue
    }
    skipped.push(...parsed.skipped)
    for (const c of parsed.candidates) {
      pushCandidate({ candidates, skipped }, c, c.originPath, 'parse_error')
    }
    // 已有结构性 skipped（如 md 超长段）时禁整文件回落冒充一条
    if (parsed.candidates.length === 0 && parsed.skipped.length === 0 && format !== 'json') {
      const fallback = plainTextCandidate(text, entry.path)
      pushCandidate({ candidates, skipped }, fallback, entry.path, 'empty')
    }
  }
  if (candidates.length === 0 && skipped.length === 0) {
    throw new Error('import_zip_empty')
  }
  return {
    kind: 'candidates',
    detectedFormat: 'zip',
    candidates,
    skipped
  }
}

/**
 * 通用导入解析入口：按内容嗅探，宽容产出候选；单条失败计入 skipped。
 */
export async function parseImportFile(input: ParseImportFileInput): Promise<ImportParseResult> {
  const { fileName, bytes } = input
  if (bytes.byteLength === 0) {
    throw new Error('import_empty_input')
  }
  if (bytes.byteLength > IMPORT_INPUT_MAX_BYTES) {
    return {
      kind: 'candidates',
      detectedFormat: 'binary',
      candidates: [],
      skipped: [{ path: fileName, reason: 'too_large' }]
    }
  }
  if (isZipMagic(bytes)) {
    return parseZipBytes(fileName, bytes)
  }
  if (looksBinary(bytes)) {
    return {
      kind: 'candidates',
      detectedFormat: 'binary',
      candidates: [],
      skipped: [{ path: fileName, reason: 'binary' }]
    }
  }
  const text = decodeImportText(bytes)
  const format = sniffImportFormat(bytes, fileName, text)

  // JSON：先嗅探自家 Backup 信封；命中走恢复语义，不命中再走通用条目数组
  if (format === 'json') {
    const backupResult = tryParseLocalMemoryBackupFile(text)
    if (backupResult) {
      return backupResult
    }
  }

  const parsed = parseTextByFormat(format, text, fileName)
  if (parsed.kind === 'bookmark_html') {
    return {
      kind: 'bookmark_html',
      detectedFormat: 'bookmark_html',
      candidates: [],
      skipped: [],
      bookmarkCount: parsed.bookmarkCount
    }
  }
  const skipped: ImportSkippedEntry[] = [...parsed.skipped]
  const candidates: ImportCandidate[] = []
  for (const c of parsed.candidates) {
    pushCandidate({ candidates, skipped }, c, c.originPath, 'parse_error')
  }
  // 已有结构性 skipped（如 md 超长段）时禁整文件回落冒充一条
  if (candidates.length === 0 && skipped.length === 0 && text.trim()) {
    const fallback = plainTextCandidate(text, fileName)
    pushCandidate({ candidates, skipped }, fallback, fileName, 'empty')
  }
  if (candidates.length === 0 && !text.trim()) {
    skipped.push({ path: fileName, reason: 'empty' })
  }
  return {
    kind: 'candidates',
    detectedFormat: format,
    candidates,
    skipped
  }
}

/**
 * 嗅探并解析自家 Backup。不命中返回 null（调用方走通用 JSON）。
 * 像备份但损坏 / 版本不支持 / 超限 → local_memory_backup_error（禁误导性 0 条）。
 */
function tryParseLocalMemoryBackupFile(text: string): ImportParseResult | null {
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch {
    return null
  }
  if (!looksLikeLocalMemoryBackup(raw)) {
    return null
  }

  if (isLocalMemoryBackupContentTooLarge(text)) {
    return {
      kind: 'local_memory_backup_error',
      detectedFormat: 'local_memory_backup',
      candidates: [],
      skipped: [],
      backupErrorCode: 'LOCAL_IMPORT_TOO_LARGE'
    }
  }

  try {
    const parsed = parseLocalMemoryBackup(text)
    if (
      parsed.items.length === 0 &&
      parsed.memoryNotes.length === 0 &&
      parsed.preferences.length === 0 &&
      parsed.bookmarkNoteAnnotations.length === 0 &&
      parsed.noteEntries.length === 0 &&
      parsed.portraitFacts.length === 0 &&
      parsed.portraitTombstones.length === 0
    ) {
      return {
        kind: 'local_memory_backup_error',
        detectedFormat: 'local_memory_backup',
        candidates: [],
        skipped: [],
        backupErrorCode: 'LOCAL_IMPORT_EMPTY'
      }
    }
    return {
      kind: 'local_memory_backup',
      detectedFormat: 'local_memory_backup',
      candidates: [],
      skipped: [],
      backupContent: text
    }
  } catch (error) {
    if (error instanceof LocalMemoryBackupParseError) {
      const code =
        error.errorCode === 'LOCAL_IMPORT_UNSUPPORTED_VERSION'
          ? 'LOCAL_IMPORT_UNSUPPORTED_VERSION'
          : 'LOCAL_IMPORT_INVALID_FORMAT'
      return {
        kind: 'local_memory_backup_error',
        detectedFormat: 'local_memory_backup',
        candidates: [],
        skipped: [],
        backupErrorCode: code
      }
    }
    return {
      kind: 'local_memory_backup_error',
      detectedFormat: 'local_memory_backup',
      candidates: [],
      skipped: [],
      backupErrorCode: 'LOCAL_IMPORT_INVALID_FORMAT'
    }
  }
}
