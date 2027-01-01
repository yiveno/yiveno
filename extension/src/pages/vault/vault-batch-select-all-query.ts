/**
 * Vault 编辑态全选：按当前筛选（tab / 搜索）解析全部可匹配摘录 ID。
 * 不依赖虚拟列表已加载分页；有完整缓存时同步返回，否则由调用方拉全集。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultTypeFilter } from '@/core/memory/vault-tabs'
import { isVaultBatchSelectableItem } from '@/pages/vault/vault-batch-selection'

/** 单页拉取上限（与 SEARCH_VAULT_ITEMS schema max 对齐）。 */
export const VAULT_BATCH_SELECT_ALL_PAGE_LIMIT = 500 as const

export type VaultBatchMatchingSelectableIdsResult = {
  /** 当前筛选下可进全选的摘录 id（保序）。 */
  ids: string[]
  /** true：ids 已覆盖当前筛选全集，可直接落选中集。 */
  complete: boolean
}

/** 从 MemoryItem 列表抽出可批量选中的摘录 id。 */
export function listVaultBatchSelectableIdsFromMemoryItems(items: readonly MemoryItem[]): string[] {
  const ids: string[] = []
  for (const item of items) {
    if (isVaultBatchSelectableItem({ kind: item.type })) {
      ids.push(item.id)
    }
  }
  return ids
}

/**
 * 尝试从本机已持有的并集 / 已加载切片解析匹配全集。
 * - 浏览「全部」且持有完整 browseUnionAssets → 摘录 id 全集
 * - 浏览「摘录」且持有完整并集缓存 → 摘录 id 全集
 * - 已加载条数覆盖 listTotal → 从已加载项抽摘录 id（搜索态含书签命中时亦适用）
 */
export function resolveVaultBatchMatchingSelectableIdsFromCache(input: {
  activeFilter: VaultTypeFilter
  hasQuery: boolean
  browseUnionAssets: readonly MemoryItem[]
  loadedItems: readonly MemoryItem[]
  listTotal: number
}): VaultBatchMatchingSelectableIdsResult {
  const { activeFilter, hasQuery, browseUnionAssets, loadedItems, listTotal } = input

  if (activeFilter === 'bookmark') {
    return { ids: [], complete: true }
  }

  if (!hasQuery && browseUnionAssets.length > 0) {
    if (activeFilter === 'all' || activeFilter === 'text_excerpt') {
      // 浏览并集缓存在首屏即写满全集；loadMore 只切片不改并集。
      return {
        ids: listVaultBatchSelectableIdsFromMemoryItems(
          activeFilter === 'text_excerpt'
            ? browseUnionAssets.filter(item => item.type === 'text_excerpt')
            : browseUnionAssets
        ),
        complete: true
      }
    }
  }

  if (listTotal >= 0 && loadedItems.length >= listTotal && listTotal >= 0) {
    // 已加载覆盖页头总数：命中集已齐（含搜索混排里的书签）。
    return {
      ids: listVaultBatchSelectableIdsFromMemoryItems(loadedItems),
      complete: true
    }
  }

  return {
    ids: listVaultBatchSelectableIdsFromMemoryItems(loadedItems),
    complete: false
  }
}

/** 全选钮是否应禁用（busy / 确认无匹配 / 确认无可选项）。 */
export function shouldDisableVaultBatchSelectAll(input: {
  busy: boolean
  matchingComplete: boolean
  matchingCount: number
  loadedSelectableCount: number
  loadedCount: number
  listTotal: number
}): boolean {
  if (input.busy) {
    return true
  }
  if (input.matchingComplete) {
    return input.matchingCount === 0
  }
  if (input.listTotal === 0) {
    return true
  }
  if (input.loadedSelectableCount > 0) {
    return false
  }
  // 已加载完且当前切片无任何可选摘录 → 禁
  return input.loadedCount >= input.listTotal
}

export type VaultBatchSelectAllListPage = {
  items: readonly MemoryItem[]
  total: number
}

/**
 * 分页拉齐当前筛选下全部可选项 id（搜索或无并集缓存的浏览）。
 * listPage(offset, limit) 须与当前 tab/搜索/排序口径一致。
 */
export async function fetchVaultBatchMatchingSelectableIds(input: {
  listPage: (offset: number, limit: number) => Promise<VaultBatchSelectAllListPage>
  pageLimit?: number
}): Promise<string[]> {
  const pageLimit = input.pageLimit ?? VAULT_BATCH_SELECT_ALL_PAGE_LIMIT
  const ids: string[] = []
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await input.listPage(offset, pageLimit)
    total = page.total
    if (page.items.length === 0) {
      break
    }
    for (const id of listVaultBatchSelectableIdsFromMemoryItems(page.items)) {
      ids.push(id)
    }
    offset += page.items.length
    if (page.items.length < pageLimit) {
      break
    }
  }

  return ids
}
