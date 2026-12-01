/**
 * 岔路出口选择 listbox：方向键 / Home / End 在选项间移动选中态。
 * Tab 不在此处理（保持原生进出）。
 */

/** 根据按键解析下一选项下标；无关键返回 null。 */
export function resolveOutcomeExitPickIndex(input: {
  key: string
  currentIndex: number
  lastIndex: number
}): number | null {
  if (input.lastIndex < 0) {
    return null
  }

  switch (input.key) {
    case 'Home':
      return 0
    case 'End':
      return input.lastIndex
    case 'ArrowDown':
      return input.currentIndex >= input.lastIndex ? 0 : input.currentIndex + 1
    case 'ArrowUp':
      return input.currentIndex <= 0 ? input.lastIndex : input.currentIndex - 1
    default:
      return null
  }
}
