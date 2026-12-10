/**
 * 颜色模式 View Transition：减动效 / 无 API 直切；有 API 时不阻塞。
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  runColorSchemeViewTransition,
  setThemeTransitionOrigin,
  THEME_VT_ACTIVE_CLASS,
  THEME_VT_ORIGIN_X_VAR,
  THEME_VT_ORIGIN_Y_VAR,
  THEME_VT_RADIUS_VAR
} from '@/infrastructure/ui/color-mode/theme-view-transition'

describe('theme-view-transition', () => {
  afterEach(() => {
    document.documentElement.classList.remove(THEME_VT_ACTIVE_CLASS)
    document.documentElement.style.removeProperty(THEME_VT_ORIGIN_X_VAR)
    document.documentElement.style.removeProperty(THEME_VT_ORIGIN_Y_VAR)
    document.documentElement.style.removeProperty(THEME_VT_RADIUS_VAR)
    vi.unstubAllGlobals()
    Reflect.deleteProperty(document, 'startViewTransition')
  })

  it('setThemeTransitionOrigin 写入圆心与半径 CSS 变量', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 })
    setThemeTransitionOrigin(100, 200)
    expect(document.documentElement.style.getPropertyValue(THEME_VT_ORIGIN_X_VAR)).toBe('100px')
    expect(document.documentElement.style.getPropertyValue(THEME_VT_ORIGIN_Y_VAR)).toBe('200px')
    const radius = document.documentElement.style.getPropertyValue(THEME_VT_RADIUS_VAR)
    expect(radius).toMatch(/^\d+px$/)
    expect(Number.parseInt(radius, 10)).toBeGreaterThan(0)
  })

  it('无 startViewTransition 时同步执行 update', () => {
    const update = vi.fn()
    runColorSchemeViewTransition(update)
    expect(update).toHaveBeenCalledTimes(1)
    expect(document.documentElement.classList.contains(THEME_VT_ACTIVE_CLASS)).toBe(false)
  })

  it('减动效时直切、不启 View Transition', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    const start = vi.fn()
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: start
    })
    const update = vi.fn()
    runColorSchemeViewTransition(update)
    expect(update).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()
  })

  it('有 API 时包一层且 finished 后摘 active class', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    let resolveFinished: () => void = () => undefined
    const finished = new Promise<void>(resolve => {
      resolveFinished = resolve
    })
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (update: () => void) => {
        update()
        return { finished }
      }
    })
    const update = vi.fn()
    runColorSchemeViewTransition(update)
    expect(update).toHaveBeenCalledTimes(1)
    expect(document.documentElement.classList.contains(THEME_VT_ACTIVE_CLASS)).toBe(true)
    resolveFinished()
    await finished
    await Promise.resolve()
    expect(document.documentElement.classList.contains(THEME_VT_ACTIVE_CLASS)).toBe(false)
  })
})
