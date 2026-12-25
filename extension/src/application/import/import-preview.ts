import {
  buildImportCandidateDedupeKey,
  buildTextExcerptItemDedupeKey
} from '@/application/import/import-candidate-dedupe'
import type { ImportPreviewResult, ImportPreviewSample } from '@/application/import/import-types'
import type { ImportCandidate } from '@/core/import/import-candidate'
import type { MemoryItem } from '@/core/memory/memory-item'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

function toPreviewSample(candidate: ImportCandidate): ImportPreviewSample {
  return {
    ...(candidate.title ? { title: candidate.title } : {}),
    text: candidate.text,
    ...(candidate.sourceUrl ? { sourceUrl: candidate.sourceUrl } : {}),
    originPath: candidate.originPath
  }
}

export type PreviewImportDeps = {
  listActiveTextExcerpts: () => Promise<MemoryItem[]>
}

const defaultDeps: PreviewImportDeps = {
  listActiveTextExcerpts: () => memoryItemRepository.listAllActiveByOwner({ type: 'text_excerpt' })
}

/**
 * 导入预览：与 createTextExcerpt 同口径去重键；软删不计入库内重复。
 */
export async function previewImport(
  candidates: readonly ImportCandidate[],
  deps: PreviewImportDeps = defaultDeps
): Promise<ImportPreviewResult> {
  const active = await deps.listActiveTextExcerpts()
  const existingKeys = new Set<string>()
  for (const item of active) {
    const key = buildTextExcerptItemDedupeKey(item)
    if (key) {
      existingKeys.add(key)
    }
  }

  let duplicateCount = 0
  let withinBatchDuplicateCount = 0
  const seenInBatch = new Set<string>()
  const newEntries: ImportPreviewSample[] = []

  for (const candidate of candidates) {
    const key = buildImportCandidateDedupeKey(candidate)
    if (seenInBatch.has(key)) {
      withinBatchDuplicateCount += 1
      continue
    }
    seenInBatch.add(key)
    if (existingKeys.has(key)) {
      duplicateCount += 1
      continue
    }
    newEntries.push(toPreviewSample(candidate))
  }

  return {
    newCount: newEntries.length,
    duplicateCount,
    withinBatchDuplicateCount,
    sampleNewEntries: newEntries.slice(0, 5)
  }
}
