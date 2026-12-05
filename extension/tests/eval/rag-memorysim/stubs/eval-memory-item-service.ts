/**
 * 内存 MemoryItemService stub：复刻 listForKeywordRecall 决策树（无 IDB）。
 * Vite alias 替换 @/application/memory/memory-item-service。
 */

import {
  RECALL_FALLBACK_SCAN_LIMIT,
  RECALL_SCAN_LIMIT
} from '@/application/recall/backends/recall-scan-limit'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildFilterClueFromParsed,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { filterMemoryItemsByKeyword } from '@/core/recall/keyword-filter'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { getEvalCorpus } from './eval-corpus-store'

function mergeExcerpts(items: MemoryItem[]): MemoryItem[] {
  const excerpts = getEvalCorpus()
    .filter(i => i.type === 'text_excerpt' && !i.deletedAt)
    .slice(0, RECALL_FALLBACK_SCAN_LIMIT)
  if (excerpts.length === 0) return items
  const excerptIds = new Set(excerpts.map(i => i.id))
  const trailing = items.filter(i => !excerptIds.has(i.id))
  return [...excerpts, ...trailing]
}

class EvalMemoryItemService {
  async countActive(): Promise<number> {
    return getEvalCorpus().filter(i => !i.deletedAt).length
  }

  async listForKeywordRecall(input: {
    rawClue: string
    parsed: ParsedRecallClue
    limit?: number
  }): Promise<{ items: MemoryItem[]; source: 'inverted' | 'scan' }> {
    const limit = input.limit ?? RECALL_SCAN_LIMIT
    const corpus = getEvalCorpus().filter(i => !i.deletedAt)

    if (shouldRecallByConstraintNeighborhood(input.parsed)) {
      const items = mergeExcerpts(corpus)
      return { items: items.slice(0, limit), source: 'scan' }
    }

    const filterClue = buildFilterClueFromParsed(input.parsed) || input.rawClue
    // 内存倒排近似：关键词过滤非空 → inverted；否则 scan fallback
    const keywordMatches = filterMemoryItemsByKeyword(corpus, filterClue, { limit })
    if (keywordMatches.length > 0) {
      const items = mergeExcerpts(keywordMatches.map(m => m.item))
      const probe = filterMemoryItemsByKeyword(items, filterClue, { limit: 1 })
      if (probe.length > 0) {
        return { items: items.slice(0, limit), source: 'inverted' }
      }
    }

    const items = mergeExcerpts(corpus)
    return { items: items.slice(0, RECALL_FALLBACK_SCAN_LIMIT), source: 'scan' }
  }

  async list(): Promise<MemoryItem[]> {
    return getEvalCorpus().filter(i => !i.deletedAt)
  }

  async getById(id: string): Promise<MemoryItem | null> {
    return getEvalCorpus().find(i => i.id === id) ?? null
  }
}

export const memoryItemService = new EvalMemoryItemService()
export { EvalMemoryItemService as MemoryItemService }
