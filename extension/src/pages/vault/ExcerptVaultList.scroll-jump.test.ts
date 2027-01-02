/**
 * 2-102-4 验收测试：游标分页 2200 条（每页 200）点置底到达真底部、
 * hasMore=false 单次滚动、续载中途切 tab 中止且零报错。
 */
import { createApp, h, nextTick, ref, shallowRef, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ExcerptVaultList from '@/pages/vault/ExcerptVaultList.vue'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import { resetAppToastStateForTests, useAppToast } from '@/ui/use-app-toast'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, substitutions?: string | string[]) => {
    if (!substitutions) return key
    const list = Array.isArray(substitutions) ? substitutions : [substitutions]
    return `${key}:${list.join('/')}`
  }
}))

vi.mock('@/pages/vault/use-bookmark-og-preview-virtual-list', () => ({
  useBookmarkOgPreviewVirtualList: () => ({
    previewObjectUrlFor: () => null
  })
}))

const PAGE_SIZE = 200
const TOTAL_ITEMS = 2200
const CLIENT_HEIGHT = 480

function makeRows(startIndex: number, count: number): ExcerptVaultListRow[] {
  const result: ExcerptVaultListRow[] = []
  for (let i = startIndex; i < startIndex + count; i += 1) {
    result.push({
      id: `item-${i}`,
      kind: 'bookmark',
      title: `Bookmark Title #${i}`,
      subtitle: `https://example.com/p/${i}`,
      excerpt: '',
      note: '',
      href: `chrome-extension://test/detail.html?id=item-${i}`,
      sourceUrl: `https://example.com/p/${i}`,
      domain: 'example.com',
      savedAt: '2027-01-01T00:00:00.000Z',
      savedAtLabel: '2027-01-01',
      savedAtTitle: '2027-01-01 00:00',
      updatedAt: '2027-01-01T00:00:00.000Z'
    })
  }
  return result
}

async function flushFrames(count = 4): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 16))
  }
}

describe('ExcerptVaultList 置底按钮游标分页验收', () => {
  const mounts: App[] = []
  let originalIO: typeof globalThis.IntersectionObserver | undefined
  let originalRO: typeof globalThis.ResizeObserver | undefined
  let originalChrome: unknown

  beforeEach(() => {
    resetAppToastStateForTests()
    originalIO = globalThis.IntersectionObserver
    originalRO = globalThis.ResizeObserver
    originalChrome = (globalThis as Record<string, unknown>).chrome
    ;(globalThis as Record<string, unknown>).chrome = {
      runtime: {
        getURL: (path: string) => `chrome-extension://test/${path.replace(/^\//, '')}`
      }
    }
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    document.body.replaceChildren()
    resetAppToastStateForTests()
    if (originalIO) globalThis.IntersectionObserver = originalIO
    if (originalRO) globalThis.ResizeObserver = originalRO
    if (originalChrome === undefined) {
      delete (globalThis as Record<string, unknown>).chrome
    } else {
      ;(globalThis as Record<string, unknown>).chrome = originalChrome
    }
    vi.restoreAllMocks()
  })

  function bindVirtualScrollGeometry(scrollEl: HTMLElement): {
    scrollToSpy: ReturnType<typeof vi.fn>
    getScrollTop: () => number
    getScrollHeight: () => number
  } {
    let currentScrollTop = 0
    const getScrollHeight = (): number => {
      const spacer = scrollEl.querySelector<HTMLElement>('.excerpt-vault-spacer')
      const parsed = spacer ? Number.parseFloat(spacer.style.height || '0') : 0
      return Number.isFinite(parsed) && parsed > 0 ? parsed : CLIENT_HEIGHT
    }

    Object.defineProperty(scrollEl, 'clientHeight', {
      configurable: true,
      get: () => CLIENT_HEIGHT
    })
    Object.defineProperty(scrollEl, 'scrollHeight', {
      configurable: true,
      get: () => getScrollHeight()
    })
    Object.defineProperty(scrollEl, 'scrollTop', {
      configurable: true,
      get: () => currentScrollTop,
      set: (value: number) => {
        const maxTop = Math.max(0, getScrollHeight() - CLIENT_HEIGHT)
        currentScrollTop = Math.max(0, Math.min(value, maxTop))
      }
    })

    const scrollToSpy = vi.fn((options?: ScrollToOptions | number) => {
      const targetTop = typeof options === 'number' ? options : (options?.top ?? 0)
      const behavior = typeof options === 'number' ? undefined : options?.behavior
      const maxTop = Math.max(0, getScrollHeight() - CLIENT_HEIGHT)
      currentScrollTop = Math.max(0, Math.min(targetTop, maxTop))
      scrollEl.dispatchEvent(new Event('scroll'))
      if (behavior === 'smooth') {
        queueMicrotask(() => {
          scrollEl.dispatchEvent(new Event('scrollend'))
        })
      }
    })
    scrollEl.scrollTo = scrollToSpy as unknown as HTMLElement['scrollTo']

    return {
      scrollToSpy,
      getScrollTop: () => currentScrollTop,
      getScrollHeight
    }
  }

  it('2200 条分页数据（每页 200）点置底：循环续载全量并到达真底部且最后一项可见', async () => {
    const allRows = makeRows(0, TOTAL_ITEMS)
    const rows = shallowRef<ExcerptVaultListRow[]>(allRows.slice(0, PAGE_SIZE))
    const hasMore = ref(true)
    const loadingMore = ref(false)
    const totalCount = ref<number | null>(TOTAL_ITEMS)
    const listResetKey = ref('all:')
    const progressHistory: string[] = []
    const toast = useAppToast()

    const loadMorePage = vi.fn(async () => {
      loadingMore.value = true
      await Promise.resolve()
      const nextEnd = Math.min(TOTAL_ITEMS, rows.value.length + PAGE_SIZE)
      rows.value = allRows.slice(0, nextEnd)
      hasMore.value = nextEnd < TOTAL_ITEMS
      loadingMore.value = false
      const msg = toast.toasts.value[0]?.message
      if (msg) {
        progressHistory.push(msg)
      }
    })

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: rows.value,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            hasMore: hasMore.value,
            loadingMore: loadingMore.value,
            totalCount: totalCount.value,
            listResetKey: listResetKey.value,
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { scrollToSpy, getScrollTop, getScrollHeight } = bindVirtualScrollGeometry(scrollEl)

    const bottomBtn = root.querySelector<HTMLButtonElement>(
      '[data-testid="app-scroll-jump-bottom"]'
    )!
    expect(bottomBtn.querySelector('svg')).toBeTruthy()
    bottomBtn.click()
    await flushFrames(8)

    // 共 11 页：首屏 200 + 续载 10 页 = 2200
    expect(loadMorePage).toHaveBeenCalledTimes(10)
    expect(rows.value).toHaveLength(TOTAL_ITEMS)
    expect(hasMore.value).toBe(false)
    expect(progressHistory.length).toBeGreaterThan(0)
    expect(progressHistory[0]).toContain('ui_scroll_to_bottom_progress_counted')
    expect(toast.toasts.value).toHaveLength(0)

    // 最终 scrollTop 到达 scrollHeight - clientHeight 容差内，且触发了分段平滑段
    const maxScrollTop = getScrollHeight() - CLIENT_HEIGHT
    expect(maxScrollTop).toBeGreaterThan(200_000)
    expect(Math.abs(getScrollTop() - maxScrollTop)).toBeLessThanOrEqual(2)
    const behaviors = scrollToSpy.mock.calls.map(
      call => (call[0] as ScrollToOptions | undefined)?.behavior
    )
    expect(behaviors[0]).toBe('auto')
    expect(behaviors).toContain('smooth')

    // 最后一项（item-2199）在虚拟列表可见窗口内渲染
    const lastItemEl = root.querySelector<HTMLElement>('[data-memory-item-id="item-2199"]')
    expect(lastItemEl).toBeTruthy()
  })

  it('hasMore=false 时直接单次平滑滚底，不触发续载', async () => {
    const rows = shallowRef<ExcerptVaultListRow[]>(makeRows(0, 120))
    const loadMorePage = vi.fn(async () => undefined)

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: rows.value,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            hasMore: false,
            loadingMore: false,
            totalCount: 120,
            listResetKey: 'all:',
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { scrollToSpy, getScrollTop, getScrollHeight } = bindVirtualScrollGeometry(scrollEl)

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await flushFrames(3)

    expect(loadMorePage).not.toHaveBeenCalled()
    const behaviors = scrollToSpy.mock.calls.map(
      call => (call[0] as ScrollToOptions | undefined)?.behavior
    )
    expect(behaviors).toContain('smooth')
    expect(Math.abs(getScrollTop() - (getScrollHeight() - CLIENT_HEIGHT))).toBeLessThanOrEqual(2)
    expect(root.querySelector('[data-memory-item-id="item-119"]')).toBeTruthy()
  })

  it('续载中途切 tab（listResetKey 变化）：中止循环且不报错、不抢滚动', async () => {
    const allRows = makeRows(0, TOTAL_ITEMS)
    const rows = shallowRef<ExcerptVaultListRow[]>(allRows.slice(0, PAGE_SIZE))
    const hasMore = ref(true)
    const loadingMore = ref(false)
    const listResetKey = ref('all:')
    const toast = useAppToast()

    let releaseSecondPage!: () => void
    const secondPageGate = new Promise<void>(resolve => {
      releaseSecondPage = resolve
    })

    const loadMorePage = vi.fn(async () => {
      loadingMore.value = true
      if (rows.value.length === PAGE_SIZE * 2) {
        await secondPageGate
      }
      const nextEnd = Math.min(TOTAL_ITEMS, rows.value.length + PAGE_SIZE)
      rows.value = allRows.slice(0, nextEnd)
      hasMore.value = nextEnd < TOTAL_ITEMS
      loadingMore.value = false
    })

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: rows.value,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            hasMore: hasMore.value,
            loadingMore: loadingMore.value,
            totalCount: TOTAL_ITEMS,
            listResetKey: listResetKey.value,
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { scrollToSpy } = bindVirtualScrollGeometry(scrollEl)

    const bottomBtn = root.querySelector<HTMLButtonElement>(
      '[data-testid="app-scroll-jump-bottom"]'
    )!
    bottomBtn.click()
    await flushFrames(2)

    expect(bottomBtn.disabled).toBe(true)
    expect(loadMorePage).toHaveBeenCalledTimes(2)

    // 切 tab：listResetKey 变化
    listResetKey.value = 'text_excerpt:'
    await nextTick()
    releaseSecondPage()
    await flushFrames(3)

    expect(loadMorePage).toHaveBeenCalledTimes(2)
    expect(bottomBtn.disabled).toBe(false)
    expect(scrollToSpy).not.toHaveBeenCalled()
    expect(toast.toasts.value).toHaveLength(0)
  })

  it('真机等价回归：1611 条变高摘录游标分页 + ResizeObserver 动态增高 + 哨兵并发，点置底到达真底部 ≤2px 且最后一条可见', async () => {
    const REAL_TOTAL = 1611
    const MEASURED_EXCERPT_STRIDE_PX = 188
    const baseRow = makeRows(0, 1)[0]!
    const excerptRows: ExcerptVaultListRow[] = Array.from({ length: REAL_TOTAL }, (_, i) => ({
      ...baseRow,
      id: `stress-${String(i).padStart(5, '0')}`,
      kind: 'text_excerpt',
      title: `Stress ${String(i).padStart(5, '0')}`,
      subtitle: `Stress excerpt body #${i}`,
      excerpt: `Long multi-line excerpt content for stress item ${i} that renders taller than initial 108px estimate.`,
      note: i % 3 === 0 ? `Note on item ${i}` : ''
    }))

    // 模拟真实 ResizeObserver：每当摘录行挂载进虚拟窗口，回写实测高 188px（> 估高 108px）；
    // 并记录最后一项回调，模拟平滑滚底后末尾卡片因字体/笔记二次撑高（260px）触发收敛校正。
    let smoothHasFired = false
    let lastRowLateGrowthFired = false
    let triggerLastRowLateGrowth: (() => void) | null = null
    const fireLastRowLateGrowthOnce = () => {
      if (lastRowLateGrowthFired || !triggerLastRowLateGrowth) {
        return
      }
      lastRowLateGrowthFired = true
      triggerLastRowLateGrowth()
    }
    globalThis.ResizeObserver = class {
      private cb: ResizeObserverCallback
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb
      }
      observe(target: Element) {
        if (target instanceof HTMLElement && target.dataset.memoryItemId) {
          const emitHeight = (height: number) => {
            this.cb(
              [
                {
                  target,
                  contentRect: { height } as DOMRectReadOnly,
                  borderBoxSize: [{ blockSize: height, inlineSize: 600 }]
                } as unknown as ResizeObserverEntry
              ],
              this as unknown as ResizeObserver
            )
          }
          queueMicrotask(() => {
            if (!lastRowLateGrowthFired || target.dataset.memoryItemId !== 'stress-01610') {
              emitHeight(MEASURED_EXCERPT_STRIDE_PX)
            }
            if (smoothHasFired && target.dataset.memoryItemId === 'stress-01610') {
              fireLastRowLateGrowthOnce()
            }
          })
          if (target.dataset.memoryItemId === 'stress-01610') {
            triggerLastRowLateGrowth = () => emitHeight(260)
          }
        }
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver

    // 捕获哨兵 IO 回调以便模拟哨兵与置底循环并发续页
    const sentinelCallbacks: IntersectionObserverCallback[] = []
    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        sentinelCallbacks.push(cb)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver
    const triggerSentinel = () => {
      const cb = sentinelCallbacks[sentinelCallbacks.length - 1]
      cb?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    }

    const rows = shallowRef<ExcerptVaultListRow[]>(excerptRows.slice(0, PAGE_SIZE))
    const hasMore = ref(true)
    const loadingMore = ref(false)
    const loadingMoreError = ref('')
    const totalCount = ref<number | null>(REAL_TOTAL)
    const toast = useAppToast()
    const progressToastIds = new Set<number>()
    const progressMessages: string[] = []

    // 复刻 Vault.vue 共享在途 Promise 的 loadMoreExcerpts 语义
    let inFlight: Promise<void> | null = null
    let actualPageFetches = 0
    const loadMorePage = vi.fn(async () => {
      if (inFlight) {
        return inFlight
      }
      if (!hasMore.value) {
        return
      }
      loadingMore.value = true
      let task: Promise<void> | null = null
      task = (async () => {
        actualPageFetches += 1
        await new Promise(resolve => setTimeout(resolve, 4))
        const nextEnd = Math.min(REAL_TOTAL, rows.value.length + PAGE_SIZE)
        rows.value = excerptRows.slice(0, nextEnd)
        hasMore.value = nextEnd < REAL_TOTAL
        const activeToast = toast.toasts.value[0]
        if (activeToast && activeToast.tone === 'progress') {
          progressToastIds.add(activeToast.id)
          progressMessages.push(activeToast.message)
        }
      })().finally(() => {
        loadingMore.value = false
        if (inFlight === task) {
          inFlight = null
        }
      })
      inFlight = task
      return task
    })

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: rows.value,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            hasMore: hasMore.value,
            loadingMore: loadingMore.value,
            loadingMoreError: loadingMoreError.value,
            totalCount: totalCount.value,
            listResetKey: 'all:',
            loadMorePage,
            onLoadMore: () => {
              void loadMorePage()
            }
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { scrollToSpy, getScrollTop, getScrollHeight } = bindVirtualScrollGeometry(scrollEl)
    // 平滑段结束（scrollend）时触发末条二次 RO 撑高，验证平滑后收敛校正兜底生效
    scrollEl.addEventListener(
      'scrollend',
      () => {
        smoothHasFired = true
        fireLastRowLateGrowthOnce()
      },
      { once: true }
    )

    // 先由哨兵触发一页并发续载（模拟用户刚接近哨兵或哨兵已忙时点击置底）
    triggerSentinel()
    expect(loadingMore.value).toBe(true)

    const bottomBtn = root.querySelector<HTMLButtonElement>(
      '[data-testid="app-scroll-jump-bottom"]'
    )!
    bottomBtn.click()
    // 按钮自身上的 pointerdown / touchstart 不得误触发中止
    bottomBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    bottomBtn.dispatchEvent(new Event('touchstart', { bubbles: true }))

    // 续载中途再模拟哨兵并发触发一次
    await new Promise(resolve => setTimeout(resolve, 10))
    triggerSentinel()

    await flushFrames(24)

    // 1611 条 = 首屏 200 + 8 页续载（全量加载，无误判失败）
    expect(actualPageFetches).toBe(8)
    expect(rows.value).toHaveLength(REAL_TOTAL)
    expect(hasMore.value).toBe(false)
    expect(loadingMoreError.value).toBe('')
    // 进度 tips 全程保住同一 id（不重置入场动画）且有 counted 进度
    expect(progressToastIds.size).toBe(1)
    expect(progressMessages.length).toBeGreaterThan(0)
    expect(progressMessages.some(msg => msg.includes('/1611'))).toBe(true)
    // 完成后 toast 已清理且无 error toast
    expect(toast.toasts.value).toHaveLength(0)

    // 断言平滑段被触发，且平滑结束后 RO 行高回写触发收敛校正补齐
    const behaviors = scrollToSpy.mock.calls.map(
      call => (call[0] as ScrollToOptions | undefined)?.behavior
    )
    const smoothIndex = behaviors.indexOf('smooth')
    expect(behaviors[0]).toBe('auto')
    expect(smoothIndex).toBeGreaterThan(0)
    expect(lastRowLateGrowthFired).toBe(true)
    expect(behaviors.slice(smoothIndex + 1)).toContain('auto')

    // 实测高回写后仍稳定收敛到真底部 ≤2px
    const maxScrollTop = getScrollHeight() - CLIENT_HEIGHT
    expect(Math.abs(getScrollTop() - maxScrollTop)).toBeLessThanOrEqual(2)
    // 第 1611 条（stress-01610）在虚拟列表可见窗口内渲染
    const lastItemEl = root.querySelector<HTMLElement>('[data-memory-item-id="stress-01610"]')
    expect(lastItemEl).toBeTruthy()
  })

  it('prefers-reduced-motion：点置底走瞬时收敛，不触发 behavior:smooth，仍到达真底部 ≤2px', async () => {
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

    const rows = shallowRef<ExcerptVaultListRow[]>(makeRows(0, 600))
    const loadMorePage = vi.fn(async () => undefined)

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: rows.value,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            hasMore: false,
            loadingMore: false,
            totalCount: 600,
            listResetKey: 'all:',
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { scrollToSpy, getScrollTop, getScrollHeight } = bindVirtualScrollGeometry(scrollEl)

    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await flushFrames(8)

    expect(Math.abs(getScrollTop() - (getScrollHeight() - CLIENT_HEIGHT))).toBeLessThanOrEqual(2)
    expect(root.querySelector('[data-memory-item-id="item-599"]')).toBeTruthy()

    // 同用例再点置顶，断言 reduced-motion 下置顶同样瞬时到 0、零 smooth
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')!.click()
    await flushFrames(8)

    const behaviors = scrollToSpy.mock.calls.map(
      call => (call[0] as ScrollToOptions | undefined)?.behavior
    )
    expect(behaviors.length).toBeGreaterThanOrEqual(2)
    expect(behaviors.every(b => b === 'auto')).toBe(true)
    expect(getScrollTop()).toBe(0)
    expect(root.querySelector('[data-memory-item-id="item-0"]')).toBeTruthy()
  })

  it('从底部置顶：对称预定位到 1×clientHeight 再平滑到 0，与置底同参且最终 scrollTop=0', async () => {
    const { APP_SCROLL_JUMP_SMOOTH_SEGMENT } = await import('@/ui/app-scroll-jump')
    const rows = shallowRef<ExcerptVaultListRow[]>(makeRows(0, 600))
    const loadMorePage = vi.fn(async () => undefined)

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: rows.value,
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            hasMore: false,
            loadingMore: false,
            totalCount: 600,
            listResetKey: 'all:',
            loadMorePage
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { scrollToSpy, getScrollTop, getScrollHeight } = bindVirtualScrollGeometry(scrollEl)

    // 先置底到达真底部
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await flushFrames(8)
    const bottomCalls = [...scrollToSpy.mock.calls]
    expect(Math.abs(getScrollTop() - (getScrollHeight() - CLIENT_HEIGHT))).toBeLessThanOrEqual(2)
    const bottomPreStageTop = (bottomCalls[0]?.[0] as ScrollToOptions | undefined)?.top ?? -1
    const bottomSmoothDistance = getScrollHeight() - CLIENT_HEIGHT - bottomPreStageTop
    expect(bottomSmoothDistance).toBe(
      CLIENT_HEIGHT * APP_SCROLL_JUMP_SMOOTH_SEGMENT.preStageViewportMultiplier
    )

    // 清空记录，再从底部点置顶
    scrollToSpy.mockClear()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')!.click()
    await flushFrames(8)

    const topCalls = scrollToSpy.mock.calls.map(call => call[0] as ScrollToOptions)
    // 1) 瞬时预定位到 1×clientHeight（与置底平滑段距离完全相同）
    expect(topCalls[0]).toEqual({
      top: CLIENT_HEIGHT * APP_SCROLL_JUMP_SMOOTH_SEGMENT.preStageViewportMultiplier,
      behavior: 'auto'
    })
    // 2) 平滑滚到 0
    expect(topCalls[1]).toEqual({ top: 0, behavior: 'smooth' })
    expect(topCalls[0]!.top).toBe(bottomSmoothDistance)
    expect(getScrollTop()).toBe(0)
    expect(root.querySelector('[data-memory-item-id="item-0"]')).toBeTruthy()
  })
})
