/**
 * AppScrollJump 纯逻辑：显隐 / 段禁用 / 读几何 / 滚顶滚底。
 * 滚动目标由调用方传入（HTMLElement 或 document 视口），组件不猜容器。
 */

import { prefersReducedMotion, resolveScrollBehavior } from '@/ui/prefers-reduced-motion'

/** 贴顶/贴底判定阈值（px）；与既有 Side Panel 黏边量级同档。 */
export const APP_SCROLL_JUMP_EDGE_THRESHOLD_PX = 96

/** 内容超出容器多少才算「可滚」（防亚像素抖动）。 */
export const APP_SCROLL_JUMP_OVERFLOW_EPSILON_PX = 1

/** 滚动目标：元素容器，或 document 视口（页面滚动）。 */
export type AppScrollJumpTarget = HTMLElement | 'document'

export type AppScrollJumpGeometry = {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  maxScrollTop: number
}

export type AppScrollJumpMetrics = {
  /** 内容高于可视区 → 可挂载 */
  canScroll: boolean
  /**
   * 距顶或距底至少一端超过约一屏才显示。
   * 可滚但两端都不足一屏 → 隐藏（仍可挂载，由 UI 用 opacity 收）。
   */
  visible: boolean
  /** 已在顶部 → 置顶段禁用 */
  topDisabled: boolean
  /** 已在底部 → 置底段禁用 */
  bottomDisabled: boolean
}

/** 从目标读统一几何（document = 视口 + 文档高）。 */
export function readAppScrollJumpGeometry(
  target: AppScrollJumpTarget | null
): AppScrollJumpGeometry | null {
  if (target == null) {
    return null
  }
  if (target === 'document') {
    const scrolling = document.scrollingElement ?? document.documentElement
    const clientHeight = window.innerHeight
    const scrollHeight = Math.max(
      scrolling.scrollHeight,
      document.documentElement.scrollHeight,
      document.body?.scrollHeight ?? 0
    )
    const scrollTop = window.scrollY || scrolling.scrollTop || 0
    const maxScrollTop = Math.max(0, scrollHeight - clientHeight)
    return { scrollTop, clientHeight, scrollHeight, maxScrollTop }
  }
  const scrollTop = target.scrollTop
  const clientHeight = target.clientHeight
  const scrollHeight = target.scrollHeight
  const maxScrollTop = Math.max(0, scrollHeight - clientHeight)
  return { scrollTop, clientHeight, scrollHeight, maxScrollTop }
}

/**
 * 由几何算显隐与段禁用。
 * @param edgeThresholdPx 贴边阈值；默认 APP_SCROLL_JUMP_EDGE_THRESHOLD_PX
 */
export function resolveAppScrollJumpMetrics(
  geometry: AppScrollJumpGeometry,
  edgeThresholdPx = APP_SCROLL_JUMP_EDGE_THRESHOLD_PX
): AppScrollJumpMetrics {
  const overflow = geometry.scrollHeight - geometry.clientHeight
  const canScroll = overflow > APP_SCROLL_JUMP_OVERFLOW_EPSILON_PX
  if (!canScroll) {
    return { canScroll: false, visible: false, topDisabled: true, bottomDisabled: true }
  }

  const oneScreen = Math.max(1, geometry.clientHeight)
  const distanceFromTop = geometry.scrollTop
  const distanceFromBottom = Math.max(0, geometry.maxScrollTop - geometry.scrollTop)
  const visible = distanceFromTop >= oneScreen || distanceFromBottom >= oneScreen
  const topDisabled = distanceFromTop < edgeThresholdPx
  const bottomDisabled = distanceFromBottom < edgeThresholdPx

  return { canScroll, visible, topDisabled, bottomDisabled }
}

/**
 * 滚动位置占比（0=顶，1=底）。
 * 分母 = scrollHeight - clientHeight；≤0 时返回 0；结果钳制到 [0, 1]。
 */
export function resolveScrollProgress(geometry: AppScrollJumpGeometry): number {
  const range = geometry.scrollHeight - geometry.clientHeight
  if (range <= 0) {
    return 0
  }
  const raw = geometry.scrollTop / range
  if (raw <= 0) {
    return 0
  }
  if (raw >= 1) {
    return 1
  }
  return raw
}

/** 环形进度 pathLength 归一化长度（与 SVG pathLength 一致）。 */
export const APP_SCROLL_JUMP_RING_PATH_LENGTH = 100

/** progress → stroke-dasharray 已填段长度（空白段恒为 pathLength）。 */
export function resolveScrollProgressDashLength(
  progress: number,
  pathLength = APP_SCROLL_JUMP_RING_PATH_LENGTH
): number {
  const clamped = progress <= 0 ? 0 : progress >= 1 ? 1 : progress
  return clamped * pathLength
}

/** 平滑或瞬时滚到顶（尊重 prefers-reduced-motion）。 */
export function scrollAppJumpTargetToTop(target: AppScrollJumpTarget | null): void {
  if (target == null) {
    return
  }
  const behavior = resolveScrollBehavior('smooth')
  if (target === 'document') {
    window.scrollTo({ top: 0, behavior })
    return
  }
  target.scrollTo({ top: 0, behavior })
}

/** 平滑或瞬时滚到底（尊重 prefers-reduced-motion）。 */
export function scrollAppJumpTargetToBottom(target: AppScrollJumpTarget | null): void {
  if (target == null) {
    return
  }
  const behavior = resolveScrollBehavior('smooth')
  if (target === 'document') {
    const geometry = readAppScrollJumpGeometry('document')
    window.scrollTo({ top: geometry?.maxScrollTop ?? 0, behavior })
    return
  }
  target.scrollTo({ top: target.scrollHeight, behavior })
}

/** 测试/探针：当前是否会走瞬时跳（reduced-motion）。 */
export function appScrollJumpUsesInstantBehavior(): boolean {
  return prefersReducedMotion()
}
