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

/** 当前平铺可见行里可进全选的 id（仅摘录）。 */
export function listVaultBatchSelectableIds(
  rows: readonly { id: string; kind: string; chromeOnly?: boolean | undefined }[]
): string[] {
  return rows.filter(isVaultBatchSelectableItem).map(row => row.id)
}

/** 按 id→类型表统计选中构成；缺映射的 id 不计入（不对看不见/未知项动手）。 */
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
 * 删除确认正文占位：总数、摘录数、书签数（供 i18n 插值）。
 * total=0 时调用方不应打开确认框。
 */
export function vaultBatchDeleteConfirmPlaceholders(
  composition: VaultBatchDeleteComposition
): [string, string, string] {
  return [String(composition.total), String(composition.excerpts), String(composition.bookmarks)]
}

/** 当前视图可见可选项是否已全部勾上。 */
export function areAllVisibleVaultItemsSelected(
  visibleIds: readonly string[],
  selected: ReadonlySet<string>
): boolean {
  if (visibleIds.length === 0) {
    return false
  }
  return visibleIds.every(id => selected.has(id))
}

/** 全选仅作用可见 id；取消全选 → 空集。 */
export function applyVaultBatchSelectAllOrClear(
  visibleIds: readonly string[],
  selected: ReadonlySet<string>
): Set<string> {
  if (areAllVisibleVaultItemsSelected(visibleIds, selected)) {
    return new Set()
  }
  return new Set(visibleIds)
}

/**
 * 导出范围语义对照（批 V4：UI 仅编辑态有导出入口，实际恒走 selected）。
 * browse→all_in_view 保留作对照，不表示显示态仍有导出。
 */
export function resolveVaultExportScopeMode(uiMode: VaultBatchUiMode): 'all_in_view' | 'selected' {
  return uiMode === 'browse' ? 'all_in_view' : 'selected'
}
