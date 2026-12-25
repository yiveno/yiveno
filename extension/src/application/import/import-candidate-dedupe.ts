import type { ImportCandidate } from '@/core/import/import-candidate'
import { buildTextExcerptDedupeKey } from '@/core/memory/text-excerpt-dedupe-key'
import type { MemoryItem } from '@/core/memory/memory-item'

/** 导入候选 → 与 createTextExcerpt 一致的去重键（不用批 A dedupeKey 计数）。 */
export function buildImportCandidateDedupeKey(
  candidate: Pick<ImportCandidate, 'text' | 'sourceUrl' | 'sourceLabel'>
): string {
  return buildTextExcerptDedupeKey({
    selectedText: candidate.text,
    ...(candidate.sourceUrl ? { sourceUrl: candidate.sourceUrl } : {}),
    ...(candidate.sourceLabel ? { sourceLabel: candidate.sourceLabel } : {})
  })
}

export function buildTextExcerptItemDedupeKey(item: MemoryItem): string | null {
  if (item.type !== 'text_excerpt' || item.deletedAt != null) {
    return null
  }
  return buildTextExcerptDedupeKey(item.payload)
}
