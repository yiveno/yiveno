/**
 * 金库资产面板工具栏查找：展开态纯逻辑（不重置 query / 筛选，不触发加载）。
 */

/** 是否展示展开态输入框：用户点开，或输入框仍有字。 */
export function isVaultToolbarSearchExpanded(
  searchText: string,
  manuallyExpanded: boolean
): boolean {
  return manuallyExpanded || searchText.trim().length > 0
}

/**
 * 失焦后是否保持展开。
 * 有字 → 保持；空 → 收回图标。
 */
export function resolveVaultToolbarSearchExpandedOnBlur(searchText: string): boolean {
  return searchText.trim().length > 0
}
