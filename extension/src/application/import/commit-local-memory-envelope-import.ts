/**
 * Vault 确认导入自家 Backup：merge/upsert 落库 + 写入可撤销批次。
 */
import { prependImportBatchRecord } from '@/application/import/import-batch-record'
import { computeImportItemContentHash } from '@/application/import/import-content-hash'
import type { ImportFailureEntry, ImportReport } from '@/application/import/import-types'
import {
  importLocalMemoryBackup,
  type LocalMemoryImportResult
} from '@/application/capture/import-local-memory-service'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import type { MemoryItem } from '@/core/memory/memory-item'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { scheduleDebouncedExcerptCloudSync } from '@/infrastructure/sync/memory-cloud-sync-trigger'

export type CommitLocalMemoryBackupMeta = {
  fileName: string
}

export type CommitLocalMemoryBackupDeps = {
  importBackup: (input: { content: string }) => Promise<LocalMemoryImportResult>
  getOwnerId: () => Promise<string>
  getById: (id: string) => Promise<MemoryItem | null>
  prependBatchRecord: typeof prependImportBatchRecord
  bumpVaultRevision: typeof bumpMemoryVaultRevision
  scheduleCloudSync: typeof scheduleDebouncedExcerptCloudSync
  scheduleEmbeddingMaintenance: typeof scheduleSilentMemoryEmbeddingMaintenance
}

const defaultDeps: CommitLocalMemoryBackupDeps = {
  importBackup: importLocalMemoryBackup,
  getOwnerId: getCurrentOwnerId,
  getById: id => memoryItemRepository.getById(id),
  prependBatchRecord: prependImportBatchRecord,
  bumpVaultRevision: bumpMemoryVaultRevision,
  scheduleCloudSync: scheduleDebouncedExcerptCloudSync,
  scheduleEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenance
}

function contentHashForItem(item: MemoryItem): string {
  if (item.type === 'text_excerpt') {
    return computeImportItemContentHash({
      text: item.payload.selectedText,
      title: item.clues.title,
      note: item.clues.note
    })
  }
  return computeImportItemContentHash({
    text: item.payload.url,
    title: item.payload.title,
    note: item.clues.note
  })
}

/**
 * 确认恢复 Backup：调用 importLocalMemoryBackup，并登记批次供撤销整批。
 */
export async function commitLocalMemoryBackupImport(
  content: string,
  meta: CommitLocalMemoryBackupMeta,
  deps: CommitLocalMemoryBackupDeps = defaultDeps
): Promise<ImportReport> {
  const result = await deps.importBackup({ content })
  const batchId = crypto.randomUUID()
  const ownerId = await deps.getOwnerId()
  const importNowIso = new Date().toISOString()
  const batchItems = []
  for (const id of result.restoredItemIds) {
    const item = await deps.getById(id)
    if (!item) {
      continue
    }
    batchItems.push({
      id,
      contentHash: contentHashForItem(item)
    })
  }

  const failures: ImportFailureEntry[] = []
  // skippedItems 含 schema 失败与 newer-wins 跳过；仪式失败摞用 skipped 明示
  const failedCount = result.skippedItems
  if (failedCount > 0) {
    failures.push({
      path: meta.fileName,
      reason: `skipped:${failedCount}`
    })
  }

  await deps.prependBatchRecord({
    batchId,
    ownerId,
    fileName: meta.fileName,
    importedAt: importNowIso,
    importedCount: result.restoredItems,
    duplicateCount: 0,
    failedCount,
    noteEntryIds: [],
    items: batchItems,
    source: 'local_memory_backup'
  })

  await deps.bumpVaultRevision().catch(() => {
    /* 修订信号失败不挡完成态 */
  })
  deps.scheduleCloudSync()
  deps.scheduleEmbeddingMaintenance('file_import')

  return {
    batchId,
    importedCount: result.restoredItems,
    duplicateCount: 0,
    failedCount,
    failures,
    noteOverflowCount: 0,
    notesMergedCount: result.restoredNotes
  }
}
