/**
 * 岔路出口选择 listbox：方向键 / Home / End 在选项间移动选中态。
 * Tab 不在此处理（保持原生进出）。
 */

/** 可 Tab 进入的选项下标：选中在候选内用其下标，否则 0（保证恰有一个 tabindex=0）。 */
export function resolveOutcomeExitTabbableIndex(input: {
  selectedId: string | null
  candidateIds: readonly string[]
}): number {
  if (input.candidateIds.length === 0) {
    return 0
  }
  if (input.selectedId == null) {
    return 0
  }
  const selectedIndex = input.candidateIds.indexOf(input.selectedId)
  return selectedIndex >= 0 ? selectedIndex : 0
}

/**
 * 方向键起点下标：优先事件目标所在 option；取不到时回退可 Tab 下标。
 */
export function resolveOutcomeExitCurrentIndex(input: {
  eventTarget: EventTarget | null
  listbox: HTMLElement
  selectedId: string | null
  candidateIds: readonly string[]
}): number {
  const tabbable = resolveOutcomeExitTabbableIndex({
    selectedId: input.selectedId,
    candidateIds: input.candidateIds
  })
  if (!(input.eventTarget instanceof Element)) {
    return tabbable
  }
  const option = input.eventTarget.closest('[role="option"]')
  if (!option || !input.listbox.contains(option)) {
    return tabbable
  }
  const options = [...input.listbox.querySelectorAll('[role="option"]')]
  const fromTarget = options.indexOf(option)
  return fromTarget >= 0 ? fromTarget : tabbable
}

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
      // 首尾停住不循环（列表焦点=选中）
      return input.currentIndex >= input.lastIndex ? input.lastIndex : input.currentIndex + 1
    case 'ArrowUp':
      return input.currentIndex <= 0 ? 0 : input.currentIndex - 1
    default:
      return null
  }
}
