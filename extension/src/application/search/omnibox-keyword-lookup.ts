/**
 * Omnibox 全字符匹配入口：全量本机 Memory → keyword-conformance（omnibox 档）→ RecallResult 壳。
 * 与 Side Panel Recall / Hybrid / keyword-filter **完全剥离**；不调 LLM、不耗配额。
 */
import { memoryItemService } from '@/application/memory/memory-item-service'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import {
  rankMemoryItemsByKeywordConformance,
  type KeywordConformanceMatch
} from '@/core/search/keyword-conformance'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/** 分页拉全量本机条目（与 Vault 关键词检索同一口径）。 */
async function listAllLocalMemoryItems(): Promise<MemoryItem[]> {
  const pageSize = 500
  const collected: MemoryItem[] = []
  let offset = 0
  for (;;) {
    const page = await memoryItemService.list({
      limit: pageSize,
      offset,
      sort: 'newest'
    })
    collected.push(...page)
    if (page.length < pageSize) {
      break
    }
    offset += page.length
  }
  return collected
}

function toRecallMatch(match: KeywordConformanceMatch): RecallMatch {
  return {
    item: match.item,
    score: match.score,
    matchedFields: match.matchedFields
  }
}

function buildResultFromMatches(clue: string, matches: KeywordConformanceMatch[]): RecallResult {
  if (matches.length === 0) {
    return {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue,
      emptyKind: 'unconstrained'
    }
  }
  const ranked = matches.map(toRecallMatch)
  return {
    outcome: 'top_pick',
    topPick: ranked[0]!,
    alsoPossible: ranked.slice(1),
    totalRankedCount: ranked.length,
    clue
  }
}

/**
 * Omnibox 关键字快跳：全字符匹配入选 + omnibox 档排序。
 */
export async function lookupOmniboxByKeywordConformance(rawClue: string): Promise<RecallResult> {
  const clue = rawClue.trim()
  const startedAt = flowStart('Omnibox', '全字符匹配快跳')
  if (!clue) {
    flowOk('Omnibox', '全字符匹配快跳', startedAt, { hitCount: 0, empty: true })
    return {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: '',
      emptyKind: 'unconstrained'
    }
  }

  const items = await listAllLocalMemoryItems()
  const matches = rankMemoryItemsByKeywordConformance(items, clue, { profile: 'omnibox' })
  const result = buildResultFromMatches(clue, matches)
  flowOk('Omnibox', '全字符匹配快跳', startedAt, {
    candidateCount: items.length,
    hitCount: matches.length,
    outcome: result.outcome
  })
  return result
}
