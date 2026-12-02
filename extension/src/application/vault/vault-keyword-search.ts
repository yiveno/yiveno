import { memoryItemService } from '@/application/memory/memory-item-service'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import { sliceVaultPage } from '@/core/memory/vault-list-pagination'
import {
  parseOmniboxLocalKeywordClue,
  rankMemoryItemsForOmniboxLocalKeyword
} from '@/core/recall/omnibox-local-keyword-rank'

export interface SearchVaultByKeywordInput {
  /** 用户输入的检索词（非空）。 */
  query: string
  /** 类型筛选；缺省 = 全部命中混排。 */
  type?: SupportedMemoryItemType
  limit: number
  offset: number
}

export interface SearchVaultByKeywordResult {
  items: MemoryItem[]
  /** 过滤 + 打分后的全集条数（分页前）。 */
  total: number
}

/**
 * Vault 全局检索：与 Omnibox 同一条本机离线线路。
 * 规则 parse → `listForKeywordRecall` → omnibox 档 `filterMemoryItemsByKeyword` → 切片分页。
 * **不**调 LLM、**不**耗配额、**不**走 hosted。
 */
export async function searchVaultByOmniboxKeyword(
  input: SearchVaultByKeywordInput
): Promise<SearchVaultByKeywordResult> {
  const query = input.query.trim()
  if (!query) {
    return { items: [], total: 0 }
  }

  const parsed = parseOmniboxLocalKeywordClue(query)
  const listed = await memoryItemService.listForKeywordRecall({
    rawClue: query,
    parsed
  })

  let candidates = listed.items
  if (input.type) {
    candidates = candidates.filter(item => item.type === input.type)
  }

  const ranked = rankMemoryItemsForOmniboxLocalKeyword(candidates, query, parsed)
  const allHits = ranked.map(match => match.item)
  return {
    items: sliceVaultPage(allHits, input.offset, input.limit),
    total: allHits.length
  }
}
