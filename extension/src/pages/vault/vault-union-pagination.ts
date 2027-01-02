/**
 * Vault「全部」tab 游标分页状态机（纯函数）。
 * 配合 SW LIST_VAULT_UNION_PAGE：首屏只读一页、滚动按 nextCursor 续页去重追加。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultBrowseSort } from '@/core/memory/vault-asset-union'
import type { VaultUnionCursor } from '@/core/memory/vault-union-cursor-merge'
import { VAULT_LIST_LIMIT } from '@/core/memory/vault-tabs'
import type { ListVaultUnionPageSuccessResponse } from '@/core/messaging/memory-messages'

/** 全部 tab 游标分页单页条数（与平铺 VAULT_LIST_LIMIT 对齐，<= schema 上限 500）。 */
export const VAULT_UNION_PAGE_LIMIT = VAULT_LIST_LIMIT

export interface VaultUnionPaginationState {
  items: readonly MemoryItem[]
  nextCursor: VaultUnionCursor | null
  hasMore: boolean
  /** 并集总数 = 活跃 Memory 数 + 互斥未入库书签数 */
  total: number
  /** 活跃摘录总数（null = 尚未加载首屏） */
  selectableExcerptCount: number | null
  bookmarkStructureHash: string
  memoryUrlRevision: number
  sort: VaultBrowseSort
}

/** 创建空初始态（切 tab / 换号 / 错误重置）。 */
export function createEmptyVaultUnionPaginationState(
  sort: VaultBrowseSort = 'newest'
): VaultUnionPaginationState {
  return {
    items: [],
    nextCursor: null,
    hasMore: false,
    total: 0,
    selectableExcerptCount: null,
    bookmarkStructureHash: '',
    memoryUrlRevision: 0,
    sort
  }
}

/** 写入首屏（或静默重拉第一页）响应。 */
export function applyVaultUnionFirstPage(
  page: ListVaultUnionPageSuccessResponse,
  sort: VaultBrowseSort = 'newest'
): VaultUnionPaginationState {
  return {
    items: [...page.items],
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
    total: page.total,
    selectableExcerptCount: page.selectableExcerptCount,
    bookmarkStructureHash: page.bookmarkStructureHash,
    memoryUrlRevision: page.memoryUrlRevision,
    sort
  }
}

/** 滚动续页追加：按 id 去重保序（抵御翻页间隙并发写导致的重叠），更新游标与计数。 */
export function appendVaultUnionNextPage(
  state: VaultUnionPaginationState,
  page: ListVaultUnionPageSuccessResponse
): VaultUnionPaginationState {
  const seenIds = new Set<string>()
  const merged: MemoryItem[] = []
  for (const item of state.items) {
    seenIds.add(item.id)
    merged.push(item)
  }
  for (const item of page.items) {
    if (seenIds.has(item.id)) {
      continue
    }
    seenIds.add(item.id)
    merged.push(item)
  }
  return {
    items: merged,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
    total: page.total,
    selectableExcerptCount: page.selectableExcerptCount,
    bookmarkStructureHash: page.bookmarkStructureHash,
    memoryUrlRevision: page.memoryUrlRevision,
    sort: state.sort
  }
}

/** 是否可继续向 SW 请求下一页。 */
export function canLoadMoreVaultUnionPage(
  state: Pick<VaultUnionPaginationState, 'hasMore' | 'nextCursor'>
): boolean {
  return state.hasMore && state.nextCursor !== null
}

/** 本地单条移除（删除成功 / NOT_FOUND 时即时收敛计数，不重拉全表）。 */
export function removeItemFromVaultUnionState(
  state: VaultUnionPaginationState,
  id: string
): VaultUnionPaginationState {
  return removeItemsFromVaultUnionState(state, [id])
}

/** 本地批量移除（O(N) 一次过滤并收敛计数，避免批删时 O(N*M) 逐条重建数组）。 */
export function removeItemsFromVaultUnionState(
  state: VaultUnionPaginationState,
  ids: readonly string[]
): VaultUnionPaginationState {
  if (ids.length === 0) {
    return state
  }
  const idSet = new Set(ids)
  let removedLoadedCount = 0
  let removedLoadedExcerpts = 0
  const nextItems: MemoryItem[] = []
  for (const item of state.items) {
    if (idSet.has(item.id)) {
      removedLoadedCount += 1
      if (item.type === 'text_excerpt') {
        removedLoadedExcerpts += 1
      }
    } else {
      nextItems.push(item)
    }
  }
  if (removedLoadedCount === 0) {
    return state
  }
  const nextTotal = Math.max(0, state.total - removedLoadedCount)
  const nextSelectableCount =
    state.selectableExcerptCount === null
      ? null
      : Math.max(0, state.selectableExcerptCount - removedLoadedExcerpts)
  return {
    ...state,
    items: nextItems,
    total: nextTotal,
    selectableExcerptCount: nextSelectableCount
  }
}
