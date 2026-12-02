import type { MemoryItem } from '@/core/memory/memory-item'
import { filterMemoryItemsByKeyword } from '@/core/recall/keyword-filter'
import { buildFilterClueFromParsed } from '@/core/recall/orchestrate-keyword-recall'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { RecallMatch } from '@/core/recall/recall-result'

/**
 * Omnibox / Vault 共用的本机关键词打分。
 * 规则 parse → filterClue → `filterMemoryItemsByKeyword`（`behaviorProfile: 'omnibox'`）。
 * **禁止**另写一套权重；**禁止**挂线索 LLM。
 */
export function parseOmniboxLocalKeywordClue(rawClue: string): ParsedRecallClue {
  return parseRecallClue(rawClue.trim())
}

/**
 * 对候选全集打分并排序（返回全部 ≥minScore 命中；调用方自行分页）。
 * Vault 全局检索与 Omnibox 本机档共用本函数，避免复制打分逻辑。
 */
export function rankMemoryItemsForOmniboxLocalKeyword(
  items: readonly MemoryItem[],
  rawClue: string,
  parsed?: ParsedRecallClue
): RecallMatch[] {
  const clue = rawClue.trim()
  if (!clue || items.length === 0) {
    return []
  }
  const effectiveParsed = parsed ?? parseOmniboxLocalKeywordClue(clue)
  const filterClue = buildFilterClueFromParsed(effectiveParsed) || clue
  return filterMemoryItemsByKeyword([...items], filterClue, {
    behaviorProfile: 'omnibox',
    limit: Math.max(items.length, 1)
  })
}
