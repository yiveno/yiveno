/**
 * 金库搜索条件面板：展开/收起纯逻辑（不重置 query / 筛选 / 排序，不触发加载）。
 */

/** Esc 收起条件面板（始终折叠；调用方负责焦点回入口）。 */
export function collapseVaultCriteriaOnEscape(): false {
  return false
}

/**
 * 点击面板外时的展开态。
 * @param clickInsideEntryOrPanel 点击是否落在入口或面板内
 */
export function resolveVaultCriteriaExpandedOnPointerDown(
  currentlyExpanded: boolean,
  clickInsideEntryOrPanel: boolean
): boolean {
  if (!currentlyExpanded) {
    return false
  }
  if (clickInsideEntryOrPanel) {
    return true
  }
  return false
}

/** 聚焦或点击入口 → 展开。 */
export function expandVaultCriteriaOnEntryActivate(): true {
  return true
}
