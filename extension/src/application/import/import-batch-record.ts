import {
  IMPORT_BATCH_RECORD_MAX,
  IMPORT_BATCHES_STORAGE_KEY,
  type ImportBatchRecord
} from '@/application/import/import-types'
import { z } from 'zod'

import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

const ImportBatchItemRecordSchema = z.object({
  id: z.string().min(1),
  contentHash: z.string().min(1),
  noteEntryIds: z.array(z.string().min(1)).optional()
})

const ImportBatchRecordSchema = z.object({
  batchId: z.string().min(1),
  ownerId: z.string().uuid(),
  fileName: z.string(),
  importedAt: z.string().min(1),
  importedCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  noteEntryIds: z.array(z.string().min(1)).default([]),
  items: z.array(ImportBatchItemRecordSchema),
  source: z.enum(['candidates', 'local_memory_backup']).optional()
})

const ImportBatchesStoreSchema = z.object({
  batches: z.array(ImportBatchRecordSchema)
})

export type ImportBatchesStore = z.infer<typeof ImportBatchesStoreSchema>

async function readStore(): Promise<ImportBatchesStore> {
  const data = await readChromeStorageLocal(IMPORT_BATCHES_STORAGE_KEY, ImportBatchesStoreSchema)
  return data ?? { batches: [] }
}

/** 写入批次记录（只保留最近 IMPORT_BATCH_RECORD_MAX 批）。 */
export async function prependImportBatchRecord(record: ImportBatchRecord): Promise<void> {
  const store = await readStore()
  const next: ImportBatchesStore = {
    batches: [record, ...store.batches].slice(0, IMPORT_BATCH_RECORD_MAX)
  }
  await writeChromeStorageLocal(IMPORT_BATCHES_STORAGE_KEY, next)
}

export async function findImportBatchRecord(batchId: string): Promise<ImportBatchRecord | null> {
  const store = await readStore()
  return store.batches.find(b => b.batchId === batchId) ?? null
}

export async function removeImportBatchRecord(batchId: string): Promise<void> {
  const store = await readStore()
  const next = store.batches.filter(b => b.batchId !== batchId)
  if (next.length === store.batches.length) {
    return
  }
  await writeChromeStorageLocal(IMPORT_BATCHES_STORAGE_KEY, { batches: next })
}

/** 账号切换：清空导入批次元数据。 */
export async function clearImportBatchesStorage(): Promise<void> {
  await removeChromeStorageLocal(IMPORT_BATCHES_STORAGE_KEY)
}

/** 测试用：读全量批次存储。 */
export async function readImportBatchesStoreForTests(): Promise<ImportBatchesStore> {
  return readStore()
}
