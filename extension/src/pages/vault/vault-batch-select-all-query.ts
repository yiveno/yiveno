/**
 * Vault 匹配摘录 ID 查询辅助（压测 / 内部扫描复用）。
 * UI 全选已改 mode+排除集（见 vault-batch-selection-state），不再经本模块物化全集。
 * 浏览态 LIST_SELECTABLE_EXCERPT_IDS 游标分页、搜索态 SEARCH_VAULT_ITEMS 分页仍可供 SW 执行侧使用。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultUnionKey } from '@/core/memory/vault-union-cursor-merge'
import type { VaultTypeFilter } from '@/core/memory/vault-tabs'
import { isVaultBatchSelectableItem } from '@/pages/vault/vault-batch-selection'

/** 搜索态单页拉取上限（与 SEARCH_VAULT_ITEMS schema max 对齐）。 */
export const VAULT_BATCH_SELECT_ALL_PAGE_LIMIT = 500 as const

/** 浏览态游标全选单页 ID 上限（与 SW DEFAULT_SELECTABLE_EXCERPT_IDS_LIMIT 对齐，单页 < 1MB）。 */
export const VAULT_BATCH_SELECT_ALL_CURSOR_LIMIT = 2000 as const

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
 * 尝试从本机已加载切片或已知计数解析匹配全集。
 * - 书签 tab 只读 → 空集且 complete=true
 * - 浏览态已知 selectableExcerptCount === 0 → 空集且 complete=true（无需额外 IPC）
 * - 已加载条数覆盖 listTotal → 从已加载项抽摘录 id（小库首屏已全量，无需额外 IPC）
 */
export function resolveVaultBatchMatchingSelectableIdsFromCache(input: {
  activeFilter: VaultTypeFilter
  hasQuery: boolean
  loadedItems: readonly MemoryItem[]
  listTotal: number
  /** 全部 tab 由 LIST_VAULT_UNION_PAGE 返回的活跃摘录总数（可选）。 */
  selectableExcerptCount?: number | null | undefined
}): VaultBatchMatchingSelectableIdsResult {
  const { activeFilter, hasQuery, loadedItems, listTotal, selectableExcerptCount } = input

  if (activeFilter === 'bookmark') {
    return { ids: [], complete: true }
  }

  if (!hasQuery && selectableExcerptCount === 0) {
    return { ids: [], complete: true }
  }

  if (listTotal >= 0 && loadedItems.length >= listTotal) {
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
  /** 全部 tab 游标接口返回的活跃摘录总数；已知时优先以它为准。 */
  selectableExcerptCount?: number | null | undefined
}): boolean {
  if (input.busy) {
    return true
  }
  if (input.selectableExcerptCount !== undefined && input.selectableExcerptCount !== null) {
    return input.selectableExcerptCount === 0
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

export type VaultBatchSelectAllCursorPage = {
  ids: readonly string[]
  nextCursor: VaultUnionKey | null
  hasMore: boolean
}

/**
 * 分页拉齐当前筛选下全部可选项 id（搜索态走 offset 分页）。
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

/**
 * 游标分页拉齐全部活跃摘录 ID（浏览态「全部」/「摘录」tab 全选走 LIST_SELECTABLE_EXCERPT_IDS）。
 * 不拉条目正文；按游标顺序去重拼接，防并发写造成重复或死循环。
 */
export async function fetchVaultBatchSelectableExcerptIdsByCursor(input: {
  listPage: (cursor: VaultUnionKey | null, limit: number) => Promise<VaultBatchSelectAllCursorPage>
  pageLimit?: number
}): Promise<string[]> {
  const pageLimit = input.pageLimit ?? VAULT_BATCH_SELECT_ALL_CURSOR_LIMIT
  const seen = new Set<string>()
  const ids: string[] = []
  let cursor: VaultUnionKey | null = null

  while (true) {
    const page = await input.listPage(cursor, pageLimit)
    for (const id of page.ids) {
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      ids.push(id)
    }
    if (!page.hasMore || !page.nextCursor) {
      break
    }
    if (cursor && page.nextCursor.savedAt === cursor.savedAt && page.nextCursor.id === cursor.id) {
      break
    }
    cursor = page.nextCursor
  }

  return ids
}
