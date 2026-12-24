/**
 * AppScrollJump 纯逻辑：不可滚不挂 / 可滚即显 / 贴边禁用 / 滚顶滚底 / reduced-motion。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SCROLL_JUMP_EDGE_THRESHOLD_PX,
  appScrollJumpUsesInstantBehavior,
  readAppScrollJumpGeometry,
  resolveAppScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength,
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

  it('总高约两屏、滚到中段（两端均不足一屏）：可滚即 visible', () => {
    // clientHeight=400、scrollHeight=800 → maxScroll=400；中段 scrollTop=200 时距顶/底均 < 一屏
    const metrics = resolveAppScrollJumpMetrics({
      scrollTop: 200,
      clientHeight: 400,
      scrollHeight: 800,
      maxScrollTop: 400
    })
    expect(metrics).toEqual({
      canScroll: true,
      visible: true,
      topDisabled: false,
      bottomDisabled: false
    })
  })

  it('可滚且在顶部：visible；置顶段禁用', () => {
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

  it('可滚且贴底：visible；置底段禁用', () => {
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

  it('可滚中段长内容：visible；两段可点', () => {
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

    expect(appScrollJumpUsesInstantBehavior()).toBe(true)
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

  describe('resolveScrollProgressDashLength', () => {
    it('progress=0 → dash 0；>0 有弧长；1 → 满环', () => {
      expect(resolveScrollProgressDashLength(0)).toBe(0)
      expect(resolveScrollProgressDashLength(-0.1)).toBe(0)
      expect(resolveScrollProgressDashLength(0.5)).toBe(50)
      expect(resolveScrollProgressDashLength(1)).toBe(100)
      expect(resolveScrollProgressDashLength(1.2)).toBe(100)
    })
  })

  describe('resolveScrollProgress', () => {
    it('顶部 0、中间真实比例、底部 1', () => {
      expect(
        resolveScrollProgress({
          scrollTop: 0,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(0)
      expect(
        resolveScrollProgress({
          scrollTop: 400,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(0.5)
      expect(
        resolveScrollProgress({
          scrollTop: 800,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(1)
    })

    it('小偏移归零（与 topDisabled 同阈值）；贴底满格；中间不改公式', () => {
      // 小可滚范围：几 px 偏移若按 raw 比例会可见，须贴边归零
      expect(
        resolveScrollProgress({
          scrollTop: 8,
          clientHeight: 400,
          scrollHeight: 520,
          maxScrollTop: 120
        })
      ).toBe(0)
      expect(
        resolveScrollProgress({
          scrollTop: 95,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(0)
      // 阈值外：真实比例
      expect(
        resolveScrollProgress({
          scrollTop: 400,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(0.5)
      // 距底 < 阈值 → 满格
      expect(
        resolveScrollProgress({
          scrollTop: 720,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(1)
      expect(
        resolveScrollProgress({
          scrollTop: 110,
          clientHeight: 400,
          scrollHeight: 520,
          maxScrollTop: 120
        })
      ).toBe(1)
    })

    it('overscroll 上下钳制到 0..1', () => {
      expect(
        resolveScrollProgress({
          scrollTop: -20,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(0)
      expect(
        resolveScrollProgress({
          scrollTop: 900,
          clientHeight: 200,
          scrollHeight: 1000,
          maxScrollTop: 800
        })
      ).toBe(1)
    })

    it('分母为零返回 0', () => {
      expect(
        resolveScrollProgress({
          scrollTop: 0,
          clientHeight: 400,
          scrollHeight: 400,
          maxScrollTop: 0
        })
      ).toBe(0)
      expect(
        resolveScrollProgress({
          scrollTop: 10,
          clientHeight: 500,
          scrollHeight: 400,
          maxScrollTop: 0
        })
      ).toBe(0)
    })
  })
})
