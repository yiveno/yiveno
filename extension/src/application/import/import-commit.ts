import { prependImportBatchRecord } from '@/application/import/import-batch-record'
import { computeImportItemContentHash } from '@/application/import/import-content-hash'
import {
  applyImportNoteToSelectedText,
  appendImportNoteEntry,
  mergeImportNoteOnDuplicate
} from '@/application/import/import-note'
import { mapImportCandidateToCreateInput } from '@/application/import/map-import-candidate'
import type { ImportFailureEntry, ImportReport } from '@/application/import/import-types'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import type { ImportCandidate } from '@/core/import/import-candidate'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { scheduleDebouncedExcerptCloudSync } from '@/infrastructure/sync/memory-cloud-sync-trigger'

import type { ImportBatchItemRecord } from '@/application/import/import-types'

const PROGRESS_EVERY_N = 50

async function yieldToEventLoop(): Promise<void> {
  await new Promise<void>(resolve => {
    setTimeout(resolve, 0)
  })
}

export type CommitImportMeta = {
  fileName: string
}

export type CommitImportDeps = {
  getOwnerId: () => Promise<string>
  createTextExcerpt: typeof memoryItemRepository.createTextExcerpt
  bumpVaultRevision: typeof bumpMemoryVaultRevision
  scheduleCloudSync: typeof scheduleDebouncedExcerptCloudSync
  scheduleEmbeddingMaintenance: typeof scheduleSilentMemoryEmbeddingMaintenance
  prependBatchRecord: typeof prependImportBatchRecord
  appendImportNoteEntry: typeof appendImportNoteEntry
  mergeImportNoteOnDuplicate: typeof mergeImportNoteOnDuplicate
}

const defaultDeps: CommitImportDeps = {
  getOwnerId: getCurrentOwnerId,
  createTextExcerpt: memoryItemRepository.createTextExcerpt.bind(memoryItemRepository),
  bumpVaultRevision: bumpMemoryVaultRevision,
  scheduleCloudSync: scheduleDebouncedExcerptCloudSync,
  scheduleEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenance,
  prependBatchRecord: prependImportBatchRecord,
  appendImportNoteEntry,
  mergeImportNoteOnDuplicate
}

/**
 * 确认导入：逐条落库，duplicate 计重复，单条失败继续；收尾 vault revision + 云同步 + embedding 维护。
 */
export async function commitImport(
  candidates: readonly ImportCandidate[],
  meta: CommitImportMeta,
  onProgress?: (done: number, total: number) => void,
  deps: CommitImportDeps = defaultDeps
): Promise<ImportReport> {
  const batchId = crypto.randomUUID()
  const importNowIso = new Date().toISOString()
  const ownerId = await deps.getOwnerId()
  const total = candidates.length
  let importedCount = 0
  let duplicateCount = 0
  let failedCount = 0
  let noteOverflowCount = 0
  let notesMergedCount = 0
  const failures: ImportFailureEntry[] = []
  const batchItems: ImportBatchItemRecord[] = []
  const batchNoteEntryIds: string[] = []

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!
    try {
      const noteSplit = applyImportNoteToSelectedText(candidate)
      noteOverflowCount += noteSplit.noteOverflowCount
      const input = mapImportCandidateToCreateInput(candidate, importNowIso, {
        selectedTextOverride: noteSplit.selectedText
      })
      const result = await deps.createTextExcerpt(input)
      const noteEntryIds: string[] = []

      if (result.duplicate) {
        duplicateCount += 1
        if (noteSplit.timelineBody) {
          const merged = await deps.mergeImportNoteOnDuplicate({
            item: result.item,
            noteBody: noteSplit.timelineBody,
            candidateCreatedAt: candidate.createdAt,
            importNowIso
          })
          if (merged.merged) {
            notesMergedCount += 1
            if (merged.noteEntryId) {
              noteEntryIds.push(merged.noteEntryId)
              batchNoteEntryIds.push(merged.noteEntryId)
            }
          }
        }
      } else {
        importedCount += 1
        if (noteSplit.timelineBody) {
          const noteEntryId = await deps.appendImportNoteEntry({
            ownerId: result.item.ownerId,
            memoryItemId: result.item.id,
            body: noteSplit.timelineBody,
            candidateCreatedAt: candidate.createdAt,
            importNowIso
          })
          if (noteEntryId) {
            noteEntryIds.push(noteEntryId)
            batchNoteEntryIds.push(noteEntryId)
          }
        }
        batchItems.push({
          id: result.item.id,
          contentHash: computeImportItemContentHash({
            text: noteSplit.selectedText,
            title: candidate.title,
            note: noteSplit.timelineBody
          }),
          ...(noteEntryIds.length > 0 ? { noteEntryIds } : {})
        })
      }
    } catch (error) {
      failedCount += 1
      if (failures.length < 20) {
        failures.push({
          path: candidate.originPath,
          reason: error instanceof Error ? error.message : 'import_commit_failed'
        })
      }
    }

    const done = index + 1
    if (onProgress && (done % PROGRESS_EVERY_N === 0 || done === total)) {
      onProgress(done, total)
    }
    if (done % PROGRESS_EVERY_N === 0) {
      await yieldToEventLoop()
    }
  }

  await deps.prependBatchRecord({
    batchId,
    ownerId,
    fileName: meta.fileName,
    importedAt: importNowIso,
    importedCount,
    duplicateCount,
    failedCount,
    noteEntryIds: batchNoteEntryIds,
    items: batchItems
  })

  await deps.bumpVaultRevision().catch(error => {
    logger.warn('Import', '库修订信号更新失败', {
      batchId,
      error: error instanceof Error ? error.message : String(error)
    })
  })
  deps.scheduleCloudSync()
  deps.scheduleEmbeddingMaintenance('file_import')

  logger.info('Import', '文件导入落库完成', {
    batchId,
    importedCount,
    duplicateCount,
    failedCount,
    noteOverflowCount,
    notesMergedCount,
    total
  })

  return {
    batchId,
    importedCount,
    duplicateCount,
    failedCount,
    failures,
    noteOverflowCount,
    notesMergedCount
  }
}
