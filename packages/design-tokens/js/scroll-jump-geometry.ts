/**
 * 滚动跳转胶囊 · 竖排几何（扩展 AppScrollJump / 官网 WebsiteScrollJump 共用）。
 * CSS 变量见 css/scroll-jump.css；SVG 环路径由此处数值生成，禁止两端各写一套。
 */

/** 单段热区边长（滚动跳转独立几何；不跟 AppIconButton 默认 32） */
export const SCROLL_JUMP_SEG_PX = 40

/** 段间分隔线厚度 */
export const SCROLL_JUMP_DIVIDER_PX = 1

/**
 * 竖排胶囊：宽 = 单段；高 = 两段 + 分隔。
 * 宽用字面量 40（与 SEG 同值），避免 knip Duplicate exports（同引用双名）。
 */
export const SCROLL_JUMP_CAPSULE_WIDTH_PX = 40
export const SCROLL_JUMP_CAPSULE_HEIGHT_PX = SCROLL_JUMP_SEG_PX * 2 + SCROLL_JUMP_DIVIDER_PX

/** 环线半宽（stroke 2.5 → 1.25） */
export const SCROLL_JUMP_RING_HALF_STROKE_PX = 1.25

/**
 * 环与胶囊间隙（对齐 --space-2xs = 4）。
 * shell padding = gap + halfStroke。
 */
export const SCROLL_JUMP_RING_GAP_PX = 4

export const SCROLL_JUMP_SHELL_PAD_PX = SCROLL_JUMP_RING_GAP_PX + SCROLL_JUMP_RING_HALF_STROKE_PX

export const SCROLL_JUMP_SHELL_WIDTH_PX =
  SCROLL_JUMP_CAPSULE_WIDTH_PX + 2 * SCROLL_JUMP_SHELL_PAD_PX

export const SCROLL_JUMP_SHELL_HEIGHT_PX =
  SCROLL_JUMP_CAPSULE_HEIGHT_PX + 2 * SCROLL_JUMP_SHELL_PAD_PX

/** SVG viewBox：`0 0 W H` */
export const SCROLL_JUMP_RING_VIEWBOX = `0 0 ${SCROLL_JUMP_SHELL_WIDTH_PX} ${SCROLL_JUMP_SHELL_HEIGHT_PX}`

/**
 * 竖排 stadium 环 path（顶中起顺时针；中心线距壳边 halfStroke）。
 * progress=0 时组件不挂载 progress path（round linecap 零弧端帽）。
 */
export function buildScrollJumpRingPath(): string {
  const inset = SCROLL_JUMP_RING_HALF_STROKE_PX
  const w = SCROLL_JUMP_SHELL_WIDTH_PX
  const h = SCROLL_JUMP_SHELL_HEIGHT_PX
  const left = inset
  const right = w - inset
  const top = inset
  const bottom = h - inset
  const radius = (right - left) / 2
  const cx = left + radius
  const straightTop = top + radius
  const straightBottom = bottom - radius
  return [
    `M ${cx} ${top}`,
    `A ${radius} ${radius} 0 0 1 ${right} ${straightTop}`,
    `V ${straightBottom}`,
    `A ${radius} ${radius} 0 0 1 ${left} ${straightBottom}`,
    `V ${straightTop}`,
    `A ${radius} ${radius} 0 0 1 ${cx} ${top}`
  ].join(' ')
}

export const SCROLL_JUMP_RING_PATH_D = buildScrollJumpRingPath()
