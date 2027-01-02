import type {
  ImportFailureEntry,
  ImportPreviewResult,
  ImportReport
} from '@/application/import/import-types'
import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import type {
  ImportCandidate,
  ImportParseResult,
  ImportSkipReason,
  ImportSkippedEntry,
  LocalMemoryBackupImportParseErrorCode
} from '@/core/import/import-candidate'

/** 弹窗状态闭集（UI 与单测共用）。 */
export type ImportHighlightsPhase =
  'idle' | 'parsing' | 'preview' | 'importing' | 'done' | 'bookmark_html' | 'backup_error' | 'error'

type ImportFileReadError = {
  fileName: string
  message: string
}

export type ImportParseAccumulator = {
  candidates: ImportCandidate[]
  skipped: ImportSkippedEntry[]
  detectedFormats: string[]
  bookmarkHtmlTotal: number
  bookmarkHtmlFileNames: string[]
  fileReadErrors: ImportFileReadError[]
  /** 自家 Backup 原文（单文件命中时） */
  backupContent: string | null
  /** 退出保全 zip 原始字节（单文件命中保全 zip 时） */
  backupZipBytes: Uint8Array | null
  backupErrorCode: LocalMemoryBackupImportParseErrorCode | null
}

export function createEmptyParseAccumulator(): ImportParseAccumulator {
  return {
    candidates: [],
    skipped: [],
    detectedFormats: [],
    bookmarkHtmlTotal: 0,
    bookmarkHtmlFileNames: [],
    fileReadErrors: [],
    backupContent: null,
    backupZipBytes: null,
    backupErrorCode: null
  }
}

function pushDetectedFormat(acc: ImportParseAccumulator, format: string): void {
  const trimmed = format.trim()
  if (!trimmed) {
    return
  }
  if (!acc.detectedFormats.includes(trimmed)) {
    acc.detectedFormats.push(trimmed)
  }
}

export function applyParseResultToAccumulator(
  acc: ImportParseAccumulator,
  fileName: string,
  result: ImportParseResult
): ImportParseAccumulator {
  pushDetectedFormat(acc, result.detectedFormat)
  if (result.kind === 'bookmark_html') {
    acc.bookmarkHtmlFileNames.push(fileName)
    acc.bookmarkHtmlTotal += result.bookmarkCount ?? 0
    return acc
  }
  if (result.kind === 'local_memory_backup') {
    // 多文件时只保留首个 Backup；后续 Backup 记 skipped unsupported
    if (acc.backupContent == null && result.backupContent) {
      acc.backupContent = result.backupContent
      acc.backupZipBytes = result.backupZipBytes ?? null
    } else {
      acc.skipped.push({ path: fileName, reason: 'unsupported' })
    }
    return acc
  }
  if (result.kind === 'local_memory_backup_error') {
    if (acc.backupErrorCode == null && result.backupErrorCode) {
      acc.backupErrorCode = result.backupErrorCode
    } else {
      acc.skipped.push({ path: fileName, reason: 'parse_error' })
    }
    return acc
  }
  acc.candidates.push(...result.candidates)
  for (const entry of result.skipped) {
    acc.skipped.push(entry)
  }
  return acc
}

export type AfterFilesPhaseResolution =
  | { phase: 'bookmark_html'; bookmarkCount: number }
  | { phase: 'preview' }
  | { phase: 'backup_error'; errorCode: LocalMemoryBackupImportParseErrorCode }
  | { phase: 'error'; errorCode: 'all_files_unreadable' }

/**
 * 多文件解析后的下一态：Backup 错误明示；有候选/Backup → 预览；仅书签 HTML → 指引；全读失败 → 错误。
 */
export function resolvePhaseAfterFiles(
  acc: ImportParseAccumulator,
  fileCount: number
): AfterFilesPhaseResolution {
  if (acc.backupErrorCode != null && acc.backupContent == null && acc.candidates.length === 0) {
    return { phase: 'backup_error', errorCode: acc.backupErrorCode }
  }
  if (
    fileCount > 0 &&
    acc.fileReadErrors.length === fileCount &&
    acc.candidates.length === 0 &&
    acc.bookmarkHtmlTotal === 0 &&
    acc.skipped.length === 0 &&
    acc.backupContent == null
  ) {
    return { phase: 'error', errorCode: 'all_files_unreadable' }
  }
  if (acc.candidates.length === 0 && acc.backupContent == null && acc.bookmarkHtmlTotal > 0) {
    return { phase: 'bookmark_html', bookmarkCount: acc.bookmarkHtmlTotal }
  }
  return { phase: 'preview' }
}

const IMPORT_FORMAT_MESSAGE_KEYS: Record<string, MessageKey> = {
  plain_text: 'import_format_plain_text',
  local_memory_backup: 'import_format_local_memory_backup',
  binary: 'import_format_binary',
  markdown: 'import_format_markdown',
  json: 'import_format_json',
  csv: 'import_format_csv',
  html: 'import_format_html',
  zip: 'import_format_zip',
  bookmark_html: 'import_format_bookmark_html'
}

/** 识别格式枚举 → i18n 键；未知走 import_format_unknown。 */
export function importFormatMessageKey(format: string): MessageKey {
  return IMPORT_FORMAT_MESSAGE_KEYS[format] ?? 'import_format_unknown'
}

/**
 * 将检测到的格式枚举映射为用户可见标签（经 translate）。
 * 空列表 → 纯文本兜底标签。
 */
export function formatDetectedFormatsLabel(
  formats: readonly string[],
  translate: TranslateFn
): string {
  if (formats.length === 0) {
    return translate('import_format_plain_text')
  }
  return formats.map(format => translate(importFormatMessageKey(format))).join(', ')
}

export type SkippedReasonCounts = Partial<Record<ImportSkipReason, number>>

export function aggregateSkippedByReason(
  skipped: readonly ImportSkippedEntry[]
): SkippedReasonCounts {
  const counts: SkippedReasonCounts = {}
  for (const entry of skipped) {
    counts[entry.reason] = (counts[entry.reason] ?? 0) + 1
  }
  return counts
}

/** 预览抽样行：有标题用标题，否则正文首行截断。 */
export function formatImportPreviewSampleLine(
  sample: ImportPreviewResult['sampleNewEntries'][number],
  maxChars = 120
): string {
  const title = sample.title?.trim()
  if (title) {
    return title.length > maxChars ? `${title.slice(0, maxChars)}…` : title
  }
  const firstLine = sample.text.trim().split(/\r?\n/u)[0]?.trim() ?? ''
  if (!firstLine) {
    return '…'
  }
  return firstLine.length > maxChars ? `${firstLine.slice(0, maxChars)}…` : firstLine
}

export function canConfirmImportPreview(preview: ImportPreviewResult | null): boolean {
  return preview != null && preview.newCount > 0
}

/** 新增为 0 时禁用确认按钮的原因（全重复 / 全失败 / 混合）。 */
export type ImportPreviewZeroReason = 'all_duplicate' | 'all_failed' | 'duplicate_and_failed'

export type ImportPreviewSummary = {
  newCount: number
  vaultDuplicateCount: number
  withinBatchDuplicateCount: number
  parseFailureCount: number
  withinBatchAndFailureCount: number
  samples: string[]
  zeroNewReason: ImportPreviewZeroReason | null
}

/**
 * 汇总预览态判断信息：三数 + 前 5 条样本标题 + 新增为 0 原因。
 * 口径与 import-preview.ts（duplicateCount / withinBatchDuplicateCount）及 parseAccumulator 对齐。
 */
export function buildImportPreviewSummary(
  preview: ImportPreviewResult,
  acc: Pick<ImportParseAccumulator, 'fileReadErrors' | 'skipped'>
): ImportPreviewSummary {
  const newCount = preview.newCount
  const vaultDuplicateCount = preview.duplicateCount
  const withinBatchDuplicateCount = preview.withinBatchDuplicateCount
  const parseFailureCount =
    acc.fileReadErrors.length + acc.skipped.length + (preview.unrecognizedCount ?? 0)
  const withinBatchAndFailureCount = withinBatchDuplicateCount + parseFailureCount
  const samples = preview.sampleNewEntries
    .slice(0, 5)
    .map(sample => formatImportPreviewSampleLine(sample))

  let zeroNewReason: ImportPreviewZeroReason | null = null
  if (newCount === 0) {
    const hasDuplicates = vaultDuplicateCount + withinBatchDuplicateCount > 0
    const hasFailures = parseFailureCount > 0
    if (hasDuplicates && hasFailures) {
      zeroNewReason = 'duplicate_and_failed'
    } else if (hasDuplicates) {
      zeroNewReason = 'all_duplicate'
    } else {
      zeroNewReason = 'all_failed'
    }
  }

  return {
    newCount,
    vaultDuplicateCount,
    withinBatchDuplicateCount,
    parseFailureCount,
    withinBatchAndFailureCount,
    samples,
    zeroNewReason
  }
}

/**
 * 完成态失败摞：解析 skipped（empty / too_large 等）并入落库 report，
 * 失败>0 时计数入口与可展开明细必现；不静默丢空节/超长节。
 */
export function mergeImportReportWithParseSkipped(
  report: ImportReport,
  skipped: readonly ImportSkippedEntry[]
): ImportReport {
  if (skipped.length === 0) {
    return report
  }
  const parseFailures: ImportFailureEntry[] = skipped.map(entry => ({
    path: entry.path,
    reason: entry.reason
  }))
  return {
    ...report,
    failedCount: report.failedCount + skipped.length,
    failures: [...parseFailures, ...report.failures]
  }
}

/** macOS 文件面板：仅扩展名，勿混 MIME（UTI 过滤会丢扩展名项）。 */
export const IMPORT_HIGHLIGHTS_FILE_ACCEPT =
  '.zip,.md,.markdown,.txt,.csv,.json,.html,.htm' as const

/**
 * 导入弹窗舞台固定高度（选文件 / 拆箱 / 完成 / 封箱四态共用）。
 * 与 Modal CSS `--import-highlights-stage-height` 同源。
 *
 * 核算（AppModal size=md · 宽 520px · padding --space-md）：
 * - meta 占位 1.25rem + 列 gap --space-sm(0.75rem)
 * - 仪式顶/底栏各 --iur-chrome-min-h = 36px + 2×12px = 3.75rem → 7.5rem
 * - 舞台 aspect 480/256 × 内容宽≈488px ≈ 16.27rem
 * - 仪式描边 ≈ 0.125rem
 * → ≈ 25.9rem；取 26rem 保证顶栏+舞台+底栏三段全显、底栏不裁切。
 * 失败明细抽屉超出后由舞台内滚，不撑高弹窗。
 */
export const IMPORT_HIGHLIGHTS_STAGE_HEIGHT = '26rem' as const
