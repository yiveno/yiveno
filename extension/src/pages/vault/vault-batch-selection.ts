/**
 * Vault 批量选中（浏览 / 操作模式）纯逻辑。
 * 选中集合与 detail-export-selection 共用 Set 语义；本模块只管模式、范围与删除构成。
 * 编辑只属摘录：书签只读索引，不进选中集。
 */

import type { VaultTypeFilter } from '@/core/memory/vault-tabs'

/** 浏览 = 点开详情；操作 = 勾选切换。 */
export type VaultBatchUiMode = 'browse' | 'operation'

/** 可批量删/导的条目类型（文件夹不可选）。 */
export type VaultBatchItemKind = 'text_excerpt' | 'bookmark'

/** 删除确认用的类型构成。 */
export type VaultBatchDeleteComposition = {
  /** 总数（摘录 + 书签） */
  total: number
  /** 摘录条数 */
  excerpts: number
  /** 书签条数 */
  bookmarks: number
}

/** 选中 ≥1 时删除 / 导出可点。 */
export function isVaultBatchActionEnabled(selectedCount: number): boolean {
  return selectedCount >= 1
}

/**
 * 切 tab 或改搜索词 → 应清空选中（并对用户轻提示）。
 * query 比的是已生效的查找词（debounced），不是输入框草稿。
 */
export function shouldClearVaultBatchSelectionOnViewChange(
  previous: { filter: string; query: string },
  next: { filter: string; query: string }
): boolean {
  return previous.filter !== next.filter || previous.query !== next.query
}

/** 书签 tab 只读：切过去必须退出编辑并清选中。 */
export function shouldExitVaultBatchModeForTab(filter: VaultTypeFilter): boolean {
  return filter === 'bookmark'
}

/** 编辑态仅摘录可选；书签（含合成 chromeOnly）一律不可选。 */
export function isVaultBatchSelectableItem(input: {
  kind: string
  chromeOnly?: boolean | undefined
}): boolean {
  return input.kind === 'text_excerpt' && input.chromeOnly !== true
}

/** 当前行集里可进全选的 id（仅摘录；可用于已加载切片或匹配全集）。 */
export function listVaultBatchSelectableIds(
  rows: readonly { id: string; kind: string; chromeOnly?: boolean | undefined }[]
): string[] {
  return rows.filter(isVaultBatchSelectableItem).map(row => row.id)
}

/** 按 id→类型表统计选中构成；缺映射的 id 不计入（调用方须先补齐未加载选中项的类型）。 */
export function countVaultBatchSelectionByKind(
  selectedIds: ReadonlySet<string>,
  idToKind: ReadonlyMap<string, VaultBatchItemKind>
): VaultBatchDeleteComposition {
  let excerpts = 0
  let bookmarks = 0
  for (const id of selectedIds) {
    const kind = idToKind.get(id)
    if (kind === 'text_excerpt') {
      excerpts += 1
    } else if (kind === 'bookmark') {
      bookmarks += 1
    }
  }
  return { total: excerpts + bookmarks, excerpts, bookmarks }
}

/**
 * 删除确认正文占位：仅总数（批量模式不能勾书签，$bookmarks$ 恒 0）。
 * total=0 时调用方不应打开确认框。
 */
export function vaultBatchDeleteConfirmPlaceholders(
  composition: VaultBatchDeleteComposition
): [string] {
  return [String(composition.total)]
}

/**
 * 当前筛选下匹配可选项是否已全部勾上（含未加载分页条目）。
 * matchingIds = 按 tab/搜索口径得到的可选全集，不限于已渲染批次。
 */
export function areAllMatchingVaultItemsSelected(
  matchingIds: readonly string[],
  selected: ReadonlySet<string>
): boolean {
  if (matchingIds.length === 0) {
    return false
  }
  if (selected.size !== matchingIds.length) {
    return false
  }
  return matchingIds.every(id => selected.has(id))
}

/** @deprecated 语义已改为匹配全集；保留别名以免旧测试/调用漏改。 */
export const areAllVisibleVaultItemsSelected = areAllMatchingVaultItemsSelected

/**
 * 全选 = 写入匹配全集 id；已全选再点 → 空集（取消全选）。
 * matchingIds 须为当前筛选下全部可选摘录，不依赖虚拟列表已加载页。
 */
export function applyVaultBatchSelectAllOrClear(
  matchingIds: readonly string[],
  selected: ReadonlySet<string>
): Set<string> {
  if (areAllMatchingVaultItemsSelected(matchingIds, selected)) {
    return new Set()
  }
  return new Set(matchingIds)
}

/**
 * 导出范围语义对照（批 V4：UI 仅编辑态有导出入口，实际恒走 selected）。
 * browse→all_in_view 保留作对照，不表示显示态仍有导出。
 */
export function resolveVaultExportScopeMode(uiMode: VaultBatchUiMode): 'all_in_view' | 'selected' {
  return uiMode === 'browse' ? 'all_in_view' : 'selected'
}
