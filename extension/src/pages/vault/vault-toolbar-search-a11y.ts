/**
 * 金库工具栏查找区无障碍 / 清除钮态。
 * 展开态清除钮恒在 DOM：空查询 → disabled（降透明+不可点），有字 → 可点；禁止 v-if 卸掉造成零偏移破功。
 */
export function resolveVaultToolbarSearchA11y(
  expanded: boolean,
  /** 当前线索是否有非空字面（用即时 searchText，非 debounce） */
  hasQuery = false
): {
  inputTabIndex: 0 | -1
  clearTabIndex: 0 | -1
  /** 展开且无字 / 折叠：清除不可点 */
  clearDisabled: boolean
  inputAriaHidden: boolean
  clearAriaHidden: boolean
  inputInert: boolean
  clearInert: boolean
} {
  if (expanded) {
    return {
      inputTabIndex: 0,
      // 无字时 disabled，顺带移出 Tab 序
      clearTabIndex: hasQuery ? 0 : -1,
      clearDisabled: !hasQuery,
      inputAriaHidden: false,
      // 展开态清除恒可见（可禁用），禁止 aria-hidden 卸感知
      clearAriaHidden: false,
      inputInert: false,
      clearInert: false
    }
  }
  return {
    inputTabIndex: -1,
    clearTabIndex: -1,
    clearDisabled: true,
    inputAriaHidden: true,
    clearAriaHidden: true,
    inputInert: true,
    clearInert: true
  }
}
