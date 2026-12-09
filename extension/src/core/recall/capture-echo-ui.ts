/**
 * 保存时回响 · 页内 UI 计划与计时（纯函数；无 MemoryItem / 无 Zod）。
 * 展示数据由 SW `RESOLVE_CAPTURE_ECHO` 生成后传入。
 */

/**
 * 回响行自动收起（毫秒）。
 * 悬停 / 键盘聚焦在回响行上时暂停计时，移开后按剩余时间继续。
 */
export const ECHO_AUTO_COLLAPSE_MS = 6000

/** SW → content 的回响展示 DTO（不含完整 MemoryItem）。 */
export type CaptureEchoUiPresentation = {
  memoryItemId: string
  /** 打开目标（书签 URL 或 detail.html?id=） */
  openHref: string
  /** 相对时间主文案 */
  relativeTime: string
  /** 是否用附注槽位 */
  hasNote: boolean
  /** 截断后的附注或选区片段 */
  preview: string
  /** 命中档：0 附注 / 1 摘录 / 2 静默书签 */
  tier: 0 | 1 | 2
}

/**
 * 计算暂停后剩余收起时间（毫秒）。
 * deadline 已过 → 0；未武装 → 退回 fullMs。
 */
export function remainingEchoCollapseMs(input: {
  nowMs: number
  deadlineMs: number | null
  fullMs?: number
}): number {
  const fullMs = input.fullMs ?? ECHO_AUTO_COLLAPSE_MS
  if (input.deadlineMs === null) {
    return fullMs
  }
  return Math.max(0, input.deadlineMs - input.nowMs)
}

/**
 * 异步查库完成后是否仍应展示回响。
 * 存后窗口已过（工具条已收）或无命中 → 丢弃；不改保存主态。
 * `savedWindowOpen` = 存后停留窗口仍开（状态条可读），**不是**「卡片面板已打开」——
 * 普通划词无面板时窗口仍可为 true，命中后才开卡。
 */
export function planCaptureEchoUi<T extends object>(input: {
  savedWindowOpen: boolean
  presentation: T | null
}): { show: false } | { show: true; presentation: T } {
  if (!input.savedWindowOpen || !input.presentation) {
    return { show: false }
  }
  return { show: true, presentation: input.presentation }
}

/**
 * 回响卡展示后，工具条收起延迟与回响剩余收起时间同拍（不得卡开着条先消失）。
 */
export function toolbarHideDelayAfterEchoMs(echoRemainingMs: number): number {
  return Math.max(0, echoRemainingMs)
}
