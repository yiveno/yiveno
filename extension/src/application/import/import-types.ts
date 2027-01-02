import type { ImportCandidate } from '@/core/import/import-candidate'

export type ImportPreviewSample = Pick<
  ImportCandidate,
  'title' | 'text' | 'sourceUrl' | 'originPath'
>

export type ImportPreviewResult = {
  newCount: number
  duplicateCount: number
  withinBatchDuplicateCount: number
  sampleNewEntries: ImportPreviewSample[]
  /** 自家 Backup：schema 失败条数（无法识别）；普通导入缺省 0 */
  unrecognizedCount?: number
}

export type ImportFailureEntry = {
  path: string
  reason: string
}

export type ImportReport = {
  batchId: string
  importedCount: number
  duplicateCount: number
  failedCount: number
  failures: ImportFailureEntry[]
  noteOverflowCount: number
  notesMergedCount: number
  /** 用户在导入过程中主动取消；已入库部分保留并可整批撤销 */
  cancelled?: boolean | undefined
  /** 仅保全 zip 恢复：侧车 manifest / media-index 损坏，图片未能恢复 */
  backupSidecarCorrupt?: boolean | undefined
  /** 仅保全 zip 恢复：未能恢复的图片张数 */
  backupImageFailureCount?: number | undefined
}

export type ImportUndoResult = {
  deletedCount: number
  retainedEditedCount: number
  missingCount: number
  /** 批次 owner 与当前 owner 不一致时拒绝撤销 */
  ownerMismatch: boolean
}

export type ImportBatchItemRecord = {
  id: string
  contentHash: string
  noteEntryIds?: string[] | undefined
}

export type ImportBatchSource = 'candidates' | 'local_memory_backup'

export type ImportBatchRecord = {
  batchId: string
  ownerId: string
  fileName: string
  importedAt: string
  importedCount: number
  duplicateCount: number
  failedCount: number
  /** 本批写入的时间轴节点（含合并进既有条目的），撤销时墓碑 */
  noteEntryIds: string[]
  items: ImportBatchItemRecord[]
  /** 缺省 candidates；Backup 恢复批撤销时按 id 软删（含书签） */
  source?: ImportBatchSource | undefined
}

export const IMPORT_BATCHES_STORAGE_KEY = 'yiveno:import_batches' as const

export const IMPORT_BATCH_RECORD_MAX = 5 as const
