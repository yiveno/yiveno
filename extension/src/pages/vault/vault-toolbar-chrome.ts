/**
 * Vault 顶栏工具 chrome：浏览组 / 操作组整组替换（批 V3）。
 * 只描述「显示哪一组」与计数角标字面；选中语义仍在 vault-batch-selection。
 */

/** 浏览组 = 搜索 + 浏览操作；操作组 = 批量动作（隐藏搜索与浏览 icon）。 */
export type VaultToolbarChromeGroup = 'browse' | 'operation'

/** 操作模式 → 操作组；否则浏览组。 */
export function resolveVaultToolbarChromeGroup(detailExportMode: boolean): VaultToolbarChromeGroup {
  return detailExportMode ? 'operation' : 'browse'
}

/**
 * 已选计数角标可见字面：纯数字、无文案。
 * 读屏完整句由调用方另用 aria-label / aria-live 文案保留。
 */
export function formatVaultBatchCountBadge(selectedCount: number): string {
  return String(Math.max(0, Math.floor(selectedCount)))
}
