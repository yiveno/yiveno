/** AppSectionTabs 方向键 / Home / End 导航。 */

export function resolveAppSectionTabIndex(input: {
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
    case 'ArrowRight':
    case 'ArrowDown':
      // 到尾停住不循环（跨 group 仍按扁平 items 序连续移动）
      return Math.min(input.currentIndex + 1, input.lastIndex)
    case 'ArrowLeft':
    case 'ArrowUp':
      // 到首停住不循环
      return Math.max(input.currentIndex - 1, 0)
    default:
      return null
  }
}
