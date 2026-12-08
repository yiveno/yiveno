/**
 * 内存 MemoryItemService stub：复刻 listForKeywordRecall 决策树（无 IDB）。
 * Vite alias 替换 @/application/memory/memory-item-service。
 *
 * AG-OPT-03：倒排基项全保留再补摘录；约束邻域按 type 保底配额；探针在最终切片后执行。
 */

import {
  RECALL_FALLBACK_SCAN_LIMIT,
  RECALL_SCAN_LIMIT
} from '@/application/recall/backends/recall-scan-limit'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildFilterClueFromParsed,
  pickPostingLookupTokensFromParsed,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import {
  filterItemsByPostingLookupTokens,
  pickPostingLookupTokens
} from '@/core/recall/extract-document-index-tokens'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { KEYWORD_INDEX_CANDIDATE_ID_CAP } from '@/infrastructure/indexeddb/constants'
import { getEvalCorpus } from './eval-corpus-store'

/** 基项全保留，再补摘录至 limit（不挤掉倒排书签）。 */
function mergeExcerptsAfterBase(baseItems: MemoryItem[], limit: number): MemoryItem[] {
  const excerpts = getEvalCorpus()
    .filter(i => i.type === 'text_excerpt' && !i.deletedAt)
    .slice(0, RECALL_FALLBACK_SCAN_LIMIT)
  if (excerpts.length === 0) return baseItems
  const seen = new Set(baseItems.map(i => i.id))
  const merged = [...baseItems]
  for (const excerpt of excerpts) {
    if (merged.length >= limit) break
    if (seen.has(excerpt.id)) continue
    merged.push(excerpt)
    seen.add(excerpt.id)
  }
  return merged
}

/** 约束邻域：书签保底半配额，空余回填摘录。 */
function listConstraintNeighborhood(limit: number): MemoryItem[] {
  const corpus = getEvalCorpus().filter(i => !i.deletedAt)
  const bookmarks = corpus.filter(i => i.type === 'bookmark').slice(0, Math.floor(limit / 2))
  const excerptLimit = Math.max(0, limit - bookmarks.length)
  const excerpts = corpus.filter(i => i.type === 'text_excerpt').slice(0, excerptLimit)
  if (bookmarks.length + excerpts.length < limit) {
    const seen = new Set(bookmarks.map(i => i.id))
    const extras = corpus
      .filter(i => i.type === 'bookmark' && !seen.has(i.id))
      .slice(0, limit - bookmarks.length - excerpts.length)
    return [...bookmarks, ...extras, ...excerpts].slice(0, limit)
  }
  return [...bookmarks, ...excerpts].slice(0, limit)
}

class EvalMemoryItemService {
  async countActive(): Promise<number> {
    return getEvalCorpus().filter(i => !i.deletedAt).length
  }

  /** 空库门禁探活：与生产 hasAnyActive 同语义。 */
  async hasAnyActive(): Promise<boolean> {
    return getEvalCorpus().some(i => !i.deletedAt)
  }

  async listForKeywordRecall(input: {
    rawClue: string
    parsed: ParsedRecallClue
    limit?: number
  }): Promise<{ items: MemoryItem[]; source: 'inverted' | 'scan' }> {
    const limit = input.limit ?? RECALL_SCAN_LIMIT
    const corpus = getEvalCorpus().filter(i => !i.deletedAt)

    if (shouldRecallByConstraintNeighborhood(input.parsed)) {
      return { items: listConstraintNeighborhood(limit), source: 'scan' }
    }

    // Batch 3B：content posting 有命中才并入 objectType；否则 scan
    const filterClue = buildFilterClueFromParsed(input.parsed) || input.rawClue
    const cap = Math.min(limit, KEYWORD_INDEX_CANDIDATE_ID_CAP)
    const contentBase = filterItemsByPostingLookupTokens(
      corpus,
      pickPostingLookupTokens(filterClue),
      cap
    )
    if (contentBase.length > 0) {
      const expanded = filterItemsByPostingLookupTokens(
        corpus,
        pickPostingLookupTokensFromParsed(input.parsed),
        cap
      )
      const base = expanded.length > 0 ? expanded : contentBase
      return { items: mergeExcerptsAfterBase(base, limit), source: 'inverted' }
    }

    const items = mergeExcerptsAfterBase(corpus, RECALL_FALLBACK_SCAN_LIMIT)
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
