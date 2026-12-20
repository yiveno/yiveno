/**
 * AppAnimatedNumber 辅助：时长常量与 i18n 哨兵拆分。
 * 滚动动画由 CSS @property + transition + counter() 承担（见组件）。
 */

/** 滚动时长（约 300ms；与组件 CSS transition 对齐）。 */
export const ANIMATED_NUMBER_DURATION_MS = 300

/** ease-out cubic：快起慢收（单测 / 文档对照保留）。 */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return 1 - (1 - clamped) ** 3
}

/**
 * 从 from 滚到 to 的整数插值（t∈[0,1]）。
 * t=0 → from；t=1 → to。CSS 路径不调用；保留供契约对照。
 */
export function interpolateAnimatedNumber(from: number, to: number, t: number): number {
  if (from === to) {
    return to
  }
  return Math.round(from + (to - from) * easeOutCubic(t))
}

/**
 * 将含单一占位符的 i18n 格式化结果按哨兵拆成前后缀。
 * 用于把数字槽位换成可动画组件，不改 message key。
 */
export function splitI18nAroundSubstitution(
  formatted: string,
  sentinel: string
): { prefix: string; suffix: string } {
  const index = formatted.indexOf(sentinel)
  if (index < 0) {
    return { prefix: formatted, suffix: '' }
  }
  return {
    prefix: formatted.slice(0, index),
    suffix: formatted.slice(index + sentinel.length)
  }
}
