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

export type ImportParseResultKind =
  'candidates' | 'bookmark_html' | 'local_memory_backup' | 'local_memory_backup_error'

/** 自家 Backup 信封解析失败码（含整包超限）。 */
export type LocalMemoryBackupImportParseErrorCode =
  | 'LOCAL_IMPORT_INVALID_FORMAT'
  | 'LOCAL_IMPORT_UNSUPPORTED_VERSION'
  | 'LOCAL_IMPORT_EMPTY'
  | 'LOCAL_IMPORT_TOO_LARGE'

export type ImportParseResult = {
  kind: ImportParseResultKind
  /** 嗅探得到的格式标签（便于 UI 提示） */
  detectedFormat: string
  candidates: ImportCandidate[]
  skipped: ImportSkippedEntry[]
  /** 仅 kind=bookmark_html 时 */
  bookmarkCount?: number | undefined
  /** 仅 kind=local_memory_backup：原始 JSON 文本，确认后走 merge/upsert */
  backupContent?: string | undefined
  /** 仅 kind=local_memory_backup 且来源为退出保全 zip：原始 zip 字节，确认后恢复媒体 */
  backupZipBytes?: Uint8Array | undefined
  /** 仅 kind=local_memory_backup_error */
  backupErrorCode?: LocalMemoryBackupImportParseErrorCode | undefined
}
