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

  describe('formatScrollJumpBottomProgress', () => {
    it('分母已知正整数时返回 counted 且单调不回退、不超过 total', async () => {
      const { formatScrollJumpBottomProgress } = await import('@/ui/app-scroll-jump')
      expect(formatScrollJumpBottomProgress(200, 1558, 0)).toEqual({
        mode: 'counted',
        loaded: 200,
        total: 1558
      })
      expect(formatScrollJumpBottomProgress(150, 1558, 400)).toEqual({
        mode: 'counted',
        loaded: 400,
        total: 1558
      })
      expect(formatScrollJumpBottomProgress(1700, 1558, 400)).toEqual({
        mode: 'counted',
        loaded: 1558,
        total: 1558
      })
    })

    it('分母未知 / null / <=0 时返回 indeterminate（不编造数字）', async () => {
      const { formatScrollJumpBottomProgress } = await import('@/ui/app-scroll-jump')
      expect(formatScrollJumpBottomProgress(200, null)).toEqual({ mode: 'indeterminate' })
      expect(formatScrollJumpBottomProgress(200, undefined)).toEqual({ mode: 'indeterminate' })
      expect(formatScrollJumpBottomProgress(200, 0)).toEqual({ mode: 'indeterminate' })
      expect(formatScrollJumpBottomProgress(200, -10)).toEqual({ mode: 'indeterminate' })
      expect(formatScrollJumpBottomProgress(undefined, 1558)).toEqual({ mode: 'indeterminate' })
    })
  })

  describe('isUserScrollAbortKey', () => {
    it('滚动按键返回 true，非滚动键返回 false', async () => {
      const { isUserScrollAbortKey } = await import('@/ui/app-scroll-jump')
      for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']) {
        expect(isUserScrollAbortKey(key)).toBe(true)
      }
      for (const key of ['Enter', 'Escape', 'a', 'Tab']) {
        expect(isUserScrollAbortKey(key)).toBe(false)
      }
    })
  })

  describe('runPaginatedJumpToBottom', () => {
    it('循环续载剩余页直至 hasMore=false 并单调上报进度', async () => {
      const { runPaginatedJumpToBottom } = await import('@/ui/app-scroll-jump')
      const controller = new AbortController()
      let loaded = 200
      const total = 650
      const progressEvents: unknown[] = []

      const outcome = await runPaginatedJumpToBottom({
        signal: controller.signal,
        hasMore: () => loaded < total,
        loadNextPage: async () => {
          loaded = Math.min(total, loaded + 200)
        },
        getLoadedCount: () => loaded,
        getTotalCount: () => total,
        onProgress: progress => progressEvents.push(progress)
      })

      expect(outcome).toBe('completed')
      expect(loaded).toBe(650)
      expect(progressEvents).toEqual([
        { mode: 'counted', loaded: 200, total: 650 },
        { mode: 'counted', loaded: 400, total: 650 },
        { mode: 'counted', loaded: 600, total: 650 },
        { mode: 'counted', loaded: 650, total: 650 }
      ])
    })

    it('signal 中止时立刻退出循环返回 aborted', async () => {
      const { runPaginatedJumpToBottom } = await import('@/ui/app-scroll-jump')
      const controller = new AbortController()
      let calls = 0
      let loaded = 200

      const outcome = await runPaginatedJumpToBottom({
        signal: controller.signal,
        hasMore: () => loaded < 2000,
        loadNextPage: async () => {
          calls += 1
          loaded += 200
          if (calls === 2) {
            controller.abort()
          }
        },
        getLoadedCount: () => loaded,
        getTotalCount: () => 2000
      })

      expect(outcome).toBe('aborted')
      expect(calls).toBe(2)
    })

    it('续载报错或返回错误文案时返回 failed', async () => {
      const { runPaginatedJumpToBottom } = await import('@/ui/app-scroll-jump')
      const controller = new AbortController()
      let error = ''

      const outcome = await runPaginatedJumpToBottom({
        signal: controller.signal,
        hasMore: () => true,
        loadNextPage: async () => {
          error = 'network error'
        },
        getLoadedCount: () => 200,
        getTotalCount: () => 1000,
        getLoadError: () => error
      })

      expect(outcome).toBe('failed')
    })

    it('已加载条数停滞且 hasMore 仍为 true 时防死循环返回 failed', async () => {
      const { runPaginatedJumpToBottom } = await import('@/ui/app-scroll-jump')
      const controller = new AbortController()
      let calls = 0

      const outcome = await runPaginatedJumpToBottom({
        signal: controller.signal,
        hasMore: () => true,
        loadNextPage: async () => {
          calls += 1
        },
        getLoadedCount: () => 200,
        getTotalCount: () => 1000
      })

      expect(outcome).toBe('failed')
      expect(calls).toBe(1)
    })
  })

  describe('scrollAppJumpTargetToTrueBottom', () => {
    it('虚拟列表滚底后 scrollHeight 因实测行高动态增长时自动收敛到真底 ≤2px', async () => {
      const { scrollAppJumpTargetToTrueBottom } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      let currentScrollTop = 0
      let currentScrollHeight = 174_000
      const clientHeight = 480

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop,
        set: (v: number) => {
          currentScrollTop = Math.max(0, Math.min(v, currentScrollHeight - clientHeight))
        }
      })

      let pass = 0
      const scrollToSpy = vi.fn((options?: ScrollToOptions | number) => {
        const targetTop = typeof options === 'number' ? options : (options?.top ?? 0)
        currentScrollTop = Math.max(0, Math.min(targetTop, currentScrollHeight - clientHeight))
        pass += 1
        // 模拟 ResizeObserver 在前两轮滚底后把新渲染的末尾卡片实测行高回写，总高增长
        if (pass === 1) {
          currentScrollHeight = 175_400
        } else if (pass === 2) {
          currentScrollHeight = 175_960
        }
      })
      el.scrollTo = scrollToSpy as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTrueBottom(el, {
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(true)
      expect(scrollToSpy).toHaveBeenCalledTimes(3)
      expect(Math.abs(currentScrollTop - (currentScrollHeight - clientHeight))).toBeLessThanOrEqual(
        2
      )
    })

    it('signal 中止时立刻停止收敛并返回 false', async () => {
      const { scrollAppJumpTargetToTrueBottom } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      const controller = new AbortController()
      let currentScrollTop = 0
      let currentScrollHeight = 10_000
      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 500 })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop
      })
      el.scrollTo = vi.fn(() => {
        currentScrollTop = 9500
        currentScrollHeight = 12_000
        controller.abort()
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTrueBottom(el, {
        signal: controller.signal,
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(false)
    })
  })

  describe('scrollAppJumpTargetToTrueBottomSmooth', () => {
    it('距底超过一屏：先瞬时定位到距底约 1×clientHeight，再平滑滚底，RO 撑高后收敛校正到 ≤2px', async () => {
      const { scrollAppJumpTargetToTrueBottomSmooth } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      let currentScrollTop = 0
      let currentScrollHeight = 10_000
      const clientHeight = 500
      const calls: Array<{ top: number; behavior: ScrollBehavior | undefined }> = []

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop,
        set: (v: number) => {
          currentScrollTop = Math.max(0, Math.min(v, currentScrollHeight - clientHeight))
        }
      })

      el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
        const top = typeof options === 'number' ? options : (options?.top ?? 0)
        const behavior = typeof options === 'number' ? undefined : options?.behavior
        calls.push({ top, behavior })
        currentScrollTop = Math.max(0, Math.min(top, currentScrollHeight - clientHeight))
        // 模拟平滑段触发末尾卡片挂载，ResizeObserver 把总高撑大 420px
        if (behavior === 'smooth') {
          currentScrollHeight = 10_420
        }
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTrueBottomSmooth(el, {
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(true)
      // 1) 瞬时预定位到 maxScrollTop - clientHeight = 9500 - 500 = 9000
      expect(calls[0]).toEqual({ top: 9000, behavior: 'auto' })
      // 2) 最后一段平滑滚底
      expect(calls[1]).toEqual({ top: 10_000, behavior: 'smooth' })
      // 3) 平滑后 RO 撑高 420px，触发瞬时收敛校正补齐到真底
      expect(calls.length).toBeGreaterThanOrEqual(3)
      expect(calls[2]).toEqual({ top: 10_420, behavior: 'auto' })
      expect(Math.abs(currentScrollTop - (currentScrollHeight - clientHeight))).toBeLessThanOrEqual(
        2
      )
    })

    it('prefers-reduced-motion 时跳过平滑段，直接瞬时收敛（零 smooth 调用）', async () => {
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

      const { scrollAppJumpTargetToTrueBottomSmooth } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      let currentScrollTop = 0
      const currentScrollHeight = 10_000
      const clientHeight = 500
      const behaviors: Array<ScrollBehavior | undefined> = []

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop
      })

      el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
        const top = typeof options === 'number' ? options : (options?.top ?? 0)
        const behavior = typeof options === 'number' ? undefined : options?.behavior
        behaviors.push(behavior)
        currentScrollTop = Math.max(0, Math.min(top, currentScrollHeight - clientHeight))
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTrueBottomSmooth(el, {
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(true)
      expect(behaviors.length).toBeGreaterThanOrEqual(1)
      expect(behaviors.every(b => b === 'auto')).toBe(true)
      expect(Math.abs(currentScrollTop - (currentScrollHeight - clientHeight))).toBeLessThanOrEqual(
        2
      )
    })

    it('平滑段中途被 signal 中止时立即退出，不执行收敛校正', async () => {
      const { scrollAppJumpTargetToTrueBottomSmooth } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      const controller = new AbortController()
      let currentScrollTop = 0
      let currentScrollHeight = 10_000
      const clientHeight = 500
      const behaviors: Array<ScrollBehavior | undefined> = []

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop
      })

      el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
        const top = typeof options === 'number' ? options : (options?.top ?? 0)
        const behavior = typeof options === 'number' ? undefined : options?.behavior
        behaviors.push(behavior)
        currentScrollTop = Math.max(0, Math.min(top, currentScrollHeight - clientHeight))
        if (behavior === 'smooth') {
          currentScrollHeight = 12_000
          controller.abort()
        }
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTrueBottomSmooth(el, {
        signal: controller.signal,
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(false)
      expect(behaviors).toEqual(['auto', 'smooth'])
    })
  })

  describe('scrollAppJumpTargetToTopSmooth（与置底对称）', () => {
    it('距顶超过一屏：先瞬时定位到 1×clientHeight，再平滑滚到 0，与置底共用同参', async () => {
      const { APP_SCROLL_JUMP_SMOOTH_SEGMENT, scrollAppJumpTargetToTopSmooth } =
        await import('@/ui/app-scroll-jump')
      expect(APP_SCROLL_JUMP_SMOOTH_SEGMENT.preStageViewportMultiplier).toBe(1)
      expect(APP_SCROLL_JUMP_SMOOTH_SEGMENT.smoothTimeoutMs).toBeGreaterThanOrEqual(300)
      expect(APP_SCROLL_JUMP_SMOOTH_SEGMENT.smoothTimeoutMs).toBeLessThanOrEqual(450)
      expect(APP_SCROLL_JUMP_SMOOTH_SEGMENT.tolerancePx).toBe(2)

      const el = document.createElement('div')
      let currentScrollTop = 9500
      const currentScrollHeight = 10_000
      const clientHeight = 500
      const calls: Array<{ top: number; behavior: ScrollBehavior | undefined }> = []

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop
      })

      el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
        const top = typeof options === 'number' ? options : (options?.top ?? 0)
        const behavior = typeof options === 'number' ? undefined : options?.behavior
        calls.push({ top, behavior })
        currentScrollTop = Math.max(0, Math.min(top, currentScrollHeight - clientHeight))
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTopSmooth(el, {
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(true)
      // 1) 瞬时预定位到 1×clientHeight = 500
      expect(calls[0]).toEqual({ top: 500, behavior: 'auto' })
      // 2) 最后一段平滑滚到 0
      expect(calls[1]).toEqual({ top: 0, behavior: 'smooth' })
      expect(calls).toHaveLength(2)
      expect(currentScrollTop).toBe(0)
    })

    it('距顶不足一屏：不先跳，直接单次平滑到 0', async () => {
      const { scrollAppJumpTargetToTopSmooth } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      let currentScrollTop = 320
      const currentScrollHeight = 10_000
      const clientHeight = 500
      const calls: Array<{ top: number; behavior: ScrollBehavior | undefined }> = []

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop
      })

      el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
        const top = typeof options === 'number' ? options : (options?.top ?? 0)
        const behavior = typeof options === 'number' ? undefined : options?.behavior
        calls.push({ top, behavior })
        currentScrollTop = Math.max(0, Math.min(top, currentScrollHeight - clientHeight))
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTopSmooth(el, {
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(true)
      expect(calls).toEqual([{ top: 0, behavior: 'smooth' }])
      expect(currentScrollTop).toBe(0)
    })

    it('prefers-reduced-motion 时置顶直接瞬时到 0（零 smooth 调用）', async () => {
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

      const { scrollAppJumpTargetToTopSmooth } = await import('@/ui/app-scroll-jump')
      const el = document.createElement('div')
      let currentScrollTop = 9500
      const currentScrollHeight = 10_000
      const clientHeight = 500
      const calls: Array<{ top: number; behavior: ScrollBehavior | undefined }> = []

      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
      Object.defineProperty(el, 'scrollHeight', {
        configurable: true,
        get: () => currentScrollHeight
      })
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => currentScrollTop
      })

      el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
        const top = typeof options === 'number' ? options : (options?.top ?? 0)
        const behavior = typeof options === 'number' ? undefined : options?.behavior
        calls.push({ top, behavior })
        currentScrollTop = Math.max(0, Math.min(top, currentScrollHeight - clientHeight))
      }) as unknown as HTMLElement['scrollTo']

      const reached = await scrollAppJumpTargetToTopSmooth(el, {
        waitForLayout: async () => undefined
      })

      expect(reached).toBe(true)
      expect(calls).toEqual([{ top: 0, behavior: 'auto' }])
      expect(currentScrollTop).toBe(0)
    })
  })
})
