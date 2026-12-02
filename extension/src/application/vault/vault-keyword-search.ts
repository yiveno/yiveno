import { memoryItemService } from '@/application/memory/memory-item-service'
import { loadChromeBookmarkLeavesForVault } from '@/application/vault/load-chrome-bookmark-leaves-for-vault'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import {
  paginateVaultUnionAssets,
  unionMemoryItemsWithChromeBookmarkLeaves
} from '@/core/memory/vault-asset-union'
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
  /**
   * 可选：调用方已持有的书签树叶子（避免 UI 已加载树时 SW 再拉一次）。
   * 未传则本函数自行只读加载 Chrome 书签树。
   */
  chromeBookmarkLeaves?: readonly import('@/core/memory/vault-asset-union').VaultChromeBookmarkLeaf[]
}

export interface SearchVaultByKeywordResult {
  items: MemoryItem[]
  /** 过滤 + 打分后的全集条数（分页前）。 */
  total: number
}

/**
 * Vault 全局检索：Memory 候选 + 书签树叶子并集，再走 Omnibox 本机打分。
 * 规则 parse → listForKeywordRecall ∪ chrome leaves → omnibox 档打分 → 切片。
 * **不**调 LLM、**不**耗配额、**不**因检索入库。
 */
export async function searchVaultByOmniboxKeyword(
  input: SearchVaultByKeywordInput
): Promise<SearchVaultByKeywordResult> {
  const query = input.query.trim()
  if (!query) {
    return { items: [], total: 0 }
  }

  const parsed = parseOmniboxLocalKeywordClue(query)
  const [listed, chromeLeaves] = await Promise.all([
    memoryItemService.listForKeywordRecall({
      rawClue: query,
      parsed
    }),
    input.chromeBookmarkLeaves
      ? Promise.resolve([...input.chromeBookmarkLeaves])
      : loadChromeBookmarkLeavesForVault()
  ])

  let candidates = unionMemoryItemsWithChromeBookmarkLeaves(listed.items, chromeLeaves)
  if (input.type) {
    candidates = candidates.filter(item => item.type === input.type)
  }

  const ranked = rankMemoryItemsForOmniboxLocalKeyword(candidates, query, parsed)
  const allHits = ranked.map(match => match.item)
  return {
    items: paginateVaultUnionAssets(allHits, input.offset, input.limit),
    total: allHits.length
  }
}
