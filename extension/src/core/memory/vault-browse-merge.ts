import type { MemoryItem } from '@/core/memory/memory-item'

export type VaultBrowseSort = 'newest' | 'oldest'

/**
 * 浏览态混排：按 updatedAt 合并两路已加载条目（摘录 + 书签）。
 * 生产路径优先走 IDB `LIST` 无 type（同序游标）；本函数供单测与双路合并兜底，保证不重不漏。
 */
export function mergeVaultBrowseStreamsByUpdatedAt(
  excerpts: readonly MemoryItem[],
  bookmarks: readonly MemoryItem[],
  sort: VaultBrowseSort = 'newest'
): MemoryItem[] {
  const byId = new Map<string, MemoryItem>()
  for (const item of excerpts) {
    byId.set(item.id, item)
  }
  for (const item of bookmarks) {
    byId.set(item.id, item)
  }
  const merged = [...byId.values()]
  merged.sort((left, right) => {
    const cmp = left.updatedAt.localeCompare(right.updatedAt)
    return sort === 'oldest' ? cmp : -cmp
  })
  return merged
}

/** 浏览态混排真实总数 = 摘录 LIST total + 书签库存计数。 */
export function resolveVaultBrowseAllTotal(
  excerptTotal: number,
  bookmarkInventoryCount: number
): number {
  return Math.max(0, excerptTotal) + Math.max(0, bookmarkInventoryCount)
}
