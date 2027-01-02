/**
 * 全部 tab 两路游标归并器（纯函数 · 无 IDB / Chrome 副作用）。
 *
 * 契约：
 * - 全序：(savedAt DESC, id DESC)（sort='oldest' 时为 ASC），字符串比较采用 UTF-16 码元序（与 IndexedDB B-tree 键序完全一致）；
 * - Stream A（IDB MemoryItem）：内部不去重，全部活跃条目均保留；
 * - Stream B（未入库 Chrome 书签叶子）：仅剔除带 memoryItemId 及命中活跃 Memory URL 集合的叶子，合成确定性 MemoryItem 形态；
 * - 分页归并拼接结果与全量并集逐条 ID 完全一致。
 */

import { normalizeBookmarkSyncUrl } from '@/core/memory/bookmark-vault-tree'
import type { MemoryItem } from '@/core/memory/memory-item'
import { resolveMemoryItemSavedAtIso } from '@/core/memory/memory-item-saved-at'
import {
  chromeBookmarkLeafToSyntheticMemoryItem,
  type VaultBrowseSort,
  type VaultChromeBookmarkLeaf
} from '@/core/memory/vault-asset-union'

/** 全序键：(savedAt, id)；savedAt 规范化为三位毫秒 ISO 字符串。 */
export interface VaultUnionKey {
  savedAt: string
  id: string
}

/** 两路归并游标（纯 keyset，可 JSON 序列化）。 */
export interface VaultUnionCursor {
  /** Stream A（IDB MemoryItem）游标；null 表示从头开始 */
  memoryCursor: VaultUnionKey | null
  /** Stream B（SW 互斥未入库书签）游标；null 表示从头开始 */
  bookmarkCursor: VaultUnionKey | null
  /** Stream A 是否已耗尽（避免后续页重复查 IDB） */
  memoryExhausted?: boolean | undefined
  /** Stream B 是否已耗尽 */
  bookmarkExhausted?: boolean | undefined
}

export interface MergeVaultUnionPageInput {
  /** Stream A 当前窗口（已按全序排好，长度 <= limit） */
  memoryItems: readonly MemoryItem[]
  /** Stream A 在当前窗口之后是否还有更多条目 */
  memoryHasMore: boolean
  /** Stream B 当前窗口（已按全序排好，长度 <= limit） */
  bookmarkItems: readonly MemoryItem[]
  /** Stream B 在当前窗口之后是否还有更多条目 */
  bookmarkHasMore: boolean
  /** 本页期望条数 */
  limit: number
  /** 排序方向（默认 newest = (savedAt DESC, id DESC)） */
  sort?: VaultBrowseSort
  /** 上一页游标（当某路本页消耗 0 条时沿用原游标） */
  previousCursor?: VaultUnionCursor | null
  /** 同 key 时是否优先取 B 路（反向尾页归并传 true，保证 reverse 后保持 A 优先于 B） */
  preferBookmarkOnTie?: boolean
}

export interface MergeVaultUnionPageResult {
  items: MemoryItem[]
  nextCursor: VaultUnionCursor | null
  hasMore: boolean
  consumedMemoryCount: number
  consumedBookmarkCount: number
}

/** UTF-16 码元序比较（与 IndexedDB B-tree 字符串键序完全一致）。 */
function compareCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** ISO 时间规范化为三位毫秒（`…SSS Z`），确保 A/B 两路键序完全同口径。 */
export function normalizeVaultUnionSavedAtIso(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso
  }
  return new Date(ms).toISOString()
}

/** 提取条目的全序键 `(savedAt, id)`。 */
export function resolveVaultUnionItemKey(item: MemoryItem): VaultUnionKey {
  const rawSavedAt = item.savedAt?.trim() || resolveMemoryItemSavedAtIso(item)
  return {
    savedAt: normalizeVaultUnionSavedAtIso(rawSavedAt),
    id: item.id
  }
}

/**
 * 全序比较：
 * - sort='newest'（默认）：(savedAt DESC, id DESC)，返回值 < 0 表示 a 排在 b 前面；
 * - sort='oldest'：(savedAt ASC, id ASC)，返回值 < 0 表示 a 排在 b 前面。
 */
export function compareVaultUnionKey(
  a: VaultUnionKey,
  b: VaultUnionKey,
  sort: VaultBrowseSort = 'newest'
): number {
  const timeCmp = compareCodeUnit(a.savedAt, b.savedAt)
  const ascCmp = timeCmp !== 0 ? timeCmp : compareCodeUnit(a.id, b.id)
  return sort === 'oldest' ? ascCmp : -ascCmp
}

/** 条目全序比较。 */
export function compareVaultUnionItems(
  a: MemoryItem,
  b: MemoryItem,
  sort: VaultBrowseSort = 'newest'
): number {
  return compareVaultUnionKey(resolveVaultUnionItemKey(a), resolveVaultUnionItemKey(b), sort)
}

/** 提取 MemoryItem 主 URL（书签 url / 摘录 sourceUrl）；无则 null。 */
export function resolveMemoryItemPrimaryUrlForUnion(item: MemoryItem): string | null {
  if (item.type === 'bookmark') {
    return item.payload.url
  }
  if (item.type === 'text_excerpt') {
    return item.payload.sourceUrl ?? null
  }
  return null
}

/**
 * 从书签树叶子中筛选 B 路互斥叶子：
 * 剔除带 memoryItemId 及规范化 URL 命中活跃 Memory URL 集合的叶子。
 */
export function filterDisjointChromeBookmarkLeaves(
  leaves: readonly VaultChromeBookmarkLeaf[],
  activeMemoryUrls: ReadonlySet<string>
): VaultChromeBookmarkLeaf[] {
  const disjoint: VaultChromeBookmarkLeaf[] = []
  for (const leaf of leaves) {
    if (leaf.memoryItemId && leaf.memoryItemId.trim().length > 0) {
      continue
    }
    const normalizedUrl = normalizeBookmarkSyncUrl(leaf.url)
    if (normalizedUrl && activeMemoryUrls.has(normalizedUrl)) {
      continue
    }
    disjoint.push(leaf)
  }
  return disjoint
}

/** 将 B 路互斥书签叶子合成 MemoryItem 并按全序排列（savedAt 规范化为三位毫秒 ISO）。 */
export function buildSortedDisjointBookmarkItems(
  leaves: readonly VaultChromeBookmarkLeaf[],
  activeMemoryUrls: ReadonlySet<string>,
  sort: VaultBrowseSort = 'newest'
): MemoryItem[] {
  const disjoint = filterDisjointChromeBookmarkLeaves(leaves, activeMemoryUrls)
  const entries = disjoint.map(leaf => {
    const normalizedSavedAt = normalizeVaultUnionSavedAtIso(leaf.savedAt)
    const normalizedLeaf: VaultChromeBookmarkLeaf =
      normalizedSavedAt === leaf.savedAt ? leaf : { ...leaf, savedAt: normalizedSavedAt }
    const item: MemoryItem = {
      ...chromeBookmarkLeafToSyntheticMemoryItem(normalizedLeaf),
      savedAt: normalizedSavedAt
    }
    return {
      item,
      key: { savedAt: normalizedSavedAt, id: item.id }
    }
  })

  entries.sort((left, right) => compareVaultUnionKey(left.key, right.key, sort))
  return entries.map(entry => entry.item)
}

/**
 * 在已按全序排好的 B 路数组中二分查找严格位于 cursor 之后的起始下标。
 * cursor 为 null 时返回 0；所有条目均在 cursor 之前或等于 cursor 时返回数组长度。
 */
export function findNextBookmarkSliceStart(
  sortedBookmarks: readonly MemoryItem[],
  cursor: VaultUnionKey | null,
  sort: VaultBrowseSort = 'newest'
): number {
  if (!cursor) {
    return 0
  }
  const normalizedCursor: VaultUnionKey = {
    savedAt: normalizeVaultUnionSavedAtIso(cursor.savedAt),
    id: cursor.id
  }
  let low = 0
  let high = sortedBookmarks.length
  while (low < high) {
    const mid = (low + high) >>> 1
    const midItem = sortedBookmarks[mid]
    if (!midItem) {
      break
    }
    if (compareVaultUnionKey(resolveVaultUnionItemKey(midItem), normalizedCursor, sort) <= 0) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

/**
 * 纯函数两路游标归并：合并 Stream A 与 Stream B 的前 limit 条。
 * A/B 均已按同一全序排列，两路互斥；若 key 完全相等则 A（Memory）优先。
 */
export function mergeVaultUnionPage(input: MergeVaultUnionPageInput): MergeVaultUnionPageResult {
  const sort: VaultBrowseSort = input.sort ?? 'newest'
  const rawLimit = input.limit
  const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.trunc(rawLimit)) : 0
  const prevMemoryCursor = input.previousCursor?.memoryCursor ?? null
  const prevBookmarkCursor = input.previousCursor?.bookmarkCursor ?? null

  if (limit === 0) {
    const memoryExhausted =
      input.previousCursor?.memoryExhausted === true ||
      (input.memoryItems.length === 0 && !input.memoryHasMore)
    const bookmarkExhausted =
      input.previousCursor?.bookmarkExhausted === true ||
      (input.bookmarkItems.length === 0 && !input.bookmarkHasMore)
    const hasMore = !memoryExhausted || !bookmarkExhausted
    return {
      items: [],
      nextCursor: hasMore
        ? {
            memoryCursor: prevMemoryCursor,
            bookmarkCursor: prevBookmarkCursor,
            memoryExhausted,
            bookmarkExhausted
          }
        : null,
      hasMore,
      consumedMemoryCount: 0,
      consumedBookmarkCount: 0
    }
  }

  const aKeys = input.memoryItems.map(resolveVaultUnionItemKey)
  const bKeys = input.bookmarkItems.map(resolveVaultUnionItemKey)

  const merged: MemoryItem[] = []
  let idxA = 0
  let idxB = 0

  while (
    merged.length < limit &&
    (idxA < input.memoryItems.length || idxB < input.bookmarkItems.length)
  ) {
    const itemA = idxA < input.memoryItems.length ? input.memoryItems[idxA] : undefined
    const itemB = idxB < input.bookmarkItems.length ? input.bookmarkItems[idxB] : undefined

    if (itemA && !itemB) {
      merged.push(itemA)
      idxA += 1
      continue
    }
    if (!itemA && itemB) {
      merged.push(itemB)
      idxB += 1
      continue
    }
    if (itemA && itemB) {
      const keyA = aKeys[idxA]!
      const keyB = bKeys[idxB]!
      const cmp = compareVaultUnionKey(keyA, keyB, sort)
      // 正向：key 相等时 A（真实 Memory）优先；反向（preferBookmarkOnTie）：B 优先以保证 reverse 后仍为 A 在前
      const pickA = cmp < 0 || (cmp === 0 && input.preferBookmarkOnTie !== true)
      if (pickA) {
        merged.push(itemA)
        idxA += 1
      } else {
        merged.push(itemB)
        idxB += 1
      }
    }
  }

  const memoryExhausted =
    input.previousCursor?.memoryExhausted === true ||
    (idxA >= input.memoryItems.length && !input.memoryHasMore)
  const bookmarkExhausted =
    input.previousCursor?.bookmarkExhausted === true ||
    (idxB >= input.bookmarkItems.length && !input.bookmarkHasMore)

  const nextMemoryCursor: VaultUnionKey | null = idxA > 0 ? aKeys[idxA - 1]! : prevMemoryCursor
  const nextBookmarkCursor: VaultUnionKey | null = idxB > 0 ? bKeys[idxB - 1]! : prevBookmarkCursor

  const hasMore = !memoryExhausted || !bookmarkExhausted

  return {
    items: merged,
    nextCursor: hasMore
      ? {
          memoryCursor: nextMemoryCursor,
          bookmarkCursor: nextBookmarkCursor,
          memoryExhausted,
          bookmarkExhausted
        }
      : null,
    hasMore,
    consumedMemoryCount: idxA,
    consumedBookmarkCount: idxB
  }
}

/**
 * 全量并集参考实现（遵循 P2 契约：Memory 内部不去重，仅未入库书签对活跃 Memory URL 去重，
 * 整体按 (savedAt DESC, id DESC) 或 ASC 排序）。供单测与验收对账。
 */
export function buildVaultUnionReference(
  memoryItems: readonly MemoryItem[],
  leaves: readonly VaultChromeBookmarkLeaf[],
  sort: VaultBrowseSort = 'newest'
): MemoryItem[] {
  const activeMemory = memoryItems.filter(item => item.deletedAt == null)
  const activeUrls = new Set<string>()
  for (const item of activeMemory) {
    const primaryUrl = resolveMemoryItemPrimaryUrlForUnion(item)
    if (!primaryUrl) {
      continue
    }
    const normalized = normalizeBookmarkSyncUrl(primaryUrl)
    if (normalized) {
      activeUrls.add(normalized)
    }
  }

  const disjointBookmarks = buildSortedDisjointBookmarkItems(leaves, activeUrls, sort)
  const combined = [...activeMemory, ...disjointBookmarks]
  combined.sort((left, right) => compareVaultUnionItems(left, right, sort))
  return combined
}
