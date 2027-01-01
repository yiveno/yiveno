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
      const maxTop = Math.max(0, getScrollHeight() - CLIENT_HEIGHT)
      currentScrollTop = Math.max(0, Math.min(targetTop, maxTop))
      scrollEl.dispatchEvent(new Event('scroll'))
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

    // 最终 scrollTop 到达 scrollHeight - clientHeight 容差内
    const maxScrollTop = getScrollHeight() - CLIENT_HEIGHT
    expect(maxScrollTop).toBeGreaterThan(200_000)
    expect(Math.abs(getScrollTop() - maxScrollTop)).toBeLessThanOrEqual(2)
    expect(scrollToSpy).toHaveBeenCalledTimes(1)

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
    expect(scrollToSpy).toHaveBeenCalledTimes(1)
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
})
