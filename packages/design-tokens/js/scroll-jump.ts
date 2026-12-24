/**
 * 滚动跳转胶囊 · 状态机纯逻辑（扩展 AppScrollJump / 官网 WebsiteScrollJump 共用）。
 * 几何常量见 scroll-jump-geometry.ts；CSS 见 css/scroll-jump.css。
 */

/** 贴顶/贴底判定阈值（px）。 */
export const SCROLL_JUMP_EDGE_THRESHOLD_PX = 96

/** 内容超出容器多少才算「可滚」（防亚像素抖动）。 */
export const SCROLL_JUMP_OVERFLOW_EPSILON_PX = 1

/** 环形进度 pathLength 归一化长度（与 SVG pathLength 一致）。 */
export const SCROLL_JUMP_RING_PATH_LENGTH = 100

/** 滚动目标：元素容器，或 document 视口（页面滚动）。 */
export type ScrollJumpTarget = HTMLElement | 'document'

export type ScrollJumpGeometry = {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  maxScrollTop: number
}

export type ScrollJumpMetrics = {
  /** 内容高于可视区 → 可挂载 */
  canScroll: boolean
  /** 可滚即显（与 canScroll 同真） */
  visible: boolean
  /** 已在顶部 → 置顶段禁用 */
  topDisabled: boolean
  /** 已在底部 → 置底段禁用 */
  bottomDisabled: boolean
}

/** 当前是否 prefers-reduced-motion: reduce。 */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** JS scrollTo behavior：减动效时强制 auto（瞬时）。 */
export function resolveScrollBehavior(preferred: ScrollBehavior = 'smooth'): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : preferred
}

/** 从目标读统一几何（document = 视口 + 文档高）。 */
export function readScrollJumpGeometry(target: ScrollJumpTarget | null): ScrollJumpGeometry | null {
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
 * @param edgeThresholdPx 贴边阈值；默认 SCROLL_JUMP_EDGE_THRESHOLD_PX
 */
export function resolveScrollJumpMetrics(
  geometry: ScrollJumpGeometry,
  edgeThresholdPx = SCROLL_JUMP_EDGE_THRESHOLD_PX
): ScrollJumpMetrics {
  const overflow = geometry.scrollHeight - geometry.clientHeight
  const canScroll = overflow > SCROLL_JUMP_OVERFLOW_EPSILON_PX
  if (!canScroll) {
    return { canScroll: false, visible: false, topDisabled: true, bottomDisabled: true }
  }

  const distanceFromTop = geometry.scrollTop
  const distanceFromBottom = Math.max(0, geometry.maxScrollTop - geometry.scrollTop)
  const visible = true
  const topDisabled = distanceFromTop < edgeThresholdPx
  const bottomDisabled = distanceFromBottom < edgeThresholdPx

  return { canScroll, visible, topDisabled, bottomDisabled }
}

/**
 * 滚动位置占比（0=顶，1=底）。
 * 比例公式仍为 scrollTop / range；贴边与 topDisabled/bottomDisabled 同阈值归 0/1，
 * 避免小可滚范围下几 px 初始偏移冒充进度（round linecap 端帽圆点）。
 * @param edgeThresholdPx 贴边阈值；默认 SCROLL_JUMP_EDGE_THRESHOLD_PX
 */
export function resolveScrollProgress(
  geometry: ScrollJumpGeometry,
  edgeThresholdPx = SCROLL_JUMP_EDGE_THRESHOLD_PX
): number {
  const range = geometry.scrollHeight - geometry.clientHeight
  if (range <= 0) {
    return 0
  }
  const distanceFromTop = geometry.scrollTop
  const distanceFromBottom = Math.max(0, geometry.maxScrollTop - geometry.scrollTop)
  if (distanceFromTop < edgeThresholdPx) {
    return 0
  }
  if (distanceFromBottom < edgeThresholdPx) {
    return 1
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

/**
 * progress → stroke-dasharray 已填段长度（空白段恒为 pathLength）。
 * 返回 0 时组件不得挂载进度 path（round linecap 零弧长会残留端帽圆点）。
 */
export function resolveScrollProgressDashLength(
  progress: number,
  pathLength = SCROLL_JUMP_RING_PATH_LENGTH
): number {
  const clamped = progress <= 0 ? 0 : progress >= 1 ? 1 : progress
  return clamped * pathLength
}

/** 平滑或瞬时滚到顶。 */
export function scrollJumpTargetToTop(target: ScrollJumpTarget | null): void {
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

/** 平滑或瞬时滚到底。 */
export function scrollJumpTargetToBottom(target: ScrollJumpTarget | null): void {
  if (target == null) {
    return
  }
  const behavior = resolveScrollBehavior('smooth')
  if (target === 'document') {
    const geometry = readScrollJumpGeometry('document')
    window.scrollTo({ top: geometry?.maxScrollTop ?? 0, behavior })
    return
  }
  target.scrollTo({ top: target.scrollHeight, behavior })
}
