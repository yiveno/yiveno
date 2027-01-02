/**
 * 全部 tab 两路游标归并分页服务 + 可选摘录 ID 分页服务（SW 应用层）。
 *
 * - LIST_VAULT_UNION_PAGE：Stream A（IDB listPageBySavedAtCursor）+ Stream B（SW 互斥书签缓存）
 *   经纯函数 mergeVaultUnionPage 归并，单页 O(pageSize) 读 IDB；
 * - LIST_SELECTABLE_EXCERPT_IDS：轻量游标分页返回活跃 text_excerpt ID，供「全部」tab 批量全选。
 */

import {
  getActiveMemoryUrlSummaryCached,
  getVaultUnionBookmarkStreamCached
} from '@/application/vault/vault-union-bookmark-cache'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultBrowseSort } from '@/core/memory/vault-asset-union'
import {
  findNextBookmarkSliceStart,
  mergeVaultUnionPage,
  type VaultUnionCursor
} from '@/core/memory/vault-union-cursor-merge'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import {
  memoryItemRepository,
  type MemoryItemSavedAtCursor
} from '@/infrastructure/indexeddb/memory-item-repository'

export const DEFAULT_VAULT_UNION_PAGE_LIMIT = 100
export const DEFAULT_SELECTABLE_EXCERPT_IDS_LIMIT = 2000

export interface ListVaultUnionPageOptions {
  ownerId?: string
  limit?: number
  cursor?: VaultUnionCursor | null
  sort?: VaultBrowseSort
  /** 翻页方向：forward=正向续载（默认）；backward=尾页直达或向上续载（返回 items 已恢复正向顺序） */
  direction?: 'forward' | 'backward'
}

export interface ListVaultUnionPageResult {
  items: MemoryItem[]
  nextCursor: VaultUnionCursor | null
  hasMore: boolean
  /** 向上续载游标（direction='backward' 时有值，forward 时为 null） */
  prevCursor: VaultUnionCursor | null
  /** 窗口之前是否仍有更多条目（direction='backward' 时有效） */
  hasPrev: boolean
  /** 并集总条数 = 活跃 Memory 数 + 互斥未入库书签数 */
  total: number
  /** 活跃摘录总数（供批量全选计数） */
  selectableExcerptCount: number
  bookmarkStructureHash: string
  memoryUrlRevision: number
  bookmarkCacheHit: boolean
  usedSavedAtIndex: boolean
}

export interface ListSelectableExcerptIdsOptions {
  ownerId?: string
  limit?: number
  cursor?: MemoryItemSavedAtCursor | null
  sort?: VaultBrowseSort
}

export interface ListSelectableExcerptIdsResult {
  ids: string[]
  nextCursor: MemoryItemSavedAtCursor | null
  hasMore: boolean
  selectableExcerptCount: number
  total: number
  usedSavedAtIndex: boolean
}

/** 分页查询全部 tab 两路归并并集（全序 (savedAt DESC, id DESC) 或 ASC；支持尾页/向上反向游标）。 */
export async function listVaultUnionPage(
  options: ListVaultUnionPageOptions = {}
): Promise<ListVaultUnionPageResult> {
  const ownerId = options.ownerId ?? (await getCurrentOwnerId())
  const rawLimit = options.limit ?? DEFAULT_VAULT_UNION_PAGE_LIMIT
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.trunc(rawLimit)) : 0
  const sort: VaultBrowseSort = options.sort ?? 'newest'
  const direction = options.direction ?? 'forward'
  const isBackward = direction === 'backward'
  const effectiveSort: VaultBrowseSort = isBackward
    ? sort === 'oldest'
      ? 'newest'
      : 'oldest'
    : sort
  const cursor = options.cursor ?? null

  const [bSnapshot, aPage] = await Promise.all([
    getVaultUnionBookmarkStreamCached(ownerId),
    cursor?.memoryExhausted === true || limit === 0
      ? Promise.resolve({
          items: [] as MemoryItem[],
          nextCursor: null,
          hasMore: false,
          usedSavedAtIndex: true
        })
      : memoryItemRepository.listPageBySavedAtCursor({
          ownerId,
          limit,
          cursor: cursor?.memoryCursor ?? null,
          sort: effectiveSort
        })
  ])

  const sortedB = effectiveSort === 'oldest' ? bSnapshot.getItemsAsc() : bSnapshot.itemsDesc
  let bWindow: readonly MemoryItem[] = []
  let bHasMore = false
  if (cursor?.bookmarkExhausted !== true && limit > 0) {
    const startIdx = findNextBookmarkSliceStart(
      sortedB,
      cursor?.bookmarkCursor ?? null,
      effectiveSort
    )
    bWindow = sortedB.slice(startIdx, startIdx + limit)
    bHasMore = startIdx + bWindow.length < sortedB.length
  }

  const merged = mergeVaultUnionPage({
    memoryItems: aPage.items,
    memoryHasMore: aPage.hasMore,
    bookmarkItems: bWindow,
    bookmarkHasMore: bHasMore,
    limit,
    sort: effectiveSort,
    previousCursor: cursor,
    ...(isBackward ? { preferBookmarkOnTie: true } : {})
  })

  const total = bSnapshot.activeMemoryCount + bSnapshot.itemsDesc.length
  const selectableExcerptCount = bSnapshot.activeExcerptCount

  if (isBackward) {
    return {
      items: [...merged.items].reverse(),
      nextCursor: null,
      hasMore: false,
      prevCursor: merged.nextCursor,
      hasPrev: merged.hasMore,
      total,
      selectableExcerptCount,
      bookmarkStructureHash: bSnapshot.bookmarkStructureHash,
      memoryUrlRevision: bSnapshot.memoryUrlRevision,
      bookmarkCacheHit: bSnapshot.fromCache,
      usedSavedAtIndex: aPage.usedSavedAtIndex
    }
  }

  return {
    items: merged.items,
    nextCursor: merged.nextCursor,
    hasMore: merged.hasMore,
    prevCursor: null,
    hasPrev: false,
    total,
    selectableExcerptCount,
    bookmarkStructureHash: bSnapshot.bookmarkStructureHash,
    memoryUrlRevision: bSnapshot.memoryUrlRevision,
    bookmarkCacheHit: bSnapshot.fromCache,
    usedSavedAtIndex: aPage.usedSavedAtIndex
  }
}

/** 分页查询全部活跃摘录 ID（供全部/摘录 tab 全选批量操作，不返回条目正文）。 */
export async function listSelectableExcerptIds(
  options: ListSelectableExcerptIdsOptions = {}
): Promise<ListSelectableExcerptIdsResult> {
  const ownerId = options.ownerId ?? (await getCurrentOwnerId())
  const rawLimit = options.limit ?? DEFAULT_SELECTABLE_EXCERPT_IDS_LIMIT
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.trunc(rawLimit)) : 0
  const sort: VaultBrowseSort = options.sort ?? 'newest'

  const [page, summary] = await Promise.all([
    memoryItemRepository.listActiveExcerptIdsPageBySavedAtCursor({
      ownerId,
      limit,
      cursor: options.cursor ?? null,
      sort
    }),
    getActiveMemoryUrlSummaryCached(ownerId)
  ])

  return {
    ids: page.ids,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
    selectableExcerptCount: summary.activeExcerptCount,
    total: summary.activeExcerptCount,
    usedSavedAtIndex: page.usedSavedAtIndex
  }
}
