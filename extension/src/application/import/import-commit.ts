import { prependImportBatchRecord } from '@/application/import/import-batch-record'
import { computeImportItemContentHash } from '@/application/import/import-content-hash'
import {
  applyImportNoteToSelectedText,
  appendImportNoteEntry,
  mergeImportNoteOnDuplicate
} from '@/application/import/import-note'
import { mapImportCandidateToCreateInput } from '@/application/import/map-import-candidate'
import type {
  ImportBatchItemRecord,
  ImportFailureEntry,
  ImportReport
} from '@/application/import/import-types'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import type { ImportCandidate } from '@/core/import/import-candidate'
import type { CreateTextExcerptInput } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  getCurrentOwnerId,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { scheduleDebouncedExcerptCloudSync } from '@/infrastructure/sync/memory-cloud-sync-trigger'

const LEGACY_PROGRESS_EVERY_N = 50
export const IMPORT_COMMIT_CHUNK_SIZE = 500

async function yieldToEventLoop(): Promise<void> {
  await new Promise<void>(resolve => {
    setTimeout(resolve, 0)
  })
}

export type CommitImportMeta = {
  fileName: string
  /** 可选取消信号；触发后停止后续分块，保留已入库条目并写批次记录以支持整批撤销 */
  signal?: AbortSignal | undefined
}

export type CommitImportDeps = {
  getOwnerId: () => Promise<string>
  createTextExcerpt: typeof memoryItemRepository.createTextExcerpt
  /** 批量入库路径（生产默认启用；旧单测仅注入 createTextExcerpt 时自动回退逐条路径） */
  createTextExcerptsBatch?: typeof memoryItemRepository.createTextExcerptsBatch
  loadActiveTextExcerptDedupeMap?: typeof memoryItemRepository.loadActiveTextExcerptDedupeMap
  applyBatchTextExcerptSideEffects?: typeof memoryItemRepository.applyBatchTextExcerptSideEffects
  getLocalProfileId?: () => Promise<string>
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
  createTextExcerptsBatch: memoryItemRepository.createTextExcerptsBatch.bind(memoryItemRepository),
  loadActiveTextExcerptDedupeMap:
    memoryItemRepository.loadActiveTextExcerptDedupeMap.bind(memoryItemRepository),
  applyBatchTextExcerptSideEffects:
    memoryItemRepository.applyBatchTextExcerptSideEffects.bind(memoryItemRepository),
  getLocalProfileId: async () => (await getOrCreateLocalProfile()).localProfileId,
  bumpVaultRevision: bumpMemoryVaultRevision,
  scheduleCloudSync: scheduleDebouncedExcerptCloudSync,
  scheduleEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenance,
  prependBatchRecord: prependImportBatchRecord,
  appendImportNoteEntry,
  mergeImportNoteOnDuplicate
}

function pushFailure(failures: ImportFailureEntry[], path: string, error: unknown): void {
  if (failures.length < 20) {
    failures.push({
      path,
      reason: error instanceof Error ? error.message : 'import_commit_failed'
    })
  }
}

/**
 * 确认导入：分块批量落库（500 条/块，单事务多 put + 批量去重），duplicate 计重复，单条失败继续；
 * 派生副作用（倒排索引 / Dreaming duplicate-group）延后收尾批量执行；
 * 支持 AbortSignal 取消（保留已入库部分并落批次记录供整批撤销）；
 * 收尾 vault revision + 云同步 + embedding 维护各一次。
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
  let cancelled = false
  const failures: ImportFailureEntry[] = []
  const batchItems: ImportBatchItemRecord[] = []
  const batchNoteEntryIds: string[] = []

  if (deps.createTextExcerptsBatch) {
    const dedupeMap = deps.loadActiveTextExcerptDedupeMap
      ? await deps.loadActiveTextExcerptDedupeMap(ownerId)
      : undefined
    const localProfileId = deps.getLocalProfileId ? await deps.getLocalProfileId() : undefined
    const createdItems: MemoryItem[] = []

    for (let chunkStart = 0; chunkStart < total; chunkStart += IMPORT_COMMIT_CHUNK_SIZE) {
      if (meta.signal?.aborted) {
        cancelled = true
        break
      }

      const chunkEnd = Math.min(chunkStart + IMPORT_COMMIT_CHUNK_SIZE, total)
      const prepared: Array<{
        candidate: ImportCandidate
        noteSplit: ReturnType<typeof applyImportNoteToSelectedText>
        input: CreateTextExcerptInput
      }> = []

      for (let index = chunkStart; index < chunkEnd; index += 1) {
        const candidate = candidates[index]!
        try {
          const noteSplit = applyImportNoteToSelectedText(candidate)
          noteOverflowCount += noteSplit.noteOverflowCount
          const input = mapImportCandidateToCreateInput(candidate, importNowIso, {
            selectedTextOverride: noteSplit.selectedText
          })
          prepared.push({ candidate, noteSplit, input })
        } catch (error) {
          failedCount += 1
          pushFailure(failures, candidate.originPath, error)
        }
      }

      if (prepared.length > 0) {
        const batchResults = await deps.createTextExcerptsBatch(
          prepared.map(entry => entry.input),
          {
            ownerId,
            ...(localProfileId !== undefined ? { localProfileId } : {}),
            ...(dedupeMap !== undefined ? { dedupeMap } : {}),
            deferSideEffects: true
          }
        )

        for (let index = 0; index < prepared.length; index += 1) {
          const { candidate, noteSplit } = prepared[index]!
          const result = batchResults[index]
          if (!result || !result.ok) {
            failedCount += 1
            pushFailure(
              failures,
              candidate.originPath,
              result ? result.error : 'import_commit_failed'
            )
            continue
          }

          try {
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
              createdItems.push(result.item)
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
            pushFailure(failures, candidate.originPath, error)
          }
        }
      }

      if (onProgress) {
        onProgress(chunkEnd, total)
      }
      if (chunkEnd < total) {
        await yieldToEventLoop()
      }
    }

    if (createdItems.length > 0 && deps.applyBatchTextExcerptSideEffects) {
      await deps.applyBatchTextExcerptSideEffects(ownerId, createdItems)
    }
  } else {
    for (let index = 0; index < candidates.length; index += 1) {
      if (meta.signal?.aborted) {
        cancelled = true
        break
      }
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
        pushFailure(failures, candidate.originPath, error)
      }

      const done = index + 1
      if (onProgress && (done % LEGACY_PROGRESS_EVERY_N === 0 || done === total)) {
        onProgress(done, total)
      }
      if (done % LEGACY_PROGRESS_EVERY_N === 0) {
        await yieldToEventLoop()
      }
    }
  }

  const hasPersistedChanges =
    batchItems.length > 0 ||
    batchNoteEntryIds.length > 0 ||
    importedCount > 0 ||
    notesMergedCount > 0

  if (!cancelled || hasPersistedChanges) {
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
  }

  logger.info('Import', cancelled ? '文件导入已取消（已保留已入库条目）' : '文件导入落库完成', {
    batchId,
    importedCount,
    duplicateCount,
    failedCount,
    noteOverflowCount,
    notesMergedCount,
    total,
    cancelled
  })

  return {
    batchId,
    importedCount,
    duplicateCount,
    failedCount,
    failures,
    noteOverflowCount,
    notesMergedCount,
    ...(cancelled ? { cancelled: true } : {})
  }
}
