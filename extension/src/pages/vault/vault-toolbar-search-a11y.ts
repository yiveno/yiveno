/**
 * 金库工具栏查找区：折叠态退出无障碍树，展开态恢复。
 */
export function resolveVaultToolbarSearchA11y(expanded: boolean): {
  inputTabIndex: 0 | -1
  clearTabIndex: 0 | -1
  inputAriaHidden: boolean
  clearAriaHidden: boolean
  inputInert: boolean
  clearInert: boolean
} {
  if (expanded) {
    return {
      inputTabIndex: 0,
      clearTabIndex: 0,
      inputAriaHidden: false,
      clearAriaHidden: false,
      inputInert: false,
      clearInert: false
    }
  }
  return {
    inputTabIndex: -1,
    clearTabIndex: -1,
    inputAriaHidden: true,
    clearAriaHidden: true,
    inputInert: true,
    clearInert: true
  }
}
