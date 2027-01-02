import {
  findImportBatchRecord,
  removeImportBatchRecord
} from '@/application/import/import-batch-record'
import { memoryItemMatchesImportContentHash } from '@/application/import/import-content-hash'
import type { ImportUndoResult } from '@/application/import/import-types'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import { deleteNoteEntry } from '@/application/memory/note-timeline-service'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE } from '@/infrastructure/indexeddb/constants'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { scheduleDebouncedExcerptCloudSync } from '@/infrastructure/sync/memory-cloud-sync-trigger'

type UndoMemoryItem = NonNullable<Awaited<ReturnType<typeof memoryItemRepository.getById>>>

export type UndoImportBatchDeps = {
  getOwnerId: () => Promise<string>
  findBatch: typeof findImportBatchRecord
  removeBatch: typeof removeImportBatchRecord
  getById: typeof memoryItemRepository.getById
  getManyByIds?: typeof memoryItemRepository.getManyByIds
  softDelete: typeof memoryItemRepository.softDelete
  softDeleteMany?: typeof memoryItemRepository.softDeleteMany
  deleteNoteEntry: typeof deleteNoteEntry
  bumpVaultRevision: typeof bumpMemoryVaultRevision
  scheduleCloudSync: typeof scheduleDebouncedExcerptCloudSync
  scheduleEmbeddingMaintenance: typeof scheduleSilentMemoryEmbeddingMaintenance
}

const defaultDeps: UndoImportBatchDeps = {
  getOwnerId: getCurrentOwnerId,
  findBatch: findImportBatchRecord,
  removeBatch: removeImportBatchRecord,
  getById: memoryItemRepository.getById.bind(memoryItemRepository),
  getManyByIds: memoryItemRepository.getManyByIds.bind(memoryItemRepository),
  softDelete: memoryItemRepository.softDelete.bind(memoryItemRepository),
  softDeleteMany: memoryItemRepository.softDeleteMany.bind(memoryItemRepository),
  deleteNoteEntry,
  bumpVaultRevision: bumpMemoryVaultRevision,
  scheduleCloudSync: scheduleDebouncedExcerptCloudSync,
  scheduleEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenance
}

const ownerMismatchResult = (): ImportUndoResult => ({
  deletedCount: 0,
  retainedEditedCount: 0,
  missingCount: 0,
  ownerMismatch: true
})

/**
 * 撤销导入批次：分块批量读取与软删（对齐 softDeleteMany，大批量自动延后重建倒排）；
 * 未改动的条目软删；用户已改正文/标题/批注的保留；本批时间轴节点墓碑。
 */
export async function undoImportBatch(
  batchId: string,
  deps: UndoImportBatchDeps = defaultDeps,
  onProgress?: (done: number, total: number) => void
): Promise<ImportUndoResult> {
  const batch = await deps.findBatch(batchId)
  if (!batch) {
    return { deletedCount: 0, retainedEditedCount: 0, missingCount: 0, ownerMismatch: false }
  }

  const currentOwnerId = await deps.getOwnerId()
  if (batch.ownerId !== currentOwnerId) {
    logger.warn('Import', '撤销拒绝：批次 owner 与当前 owner 不一致', { batchId })
    return ownerMismatchResult()
  }

  const tombstonedNotes = new Set<string>()
  for (const noteId of batch.noteEntryIds) {
    const tomb = await deps.deleteNoteEntry({ ownerId: currentOwnerId, id: noteId })
    if (tomb) {
      tombstonedNotes.add(noteId)
    }
  }

  let deletedCount = 0
  let retainedEditedCount = 0
  let missingCount = 0

  const isBackupBatch = batch.source === 'local_memory_backup'
  const total = batch.items.length
  const chunkSize = MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE
  onProgress?.(0, total)

  let processed = 0
  for (let offset = 0; offset < total; offset += chunkSize) {
    const chunk = batch.items.slice(offset, offset + chunkSize)
    const itemMap = new Map<string, UndoMemoryItem>()
    if (deps.getManyByIds) {
      const found = await deps.getManyByIds(
        chunk.map(entry => entry.id),
        currentOwnerId,
        { includeDeleted: true }
      )
      for (const item of found) {
        itemMap.set(item.id, item)
      }
    } else {
      for (const entry of chunk) {
        const item = await deps.getById(entry.id)
        if (item) {
          itemMap.set(entry.id, item)
        }
      }
    }

    const toDeleteIds: string[] = []
    for (const entry of chunk) {
      const item = itemMap.get(entry.id)
      if (!item || item.deletedAt != null) {
        missingCount += 1
        continue
      }
      // Backup 恢复批：按 id 软删（含书签）；普通导入仍只撤未改动的 text_excerpt
      if (!isBackupBatch) {
        if (item.type !== 'text_excerpt') {
          retainedEditedCount += 1
          continue
        }
        if (!memoryItemMatchesImportContentHash(item, entry.contentHash)) {
          retainedEditedCount += 1
          continue
        }
      } else if (
        item.type === 'text_excerpt' &&
        !memoryItemMatchesImportContentHash(item, entry.contentHash)
      ) {
        // Backup 批内摘录若用户已改正文/标题/批注则保留
        retainedEditedCount += 1
        continue
      }
      toDeleteIds.push(entry.id)
    }

    if (toDeleteIds.length > 0) {
      if (deps.softDeleteMany) {
        const batchResult = await deps.softDeleteMany(toDeleteIds, {
          ownerId: currentOwnerId,
          chunkSize,
          totalCountHint: total,
          writeBookmarkTombstones: isBackupBatch,
          deleteRegionPreviews: true
        })
        deletedCount += batchResult.deletedIds.length
        missingCount += batchResult.notFoundIds.length
        if (batchResult.failedIds.length > 0) {
          logger.warn('Import', '撤销导入批次部分条目软删失败', {
            batchId,
            failedCount: batchResult.failedIds.length,
            sampleFailedIds: batchResult.failedIds.slice(0, 5)
          })
        }
      } else {
        for (const id of toDeleteIds) {
          const deleted = await deps.softDelete(id)
          if (deleted) {
            deletedCount += 1
          } else {
            missingCount += 1
          }
        }
      }
    }

    processed += chunk.length
    onProgress?.(processed, total)
  }

  await deps.removeBatch(batchId)

  await deps.bumpVaultRevision().catch(error => {
    logger.warn('Import', '撤销后库修订信号更新失败', {
      batchId,
      error: error instanceof Error ? error.message : String(error)
    })
  })
  deps.scheduleCloudSync()
  deps.scheduleEmbeddingMaintenance('file_import_undo')

  logger.info('Import', '导入批次撤销完成', {
    batchId,
    deletedCount,
    retainedEditedCount,
    missingCount,
    noteEntriesTombstoned: tombstonedNotes.size
  })

  return { deletedCount, retainedEditedCount, missingCount, ownerMismatch: false }
}
