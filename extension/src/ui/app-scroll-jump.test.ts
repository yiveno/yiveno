/**
 * AppScrollJump 纯逻辑：不可滚 / 一屏阈值显隐 / 贴边禁用 / 滚顶滚底 / reduced-motion。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SCROLL_JUMP_EDGE_THRESHOLD_PX,
  readAppScrollJumpGeometry,
  resolveAppScrollJumpMetrics,
  scrollAppJumpTargetToBottom,
  scrollAppJumpTargetToTop
} from '@/ui/app-scroll-jump'

describe('app-scroll-jump', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('不可滚：canScroll=false 且不显示', () => {
    expect(
      resolveAppScrollJumpMetrics({
        scrollTop: 0,
        clientHeight: 400,
        scrollHeight: 400,
        maxScrollTop: 0
      })
    ).toEqual({
      canScroll: false,
      visible: false,
      topDisabled: true,
      bottomDisabled: true
    })
  })

  it('可滚但距顶与距底都不足一屏：隐藏', () => {
    // 总溢出 300，一屏 400 → 无论位置两端都 < 一屏
    expect(
      resolveAppScrollJumpMetrics({
        scrollTop: 100,
        clientHeight: 400,
        scrollHeight: 700,
        maxScrollTop: 300
      })
    ).toMatchObject({
      canScroll: true,
      visible: false
    })
  })

  it('距底超过一屏：显示；在顶部时置顶段禁用', () => {
    const metrics = resolveAppScrollJumpMetrics({
      scrollTop: 0,
      clientHeight: 200,
      scrollHeight: 1000,
      maxScrollTop: 800
    })
    expect(metrics).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: true,
      bottomDisabled: false
    })
  })

  it('距顶超过一屏且贴底：显示；置底段禁用', () => {
    const metrics = resolveAppScrollJumpMetrics(
      {
        scrollTop: 800,
        clientHeight: 200,
        scrollHeight: 1000,
        maxScrollTop: 800
      },
      APP_SCROLL_JUMP_EDGE_THRESHOLD_PX
    )
    expect(metrics).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: false,
      bottomDisabled: true
    })
  })

  it('中部长内容两端皆超一屏：两段可点', () => {
    const metrics = resolveAppScrollJumpMetrics({
      scrollTop: 400,
      clientHeight: 200,
      scrollHeight: 1000,
      maxScrollTop: 800
    })
    expect(metrics).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: false,
      bottomDisabled: false
    })
  })

  it('readAppScrollJumpGeometry 读 HTMLElement', () => {
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollTop', { value: 12, configurable: true })
    Object.defineProperty(el, 'clientHeight', { value: 100, configurable: true })
    Object.defineProperty(el, 'scrollHeight', { value: 500, configurable: true })
    expect(readAppScrollJumpGeometry(el)).toEqual({
      scrollTop: 12,
      clientHeight: 100,
      scrollHeight: 500,
      maxScrollTop: 400
    })
  })

  it('scrollAppJumpTargetToTop / ToBottom 调元素 scrollTo', () => {
    const el = document.createElement('div')
    const scrollTo = vi.fn()
    Object.defineProperty(el, 'scrollHeight', { value: 900, configurable: true })
    el.scrollTo = scrollTo as HTMLElement['scrollTo']

    scrollAppJumpTargetToTop(el)
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    scrollAppJumpTargetToBottom(el)
    expect(scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'smooth' })
  })

  it('prefers-reduced-motion 时 behavior=auto', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => {
      return {
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      } as MediaQueryList
    })

    const el = document.createElement('div')
    const scrollTo = vi.fn()
    Object.defineProperty(el, 'scrollHeight', { value: 500, configurable: true })
    el.scrollTo = scrollTo as HTMLElement['scrollTo']

    scrollAppJumpTargetToTop(el)
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
  })

  it('document 目标走 window.scrollTo', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: 2000,
      configurable: true
    })
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true })

    scrollAppJumpTargetToTop('document')
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    scrollAppJumpTargetToBottom('document')
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'smooth', top: expect.any(Number) })
    )
  })
})
