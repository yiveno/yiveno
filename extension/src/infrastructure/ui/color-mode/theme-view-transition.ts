/**
 * 颜色模式切换：圆形扩散 View Transition（扩展页 document）。
 * 不支持 / 减动效 → 调用方直接改 DOM，无闪错色；不 await，不抢焦点。
 */

import { prefersReducedMotion } from '@/infrastructure/ui/prefers-reduced-motion'

/** 扩散圆心与半径 CSS 变量（挂 documentElement）。 */
export const THEME_VT_ORIGIN_X_VAR = '--yiveno-theme-vt-x' as const
export const THEME_VT_ORIGIN_Y_VAR = '--yiveno-theme-vt-y' as const
export const THEME_VT_RADIUS_VAR = '--yiveno-theme-vt-r' as const

/** 过渡进行中标记类（CSS 仅在此类下改 ::view-transition-*）。 */
export const THEME_VT_ACTIVE_CLASS = 'yiveno-theme-vt-active' as const

type ViewTransitionLike = {
  finished: Promise<unknown>
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (update: () => void) => ViewTransitionLike
}

/** 按点击/焦点中心写扩散原点；半径盖住视口对角。 */
export function setThemeTransitionOrigin(clientX: number, clientY: number): void {
  if (typeof document === 'undefined') {
    return
  }
  const root = document.documentElement
  const w = window.innerWidth || root.clientWidth || 0
  const h = window.innerHeight || root.clientHeight || 0
  const x = Math.max(0, Math.min(clientX, w))
  const y = Math.max(0, Math.min(clientY, h))
  const radius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y))
  root.style.setProperty(THEME_VT_ORIGIN_X_VAR, `${Math.round(x)}px`)
  root.style.setProperty(THEME_VT_ORIGIN_Y_VAR, `${Math.round(y)}px`)
  root.style.setProperty(THEME_VT_RADIUS_VAR, `${Math.ceil(radius)}px`)
}

/** 从元素几何中心写扩散原点（键盘切换无 clientX 时）。 */
export function setThemeTransitionOriginFromElement(element: Element): void {
  const rect = element.getBoundingClientRect()
  setThemeTransitionOrigin(rect.left + rect.width / 2, rect.top + rect.height / 2)
}

/**
 * 在支持且未减动效时，用 View Transitions 包一层 DOM 更新；否则同步执行。
 * **不**返回 Promise：动画不阻塞后续交互。
 */
export function runColorSchemeViewTransition(update: () => void): void {
  if (typeof document === 'undefined') {
    update()
    return
  }
  const doc = document as DocumentWithViewTransition
  if (prefersReducedMotion() || typeof doc.startViewTransition !== 'function') {
    update()
    return
  }

  const root = document.documentElement
  root.classList.add(THEME_VT_ACTIVE_CLASS)
  try {
    const transition = doc.startViewTransition(() => {
      update()
    })
    void transition.finished.finally(() => {
      root.classList.remove(THEME_VT_ACTIVE_CLASS)
    })
  } catch {
    root.classList.remove(THEME_VT_ACTIVE_CLASS)
    update()
  }
}
