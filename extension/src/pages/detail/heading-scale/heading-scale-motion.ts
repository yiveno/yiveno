/**
 * 标题刻度导航动效常量与滚动计划（纯函数；契约锁时长 / 直达分支）。
 */

/** hover 意图延迟（防误触）。 */
export const HEADING_SCALE_HOVER_INTENT_MS = 80 as const

/** 弹窗进入时长。 */
export const HEADING_SCALE_PANEL_ENTER_MS = 180 as const

/** 弹窗退出时长。 */
export const HEADING_SCALE_PANEL_LEAVE_MS = 120 as const

/** 刻度 hover 加长加深。 */
export const HEADING_SCALE_TICK_HOVER_MS = 150 as const

/** 平滑滚动时长上限。 */
export const HEADING_SCALE_SCROLL_MAX_MS = 600 as const

/** 落点高亮淡出。 */
export const HEADING_SCALE_LANDING_FLASH_MS = 800 as const

/** 滚动最短时长（有位移时）。 */
const HEADING_SCALE_SCROLL_MIN_MS = 160 as const

/** px → ms 近似斜率；远距被 MAX 封顶。 */
const HEADING_SCALE_SCROLL_MS_PER_PX = 0.45 as const

export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return 1 - (1 - x) ** 3
}

/**
 * 有动画时的滚动时长：随距离增长，封顶 `HEADING_SCALE_SCROLL_MAX_MS`。
 * 直达分支（无动画）调用方应传 duration=0 / behavior=auto，不走本函数结果。
 */
export function resolveHeadingScaleScrollDurationMs(distancePx: number): number {
  const abs = Math.abs(distancePx)
  if (abs < 1) {
    return 0
  }
  return Math.min(
    HEADING_SCALE_SCROLL_MAX_MS,
    Math.max(HEADING_SCALE_SCROLL_MIN_MS, Math.round(abs * HEADING_SCALE_SCROLL_MS_PER_PX))
  )
}

/**
 * 是否播刻度动效：动画总开关关或 Reduced Motion → false（弹窗直显、跳转直达、无落点高亮）。
 */
export function shouldAnimateHeadingScale(motionEnabled: boolean): boolean {
  return motionEnabled
}

/** 落点高亮 class（挂在标题节点；CSS 在 excerpt-markdown.css）。 */
export const HEADING_SCALE_LANDING_CLASS = 'ex-md-heading--scale-land' as const
