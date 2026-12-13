/** 划词浮层 UI 模式（与 main.ts 对齐）。 */
export type SelectionToolbarUiMode = 'actions' | 'note' | 'region_confirm' // 框选保存前确认

/** 划词浮层主按钮状态（与 main.ts 对齐）。 */
export type SelectionToolbarButtonState = 'idle' | 'saving' | 'saved' | 'error'

/** 保存中 / 结果提示期间锁定浮层，避免滚动、点页、Esc 拆掉反馈。 */
export function isSelectionToolbarStatusLocked(buttonState: SelectionToolbarButtonState): boolean {
  return buttonState === 'saving' || buttonState === 'saved' || buttonState === 'error'
}

/**
 * 已保存 / 错误回执展示中，新有效选区是否应抢占反馈态（意图优先于回执）。
 * - 无有效新选区 → 不抢占（时长 / 回响 / hover 停表保持）
 * - 附注面板打开且仍在输入（idle）→ 不抢占
 * - saving → 不抢占（保存进行中）
 * - saved / error + 有效新选区 → 抢占（含刚从附注保存后的回执；撤提示、丢弃未展示完的回响）
 */
export function shouldPreemptStatusFeedbackForNewSelection(input: {
  buttonState: SelectionToolbarButtonState
  uiMode: SelectionToolbarUiMode
  hasValidNewSelection: boolean
}): boolean {
  if (!input.hasValidNewSelection) {
    return false
  }
  // 用户正在附注输入：不抢占；已进入 saved/error 回执则允许（意图优先）
  if (input.uiMode === 'note' && input.buttonState === 'idle') {
    return false
  }
  return input.buttonState === 'saved' || input.buttonState === 'error'
}

/**
 * 选区评估入口是否应继续（含是否允许抢占已保存回执）。
 * 附注输入中（idle）不因页内新选区重建浮层。
 */
export function shouldEvaluateSelectionWhileFeedback(input: {
  buttonState: SelectionToolbarButtonState
  uiMode: SelectionToolbarUiMode
  hasValidNewSelection: boolean
}): boolean {
  if (input.uiMode === 'note' && input.buttonState === 'idle') {
    return false
  }
  if (!isSelectionToolbarStatusLocked(input.buttonState)) {
    return true
  }
  return shouldPreemptStatusFeedbackForNewSelection(input)
}

/**
 * 页面滚动时是否应收起浮层。
 * 附注输入中不收起（避免嵌套滚动 / 惯性滚动误关输入面板）。
 */
export function shouldDismissToolbarOnScroll(input: {
  statusLocked: boolean
  uiMode: SelectionToolbarUiMode
}): boolean {
  if (input.statusLocked) {
    return false
  }
  if (input.uiMode === 'note' || input.uiMode === 'region_confirm') {
    return false
  }
  return true
}

/**
 * 页面滚动时是否应按快照锚点跟随重定位。
 * 与 shouldDismissToolbarOnScroll 互斥：操作态收起，附注态跟随，锁定时两者都不动。
 */
export function shouldRepositionToolbarOnScroll(input: {
  statusLocked: boolean
  uiMode: SelectionToolbarUiMode
}): boolean {
  return !input.statusLocked && input.uiMode === 'note'
}
