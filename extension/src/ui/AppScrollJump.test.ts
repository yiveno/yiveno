/**
 * AppScrollJump：常驻挂载；目标挂 scroll-jump-scroller；点击滚顶/滚底。
 * 显隐 / 贴边禁用 = CSS scroll-state；进度环 = JS resolveScrollProgress（0 不挂 path）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppScrollJump from '@/ui/AppScrollJump.vue'
import { SCROLL_JUMP_SCROLLER_CLASS } from '@/ui/app-scroll-jump'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

describe('AppScrollJump.vue', () => {
  const mounts: App[] = []

  afterEach(() => {
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    document.body.replaceChildren()
    document.documentElement.classList.remove(SCROLL_JUMP_SCROLLER_CLASS)
    vi.restoreAllMocks()
  })

  function mountJump(target: HTMLElement | 'document' | null): {
    root: HTMLElement
  } {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const targetRef = ref<HTMLElement | 'document' | null>(target)
    const app = createApp({
      setup() {
        return () =>
          h(AppScrollJump, {
            target: targetRef.value
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    return { root }
  }

  function makeScrollEl(geometry?: {
    scrollTop?: number
    clientHeight?: number
    scrollHeight?: number
  }): HTMLElement {
    const el = document.createElement('div')
    let scrollTop = geometry?.scrollTop ?? 0
    const clientHeight = geometry?.clientHeight ?? 400
    let scrollHeight = geometry?.scrollHeight ?? 400
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = Math.max(0, Math.min(value, Math.max(0, scrollHeight - clientHeight)))
      }
    })
    Object.defineProperty(el, 'clientHeight', {
      configurable: true,
      get: () => clientHeight
    })
    Object.defineProperty(el, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeight,
      set: (value: number) => {
        scrollHeight = value
      }
    })
    // 真底收敛循环读 scrollTop；mock 须同步更新，否则会打满 maxPasses=10
    el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
      const top = typeof options === 'number' ? options : (options?.top ?? 0)
      scrollTop = Math.max(0, Math.min(top, Math.max(0, scrollHeight - clientHeight)))
    }) as unknown as HTMLElement['scrollTo']
    return el
  }

  it('常驻挂载；宿主 style 为 position:fixed 且默认 inset token', async () => {
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host).toBeTruthy()
    expect(host?.style.position).toBe('fixed')
    expect(host?.style.right).toBe('var(--space-md)')
    expect(host?.style.bottom).toBe('var(--space-lg)')
  })

  it('挂载时给目标挂 scroll-jump-scroller；卸载卸类', async () => {
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    expect(el.classList.contains(SCROLL_JUMP_SCROLLER_CLASS)).toBe(true)
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    root.remove()
    expect(el.classList.contains(SCROLL_JUMP_SCROLLER_CLASS)).toBe(false)
  })

  it('document 目标挂到 documentElement', async () => {
    mountJump('document')
    await nextTick()
    expect(document.documentElement.classList.contains(SCROLL_JUMP_SCROLLER_CLASS)).toBe(true)
  })

  it('点击置底调用 scrollTo（超过一屏先预定位再平滑）', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')?.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 600, behavior: 'auto' })
    )
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 1000, behavior: 'smooth' })
    )
    expect(el.scrollTop).toBe(800)
  })

  it('点击置顶调用 scrollTo（超过一屏先预定位到一屏再平滑到 0）', async () => {
    const el = makeScrollEl({ scrollTop: 400, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')?.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 200, behavior: 'auto' })
    )
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 0, behavior: 'smooth' })
    )
    expect(el.scrollTop).toBe(0)
  })

  it('点击置顶（距顶不足一屏）：不先跳，直接平滑到 0', async () => {
    const el = makeScrollEl({ scrollTop: 150, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')?.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()
    expect(el.scrollTo).toHaveBeenCalledTimes(1)
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 0, behavior: 'smooth' })
    )
    expect(el.scrollTop).toBe(0)
  })

  it('不可滚：宿主 inert，消除幽灵 Tab 焦点', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 })
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host?.hasAttribute('inert')).toBe(true)
  })

  it('可滚：宿主不 inert', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host?.hasAttribute('inert')).toBe(false)
  })

  it('初始 progress=0：环 track 在、progress path 不挂（无端帽圆点）', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 400, scrollHeight: 520 })
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')).toBeNull()
  })

  it('小偏移仍归零：progress path 不挂', async () => {
    const el = makeScrollEl({ scrollTop: 8, clientHeight: 400, scrollHeight: 520 })
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')).toBeNull()
  })

  it('中间真实比例：挂 progress path 且 dash 非满环', async () => {
    const el = makeScrollEl({ scrollTop: 400, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const progress = root.querySelector<SVGPathElement>(
      '[data-testid="app-scroll-jump-ring-progress"]'
    )
    expect(progress).toBeTruthy()
    expect(progress?.getAttribute('stroke-dasharray')).toBe('50 100')
  })

  it('贴底满格：dash 满环', async () => {
    const el = makeScrollEl({ scrollTop: 720, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const progress = root.querySelector<SVGPathElement>(
      '[data-testid="app-scroll-jump-ring-progress"]'
    )
    expect(progress).toBeTruthy()
    expect(progress?.getAttribute('stroke-dasharray')).toBe('100 100')
  })

  it('源码契约：显隐/贴边仍 CSS scroll-state；进度走 resolveScrollProgress；inert 跟 canScroll；禁 MutationObserver / animation-timeline', () => {
    const vue = readFileSync(resolve(import.meta.dirname, 'AppScrollJump.vue'), 'utf8')
    expect(vue).not.toMatch(/MutationObserver/)
    expect(vue).toMatch(/resolveScrollProgress/)
    expect(vue).toMatch(/resolveAppScrollJumpMetrics/)
    expect(vue).toMatch(/:inert="jumpInert/)
    expect(vue).toMatch(/SCROLL_JUMP_SCROLLER_CLASS|scroll-jump-scroller/)
    expect(vue).toMatch(/ringDashLength > 0/)
    const css = readFileSync(
      resolve(import.meta.dirname, '../../../packages/design-tokens/css/scroll-jump.css'),
      'utf8'
    )
    expect(css).toMatch(/@container scroll-jump scroll-state\(scrollable:\s*y\)/)
    expect(css).not.toMatch(/animation-timeline\s*:/)
    expect(css).not.toMatch(/@keyframes\s+scroll-jump-ring-fill/)
    expect(css).toMatch(/scroll-state\(scrollable:\s*top\)/)
    expect(css).toMatch(/scroll-state\(scrollable:\s*bottom\)/)
  })

  it('分页置底：hasMore=true 时禁用置底钮（icon 保留）、显示进度、全载完再滚底', async () => {
    const { resetAppToastStateForTests, useAppToast } = await import('@/ui/use-app-toast')
    resetAppToastStateForTests()
    const toast = useAppToast()

    let currentScrollTop = 0
    let currentScrollHeight = 1000
    const clientHeight = 200
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => currentScrollTop,
      set: (value: number) => {
        currentScrollTop = Math.max(
          0,
          Math.min(value, Math.max(0, currentScrollHeight - clientHeight))
        )
      }
    })
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientHeight })
    Object.defineProperty(el, 'scrollHeight', {
      configurable: true,
      get: () => currentScrollHeight
    })
    el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
      const top = typeof options === 'number' ? options : (options?.top ?? 0)
      currentScrollTop = Math.max(0, Math.min(top, Math.max(0, currentScrollHeight - clientHeight)))
    }) as unknown as HTMLElement['scrollTo']

    const hasMore = ref(true)
    const loadedCount = ref(200)
    const totalCount = ref<number | null>(600)
    const loadingMore = ref(false)
    let releaseFirstPage!: () => void
    const firstPageGate = new Promise<void>(done => {
      releaseFirstPage = done
    })
    const loadMorePage = vi.fn(async () => {
      loadingMore.value = true
      if (loadedCount.value === 200) {
        await firstPageGate
      }
      loadedCount.value += 200
      currentScrollHeight += 1000
      if (loadedCount.value >= 600) {
        hasMore.value = false
      }
      loadingMore.value = false
    })

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(AppScrollJump, {
            target: el,
            hasMore: hasMore.value,
            loadedCount: loadedCount.value,
            totalCount: totalCount.value,
            loadingMore: loadingMore.value,
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const bottomBtn = root.querySelector<HTMLButtonElement>(
      '[data-testid="app-scroll-jump-bottom"]'
    )
    expect(bottomBtn).toBeTruthy()
    bottomBtn!.click()
    await nextTick()

    // 续载中：禁用态 + icon 不消失 + 进度 toast 出现 + 尚未滚底
    expect(bottomBtn!.disabled).toBe(true)
    expect(bottomBtn!.getAttribute('aria-busy')).toBe('true')
    expect(bottomBtn!.querySelector('svg')).toBeTruthy()
    expect(toast.toasts.value[0]?.tone).toBe('progress')
    expect(el.scrollTo).not.toHaveBeenCalled()

    releaseFirstPage()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()

    expect(loadMorePage).toHaveBeenCalledTimes(2)
    expect(bottomBtn!.disabled).toBe(false)
    expect(toast.toasts.value).toHaveLength(0)
    // 分段平滑到达：先瞬时预定位到距底约一屏（2600），再平滑滚到最终 scrollHeight（3000）
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 2600, behavior: 'auto' })
    )
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 3000, behavior: 'smooth' })
    )
    expect(Math.abs(currentScrollTop - (currentScrollHeight - clientHeight))).toBeLessThanOrEqual(2)
    resetAppToastStateForTests()
  })

  it('prefers-reduced-motion：置底与置顶均直接瞬时到达，不触发 behavior:smooth', async () => {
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

    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 3000 })
    const loadMorePage = vi.fn(async () => undefined)
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(AppScrollJump, {
            target: el,
            hasMore: false,
            loadedCount: 600,
            totalCount: 600,
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()

    const scrollToMock = el.scrollTo as unknown as ReturnType<typeof vi.fn>
    expect(Math.abs(el.scrollTop - (el.scrollHeight - el.clientHeight))).toBeLessThanOrEqual(2)

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')!.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()

    expect(el.scrollTop).toBe(0)
    const behaviors = scrollToMock.mock.calls.map(
      call => (call[0] as ScrollToOptions | undefined)?.behavior
    )
    expect(behaviors.length).toBeGreaterThanOrEqual(2)
    expect(behaviors.every(b => b === 'auto')).toBe(true)
  })

  it('分页置底：用户滚轮中断续载，不抢滚动位置', async () => {
    const { resetAppToastStateForTests, useAppToast } = await import('@/ui/use-app-toast')
    resetAppToastStateForTests()
    const toast = useAppToast()

    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const hasMore = ref(true)
    const loadedCount = ref(200)
    let releasePage!: () => void
    const loadMorePage = vi.fn(
      () =>
        new Promise<void>(done => {
          releasePage = () => {
            loadedCount.value += 200
            done()
          }
        })
    )

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(AppScrollJump, {
            target: el,
            hasMore: hasMore.value,
            loadedCount: loadedCount.value,
            totalCount: 1000,
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await nextTick()

    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))
    releasePage()
    await new Promise(done => setTimeout(done, 20))
    await nextTick()

    expect(loadMorePage).toHaveBeenCalledTimes(1)
    expect(el.scrollTo).not.toHaveBeenCalled()
    expect(toast.toasts.value).toHaveLength(0)
    resetAppToastStateForTests()
  })

  it('分页置底：续载失败诚实提示 error 并停在当前底部', async () => {
    const { resetAppToastStateForTests, useAppToast } = await import('@/ui/use-app-toast')
    resetAppToastStateForTests()
    const toast = useAppToast()

    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const hasMore = ref(true)
    const loadMoreError = ref('')
    const loadMorePage = vi.fn(async () => {
      loadMoreError.value = 'Network failed'
    })

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(AppScrollJump, {
            target: el,
            hasMore: hasMore.value,
            loadedCount: 200,
            totalCount: 1000,
            loadMoreError: loadMoreError.value,
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()

    expect(toast.toasts.value[0]?.tone).toBe('error')
    expect(toast.toasts.value[0]?.message).toBe('Network failed')
    expect(el.scrollTo).toHaveBeenCalled()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 1000, behavior: 'auto' })
    )
    resetAppToastStateForTests()
  })

  it('置顶中止：用户滚轮立即中止，不再发出平滑到 0', async () => {
    const el = makeScrollEl({ scrollTop: 800, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')!.click()
    // 预定位刚发出，平滑段尚未启动前用户滚轮介入
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
    await new Promise(done => setTimeout(done, 80))
    await nextTick()

    const scrollToMock = el.scrollTo as unknown as ReturnType<typeof vi.fn>
    const calls = scrollToMock.mock.calls.map(call => call[0] as ScrollToOptions)
    expect(calls).toEqual([{ top: 200, behavior: 'auto' }])
    expect(calls.some(call => call.top === 0)).toBe(false)
  })

  it('置顶中止：点置底立即中止进行中的置顶平滑段并转为置底', async () => {
    const el = makeScrollEl({ scrollTop: 800, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')!.click()
    // 置顶预定位后尚未平滑到 0 时立刻点置底
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await new Promise(done => setTimeout(done, 80))
    await nextTick()

    const scrollToMock = el.scrollTo as unknown as ReturnType<typeof vi.fn>
    const calls = scrollToMock.mock.calls.map(call => call[0] as ScrollToOptions)
    expect(calls.some(call => call.top === 0 && call.behavior === 'smooth')).toBe(false)
    expect(calls.some(call => call.top === 1000 && call.behavior === 'smooth')).toBe(true)
    expect(el.scrollTop).toBe(800)
  })
})
