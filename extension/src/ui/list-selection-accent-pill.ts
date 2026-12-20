/**
 * 列表选中左缘短条几何：相对指示层；高 ≈ 内容盒 × ratio、垂直居中。
 * 比值读自共享 CSS 注释约定（--list-selection-accent-height-ratio = 0.6）；
 * JS 写出 top/height 像素变量供 .list-selection-indicator::before 消费。
 */

/** 与 list-selection.css `--list-selection-accent-height-ratio` 同值；禁止表面另写。 */
export const LIST_SELECTION_ACCENT_HEIGHT_RATIO = 0.6

/**
 * 计算短条 CSS 变量（相对指示层顶边）。
 * @param indicatorTop 指示层顶边（viewport）
 * @param buttonRect 内容盒几何（viewport）
 */
export function resolveListSelectionAccentPillVars(
  indicatorTop: number,
  buttonRect: DOMRect
): {
  '--list-selection-accent-top': string
  '--list-selection-accent-height': string
} {
  const contentH = buttonRect.height
  const pillH = contentH * LIST_SELECTION_ACCENT_HEIGHT_RATIO
  const pillTop = buttonRect.top - indicatorTop + (contentH - pillH) / 2
  return {
    '--list-selection-accent-top': `${Math.round(pillTop)}px`,
    '--list-selection-accent-height': `${Math.round(pillH)}px`
  }
}
