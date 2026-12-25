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
}

export type ImportUndoResult = {
  deletedCount: number
  retainedEditedCount: number
  missingCount: number
}

export type ImportBatchItemRecord = {
  id: string
  contentHash: string
}

export type ImportBatchRecord = {
  batchId: string
  fileName: string
  importedAt: string
  importedCount: number
  duplicateCount: number
  failedCount: number
  items: ImportBatchItemRecord[]
}

export const IMPORT_BATCHES_STORAGE_KEY = 'yiveno:import_batches' as const

export const IMPORT_BATCH_RECORD_MAX = 5 as const
