/**
 * 由按钮触发的隐藏 file input：退出 Tab 序与无障碍树，焦点留在触发按钮。
 */
export const HIDDEN_FILE_INPUT_A11Y = {
  tabindex: -1,
  'aria-hidden': true
} as const

export function resolveHiddenFileInputA11y(): {
  tabindex: -1
  ariaHidden: true
} {
  return { tabindex: -1, ariaHidden: true }
}
