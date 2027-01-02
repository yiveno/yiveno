import { memoryItemService } from '@/application/memory/memory-item-service'
import { loadChromeBookmarkLeavesForVault } from '@/application/vault/load-chrome-bookmark-leaves-for-vault'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import {
  paginateVaultUnionAssets,
  unionMemoryItemsWithChromeBookmarkLeaves,
  type VaultChromeBookmarkLeaf
} from '@/core/memory/vault-asset-union'
import { rankMemoryItemsByKeywordConformance } from '@/core/search/keyword-conformance'

export interface SearchVaultByKeywordInput {
  /** 用户输入的检索词（非空）。 */
  query: string
  /** 类型筛选；缺省 = 全部命中混排。 */
  type?: SupportedMemoryItemType
  limit: number
  offset: number
  /** head=按 offset 正常切片（默认）；tail=直达尾页（返回最后 limit 条） */
  anchor?: 'head' | 'tail'
  /**
   * 可选：调用方已持有的书签树叶子（避免 UI 已加载树时 SW 再拉一次）。
   * 未传且 `includeChromeBookmarkLeaves !== false` 时自行只读加载 Chrome 书签树。
   */
  chromeBookmarkLeaves?: readonly VaultChromeBookmarkLeaf[]
  /**
   * 是否并集 Chrome 书签树叶子（Vault / Omnibox 默认 true）。
   * 保存时回响须 false：候选仅当前 owner 已入库 MemoryItem，禁止 getTree / 合成伪条目。
   */
  includeChromeBookmarkLeaves?: boolean
}

export interface SearchVaultByKeywordResult {
  items: MemoryItem[]
  /** 过滤 + 打分后的全集条数（分页前）。 */
  total: number
  /** 当前返回窗口在全集中的起始下标（0-based）。 */
  windowStartIndex?: number
  /** 当前窗口之前是否仍有条目。 */
  hasPrev?: boolean
}

/**
 * 单遍拉全量本机 Memory（与 Vault 浏览并集同一口径；不带 query、不走 Recall 候选裁剪）。
 */
async function listAllLocalMemoryItemsForKeywordSearch(): Promise<MemoryItem[]> {
  return memoryItemService.listAllActive({ sort: 'newest' })
}

/**
 * Vault 全局检索：全量本机 Memory ∪ 书签树叶子，再走全字符匹配（与 Omnibox 同入选、Vault 档排序）。
 * **不**调 LLM、**不**耗配额、**不**因检索入库、**不**走 Recall `listForKeywordRecall`。
 */
export async function searchVaultByOmniboxKeyword(
  input: SearchVaultByKeywordInput
): Promise<SearchVaultByKeywordResult> {
  const query = input.query.trim()
  if (!query) {
    return { items: [], total: 0, windowStartIndex: 0, hasPrev: false }
  }

  const includeChrome = input.includeChromeBookmarkLeaves !== false
  const [memoryItems, chromeLeaves] = await Promise.all([
    listAllLocalMemoryItemsForKeywordSearch(),
    input.chromeBookmarkLeaves
      ? Promise.resolve([...input.chromeBookmarkLeaves])
      : includeChrome
        ? loadChromeBookmarkLeavesForVault()
        : Promise.resolve([])
  ])

  let candidates = includeChrome
    ? unionMemoryItemsWithChromeBookmarkLeaves(memoryItems, chromeLeaves)
    : memoryItems
  if (input.type) {
    candidates = candidates.filter(item => item.type === input.type)
  }

  const ranked = rankMemoryItemsByKeywordConformance(candidates, query, { profile: 'vault' })
  const allHits = ranked.map(match => match.item)
  const safeLimit = Number.isFinite(input.limit) ? Math.max(0, Math.trunc(input.limit)) : 0
  const start =
    input.anchor === 'tail'
      ? Math.max(0, allHits.length - safeLimit)
      : Number.isFinite(input.offset)
        ? Math.max(0, Math.trunc(input.offset))
        : 0
  return {
    items: paginateVaultUnionAssets(allHits, start, safeLimit),
    total: allHits.length,
    windowStartIndex: start,
    hasPrev: start > 0
  }
}
