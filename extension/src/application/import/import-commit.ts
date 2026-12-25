import { prependImportBatchRecord } from '@/application/import/import-batch-record'
import { computeImportItemContentHash } from '@/application/import/import-content-hash'
import { mapImportCandidateToCreateInput } from '@/application/import/map-import-candidate'
import type { ImportFailureEntry, ImportReport } from '@/application/import/import-types'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import type { ImportCandidate } from '@/core/import/import-candidate'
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
  createTextExcerpt: typeof memoryItemRepository.createTextExcerpt
  bumpVaultRevision: typeof bumpMemoryVaultRevision
  scheduleCloudSync: typeof scheduleDebouncedExcerptCloudSync
  scheduleEmbeddingMaintenance: typeof scheduleSilentMemoryEmbeddingMaintenance
  prependBatchRecord: typeof prependImportBatchRecord
}

const defaultDeps: CommitImportDeps = {
  createTextExcerpt: memoryItemRepository.createTextExcerpt.bind(memoryItemRepository),
  bumpVaultRevision: bumpMemoryVaultRevision,
  scheduleCloudSync: scheduleDebouncedExcerptCloudSync,
  scheduleEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenance,
  prependBatchRecord: prependImportBatchRecord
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
  const total = candidates.length
  let importedCount = 0
  let duplicateCount = 0
  let failedCount = 0
  const failures: ImportFailureEntry[] = []
  const batchItems: ImportBatchItemRecord[] = []

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!
    try {
      const input = mapImportCandidateToCreateInput(candidate, importNowIso)
      const result = await deps.createTextExcerpt(input)
      if (result.duplicate) {
        duplicateCount += 1
      } else {
        importedCount += 1
        batchItems.push({
          id: result.item.id,
          contentHash: computeImportItemContentHash({
            text: candidate.text,
            title: candidate.title,
            note: candidate.note
          })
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
    fileName: meta.fileName,
    importedAt: importNowIso,
    importedCount,
    duplicateCount,
    failedCount,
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
    total
  })

  return {
    batchId,
    importedCount,
    duplicateCount,
    failedCount,
    failures
  }
}
