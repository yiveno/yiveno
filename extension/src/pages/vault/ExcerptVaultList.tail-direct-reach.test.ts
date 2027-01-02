/**
 * 9-102-3 尾部直达 UI 反例测试：
 * 1. 19,962 条（~2 万）形态点置底：请求次数恒定为 1（非 ~100 次顺序翻页），到达真底部且末条可见
 * 2. 从尾部窗口向上滚动：按游标前插更前页，零重复零跳洞，保持虚拟占位收敛
 * 3. 中途切 tab（listResetKey 变化）：立即中止尾部直达，不串数据、不抢滚动、清进度提示
 * 4. 尾部窗口点置顶：走 jumpToHeadPage 回到头部首屏并 scrollTop=0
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
const TOTAL_20K = 19_962
const CLIENT_HEIGHT = 480

function makeRow(index: number): ExcerptVaultListRow {
  return {
    id: `item-${index}`,
    kind: 'bookmark',
    title: `Item #${index}`,
    subtitle: `https://example.com/p/${index}`,
    excerpt: '',
    note: '',
    href: `chrome-extension://test/detail.html?id=item-${index}`,
    sourceUrl: `https://example.com/p/${index}`,
    domain: 'example.com',
    savedAt: '2027-01-01T00:00:00.000Z',
    savedAtLabel: '2027-01-01',
    savedAtTitle: '2027-01-01 00:00',
    updatedAt: '2027-01-01T00:00:00.000Z'
  }
}

function makeSlice(start: number, count: number): ExcerptVaultListRow[] {
  return Array.from({ length: count }, (_, i) => makeRow(start + i))
}

async function flushFrames(count = 6): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 16))
  }
}

describe('9-102-3 ExcerptVaultList 尾部直达 UI 反例测试', () => {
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

  function bindVirtualScrollGeometry(scrollEl: HTMLElement) {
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
    return { scrollToSpy, getScrollTop: () => currentScrollTop, getScrollHeight }
  }

  it('19,962 条形态点置底：仅 1 次尾部直达请求（0 次顺序 loadMore），到达真底部且末条可见，向上滚动续载无重无漏，点置顶回首屏', async () => {
    const rows = shallowRef<ExcerptVaultListRow[]>(makeSlice(0, PAGE_SIZE))
    const hasMore = ref(true)
    const hasPrev = ref(false)
    const topPlaceholderCount = ref(0)
    const loadingPrev = ref(false)
    const loadMorePage = vi.fn(async () => undefined)

    const jumpToTailPage = vi.fn(async () => {
      await Promise.resolve()
      const tailStart = TOTAL_20K - PAGE_SIZE
      rows.value = makeSlice(tailStart, PAGE_SIZE)
      hasMore.value = false
      hasPrev.value = true
      topPlaceholderCount.value = tailStart
    })

    const loadPrev = vi.fn(async () => {
      if (loadingPrev.value || !hasPrev.value) return
      loadingPrev.value = true
      await Promise.resolve()
      const prevStart = Math.max(0, topPlaceholderCount.value - PAGE_SIZE)
      const fetchCount = topPlaceholderCount.value - prevStart
      const prefix = makeSlice(prevStart, fetchCount)
      rows.value = [...prefix, ...rows.value]
      topPlaceholderCount.value = prevStart
      hasPrev.value = prevStart > 0
      loadingPrev.value = false
    })

    const jumpToHeadPage = vi.fn(async () => {
      await Promise.resolve()
      rows.value = makeSlice(0, PAGE_SIZE)
      hasMore.value = true
      hasPrev.value = false
      topPlaceholderCount.value = 0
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
            hasPrev: hasPrev.value,
            topPlaceholderCount: topPlaceholderCount.value,
            loadingPrev: loadingPrev.value,
            totalCount: TOTAL_20K,
            listResetKey: 'all:',
            loadMorePage,
            jumpToTailPage,
            jumpToHeadPage,
            onLoadPrev: () => {
              void loadPrev()
            }
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    await nextTick()

    const scrollEl = root.querySelector<HTMLElement>('.excerpt-vault-scroll')!
    const { getScrollTop, getScrollHeight } = bindVirtualScrollGeometry(scrollEl)

    // 1. 点置底：请求次数严格为 1（非 ~100 次顺序翻页）
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')!.click()
    await flushFrames(8)

    expect(jumpToTailPage).toHaveBeenCalledTimes(1)
    expect(loadMorePage).not.toHaveBeenCalled()
    expect(rows.value).toHaveLength(PAGE_SIZE)
    expect(topPlaceholderCount.value).toBe(TOTAL_20K - PAGE_SIZE)
    expect(Math.abs(getScrollTop() - (getScrollHeight() - CLIENT_HEIGHT))).toBeLessThanOrEqual(2)
    expect(root.querySelector('[data-memory-item-id="item-19961"]')).toBeTruthy()

    // 2. 向上滚到当前尾部窗口顶缘，触发 loadPrev 向前接续
    const topEdgePx = topPlaceholderCount.value * 108
    scrollEl.scrollTop = topEdgePx + 100
    scrollEl.dispatchEvent(new Event('scroll'))
    await flushFrames(4)

    expect(loadPrev).toHaveBeenCalledTimes(1)
    expect(rows.value).toHaveLength(PAGE_SIZE * 2)
    expect(new Set(rows.value.map(r => r.id)).size).toBe(PAGE_SIZE * 2)
    expect(rows.value[0]?.id).toBe(`item-${TOTAL_20K - PAGE_SIZE * 2}`)
    expect(rows.value[rows.value.length - 1]?.id).toBe('item-19961')

    // 3. 在尾部窗口点置顶：走 jumpToHeadPage 回到首屏并到顶部
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')!.click()
    await flushFrames(8)

    expect(jumpToHeadPage).toHaveBeenCalledTimes(1)
    expect(topPlaceholderCount.value).toBe(0)
    expect(getScrollTop()).toBe(0)
    expect(root.querySelector('[data-memory-item-id="item-0"]')).toBeTruthy()
  })

  it('尾部直达中途切 tab（listResetKey 变化）：立即中止、清进度提示、不抢滚动', async () => {
    const rows = shallowRef<ExcerptVaultListRow[]>(makeSlice(0, PAGE_SIZE))
    const hasMore = ref(true)
    const listResetKey = ref('all:')
    const toast = useAppToast()

    let releaseTail!: () => void
    const tailGate = new Promise<void>(resolve => {
      releaseTail = resolve
    })
    const jumpToTailPage = vi.fn(async () => {
      await tailGate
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
            totalCount: TOTAL_20K,
            listResetKey: listResetKey.value,
            jumpToTailPage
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
    expect(jumpToTailPage).toHaveBeenCalledTimes(1)

    // 中途切 tab
    listResetKey.value = 'text_excerpt:'
    await nextTick()
    releaseTail()
    await flushFrames(4)

    expect(bottomBtn.disabled).toBe(false)
    expect(scrollToSpy).not.toHaveBeenCalled()
    expect(toast.toasts.value).toHaveLength(0)
  })
})
