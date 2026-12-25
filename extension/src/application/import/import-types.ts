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
}

export const IMPORT_BATCHES_STORAGE_KEY = 'yiveno:import_batches' as const

export const IMPORT_BATCH_RECORD_MAX = 5 as const
