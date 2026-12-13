/**
 * Vault 顶栏工具 chrome：显示组 / 编辑组整组替换（批 V4）。
 * 只描述「显示哪一组」「按 tab 露出哪些 icon」与计数位字面；选中语义仍在 vault-batch-selection。
 */

import type { VaultTypeFilter } from '@/core/memory/vault-tabs'

/** 显示组 = 搜索 + 按 tab 浏览操作；编辑组 = 批量动作（隐藏搜索与显示组 icon）。 */
export type VaultToolbarChromeGroup = 'browse' | 'operation'

/** 页头计数位：浏览=共 N 项；编辑=已选纯数字。 */
export type VaultHeaderCountMode = 'asset_total' | 'selected_count'

/** 显示组按 tab 露出的操作（搜索恒在；树展开另由 tree-expand-toggle 门控）。 */
export type VaultToolbarBrowseAction = 'add' | 'edit'

/** 编辑组动作顺序：退出 → 删除 → 导出 → 复制 → 全选/取消全选。 */
export type VaultToolbarEditAction = 'exit' | 'delete' | 'export' | 'copy' | 'select_all'

/** 编辑模式 → operation 组；否则 browse 组。 */
export function resolveVaultToolbarChromeGroup(detailExportMode: boolean): VaultToolbarChromeGroup {
  return detailExportMode ? 'operation' : 'browse'
}

/** 编辑态页头切已选计数；退出恢复共 N 项。 */
export function resolveVaultHeaderCountMode(detailExportMode: boolean): VaultHeaderCountMode {
  return detailExportMode ? 'selected_count' : 'asset_total'
}

/**
 * 显示组按 tab 的操作 icon（不含搜索 / 树展开）。
 * - 全部：编辑（仅摘录可批量；书签卡不可选）
 * - 摘录：新增 + 编辑
 * - 书签：无（只读索引；树展开由 shouldShowVaultTreeExpandToggle 另控，紧挨搜索右侧）
 */
export function resolveVaultToolbarBrowseActions(
  filter: VaultTypeFilter
): readonly VaultToolbarBrowseAction[] {
  if (filter === 'text_excerpt') {
    return ['add', 'edit']
  }
  if (filter === 'all') {
    return ['edit']
  }
  return []
}

/** 编辑组固定动作序（导出/复制/删除启用条件仍走 isVaultBatchActionEnabled）。 */
export function resolveVaultToolbarEditActions(): readonly VaultToolbarEditAction[] {
  return ['exit', 'delete', 'export', 'copy', 'select_all']
}

/**
 * 已选计数可见字面：纯数字、无文案。
 * 读屏完整句由调用方另用 aria-label / aria-live 文案保留。
 */
export function formatVaultBatchCountBadge(selectedCount: number): string {
  return String(Math.max(0, Math.floor(selectedCount)))
}
