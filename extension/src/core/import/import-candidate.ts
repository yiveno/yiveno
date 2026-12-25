/** 通用文件导入：单条跳过原因（永不整批因单条拒绝）。 */
export type ImportSkipReason =
  | 'binary'
  | 'empty'
  | 'too_large'
  | 'unsupported'
  | 'parse_error'
  | 'path_traversal'
  | 'nested_archive'
  | 'attachment'

export type ImportSkippedEntry = {
  path: string
  reason: ImportSkipReason
}

/** 解析产出的入库前候选（非 MemoryItem；UI/应用层再映射）。 */
export type ImportCandidate = {
  title?: string | undefined
  /** 必填非空正文 */
  text: string
  sourceUrl?: string | undefined
  sourceLabel?: string | undefined
  note?: string | undefined
  tags: string[]
  createdAt?: string | undefined
  originPath: string
  dedupeKey: string
}

export type ImportParseResultKind = 'candidates' | 'bookmark_html'

export type ImportParseResult = {
  kind: ImportParseResultKind
  /** 嗅探得到的格式标签（便于 UI 提示） */
  detectedFormat: string
  candidates: ImportCandidate[]
  skipped: ImportSkippedEntry[]
  /** 仅 kind=bookmark_html 时 */
  bookmarkCount?: number | undefined
}
