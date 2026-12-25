import type { ImportPreviewResult } from '@/application/import/import-types'
import type {
  ImportCandidate,
  ImportParseResult,
  ImportSkipReason,
  ImportSkippedEntry
} from '@/core/import/import-candidate'

/** 弹窗状态闭集（UI 与单测共用）。 */
export type ImportHighlightsPhase =
  'idle' | 'parsing' | 'preview' | 'importing' | 'done' | 'bookmark_html' | 'error'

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
}

export function createEmptyParseAccumulator(): ImportParseAccumulator {
  return {
    candidates: [],
    skipped: [],
    detectedFormats: [],
    bookmarkHtmlTotal: 0,
    bookmarkHtmlFileNames: [],
    fileReadErrors: []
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
  acc.candidates.push(...result.candidates)
  for (const entry of result.skipped) {
    acc.skipped.push(entry)
  }
  return acc
}

export type AfterFilesPhaseResolution =
  | { phase: 'bookmark_html'; bookmarkCount: number }
  | { phase: 'preview' }
  | { phase: 'error'; errorCode: 'all_files_unreadable' }

/**
 * 多文件解析后的下一态：有划重点候选 → 预览；仅书签 HTML → 指引；全读失败 → 错误。
 */
export function resolvePhaseAfterFiles(
  acc: ImportParseAccumulator,
  fileCount: number
): AfterFilesPhaseResolution {
  if (
    fileCount > 0 &&
    acc.fileReadErrors.length === fileCount &&
    acc.candidates.length === 0 &&
    acc.bookmarkHtmlTotal === 0 &&
    acc.skipped.length === 0
  ) {
    return { phase: 'error', errorCode: 'all_files_unreadable' }
  }
  if (acc.candidates.length === 0 && acc.bookmarkHtmlTotal > 0) {
    return { phase: 'bookmark_html', bookmarkCount: acc.bookmarkHtmlTotal }
  }
  return { phase: 'preview' }
}

export function formatDetectedFormatsLabel(formats: readonly string[]): string {
  if (formats.length === 0) {
    return 'plain_text'
  }
  return formats.join(', ')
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

export const IMPORT_HIGHLIGHTS_FILE_ACCEPT =
  '.zip,.md,.markdown,.txt,.csv,.json,.html,text/plain,text/markdown,text/csv,application/json,text/html' as const
