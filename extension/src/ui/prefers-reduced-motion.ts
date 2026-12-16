/**
 * 减动效偏好：CSS / JS 滚动与动画共用判定。
 */

/** 当前是否 prefers-reduced-motion: reduce。 */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * JS scrollIntoView / scrollTo 的 behavior：减动效时强制 auto（瞬时）。
 */
export function resolveScrollBehavior(preferred: ScrollBehavior = 'smooth'): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : preferred
}
