/**
 * AppScrollJump 纯逻辑：薄封装 design-tokens/scroll-jump（保留既有 APP_* 导出名）。
 */

import {
  SCROLL_JUMP_EDGE_THRESHOLD_PX,
  SCROLL_JUMP_OVERFLOW_EPSILON_PX,
  SCROLL_JUMP_RING_PATH_LENGTH,
  prefersReducedMotion,
  readScrollJumpGeometry,
  resolveScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength,
  scrollJumpTargetToBottom,
  scrollJumpTargetToTop,
  type ScrollJumpGeometry,
  type ScrollJumpMetrics,
  type ScrollJumpTarget
} from '@yiveno/design-tokens/scroll-jump'

/** 挂到滚动目标：container-type:scroll-state + 命名 scroll-timeline（见 scroll-jump.css） */
export const SCROLL_JUMP_SCROLLER_CLASS = 'scroll-jump-scroller'

/** @deprecated 请优先用 SCROLL_JUMP_EDGE_THRESHOLD_PX；保留别名兼容存量 import */
export const APP_SCROLL_JUMP_EDGE_THRESHOLD_PX = SCROLL_JUMP_EDGE_THRESHOLD_PX

/** @deprecated 同上 */
export const APP_SCROLL_JUMP_OVERFLOW_EPSILON_PX = SCROLL_JUMP_OVERFLOW_EPSILON_PX

export type AppScrollJumpTarget = ScrollJumpTarget
export type AppScrollJumpGeometry = ScrollJumpGeometry
export type AppScrollJumpMetrics = ScrollJumpMetrics

export const readAppScrollJumpGeometry = readScrollJumpGeometry
export const resolveAppScrollJumpMetrics = resolveScrollJumpMetrics
export { resolveScrollProgress, resolveScrollProgressDashLength }

export const APP_SCROLL_JUMP_RING_PATH_LENGTH = SCROLL_JUMP_RING_PATH_LENGTH

export const scrollAppJumpTargetToTop = scrollJumpTargetToTop
export const scrollAppJumpTargetToBottom = scrollJumpTargetToBottom

/** 测试/探针：当前是否会走瞬时跳（reduced-motion）。 */
export function appScrollJumpUsesInstantBehavior(): boolean {
  return prefersReducedMotion()
}
