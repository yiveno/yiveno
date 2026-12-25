import type { ImportPreviewResult, ImportPreviewSample } from '@/application/import/import-types'
import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
import type { MemoryItem } from '@/core/memory/memory-item'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

function excerptDedupeKeyFromItem(item: MemoryItem): string | null {
  if (item.type !== 'text_excerpt' || item.deletedAt != null) {
    return null
  }
  return buildImportDedupeKey(item.payload.selectedText, item.payload.sourceUrl)
}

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
 * 导入预览：按批 A dedupeKey 口径统计新条/库内重复/批内重复；软删不计入库内重复。
 */
export async function previewImport(
  candidates: readonly ImportCandidate[],
  deps: PreviewImportDeps = defaultDeps
): Promise<ImportPreviewResult> {
  const active = await deps.listActiveTextExcerpts()
  const existingKeys = new Set<string>()
  for (const item of active) {
    const key = excerptDedupeKeyFromItem(item)
    if (key) {
      existingKeys.add(key)
    }
  }

  let duplicateCount = 0
  let withinBatchDuplicateCount = 0
  const seenInBatch = new Set<string>()
  const newEntries: ImportPreviewSample[] = []

  for (const candidate of candidates) {
    const key = candidate.dedupeKey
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
