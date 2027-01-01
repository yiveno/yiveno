// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearLocateExcerptHighlight,
  locateExcerptInPage
} from '@/content/selection-toolbar/locate-excerpt'

class FakeHighlight {
  ranges: AbstractRange[]
  constructor(...ranges: AbstractRange[]) {
    this.ranges = ranges
  }
}

describe('locateExcerptInPage', () => {
  let highlightsMap: Map<string, FakeHighlight>
  let scrollToSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    document.body.innerHTML = ''
    document.head.innerHTML = ''
    highlightsMap = new Map()
    scrollToSpy = vi.fn()

    vi.stubGlobal('Highlight', FakeHighlight)
    vi.stubGlobal('CSS', { highlights: highlightsMap })
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      writable: true,
      value: scrollToSpy
    })
  })

  afterEach(() => {
    clearLocateExcerptHighlight(document)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('命中：跨内联标签定位、高亮、滚动，不改原页面 DOM 且高亮可清除', async () => {
    document.body.innerHTML =
      '<article><p>Intro line.</p><p>Build <strong>local-first</strong> software that lasts.</p></article>'
    const originalBodyHtml = document.body.innerHTML

    const scrollIntoViewSpy = vi.fn()
    const targetParagraph = document.querySelectorAll('p')[1]!
    targetParagraph.scrollIntoView = scrollIntoViewSpy

    const result = await locateExcerptInPage({
      selectedText: 'Build local-first software that lasts.',
      doc: document,
      win: window,
      maxWaitMs: 200,
      retryIntervalMs: 20
    })

    expect(result.found).toBe(true)
    expect(result.matchCount).toBe(1)
    // 不修改原页面正文内容
    expect(document.body.innerHTML).toBe(originalBodyHtml)

    // 通过 CSS Highlight API 注册高亮
    const highlight = highlightsMap.get('yiveno-locate-excerpt')
    expect(highlight).toBeDefined()
    expect(highlight!.ranges).toHaveLength(1)
    expect((highlight!.ranges[0] as Range).toString()).toBe(
      'Build local-first software that lasts.'
    )

    // 滚动到位置（happy-dom 中 rect 为 0，走 scrollIntoView 或 scrollTo）
    expect(scrollIntoViewSpy.mock.calls.length + scrollToSpy.mock.calls.length).toBeGreaterThan(0)

    // 高亮可清除（Escape）
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(highlightsMap.has('yiveno-locate-excerpt')).toBe(false)
  })

  it('未命中：超过等待上限后诚实返回 found=false 并触发 onNotFound', async () => {
    document.body.innerHTML = '<main><p>This article was edited and old text is gone.</p></main>'
    const onNotFound = vi.fn()

    const result = await locateExcerptInPage({
      selectedText: 'Sentence that no longer exists on this page',
      doc: document,
      win: window,
      maxWaitMs: 60,
      retryIntervalMs: 15,
      maxAttempts: 4,
      onNotFound
    })

    expect(result.found).toBe(false)
    expect(onNotFound).toHaveBeenCalledTimes(1)
    expect(highlightsMap.has('yiveno-locate-excerpt')).toBe(false)
  })

  it('多命中：用 contextBefore + contextAfter 选中最接近的那一处', async () => {
    document.body.innerHTML = [
      '<section id="s1"><p>Section one intro. Shared key phrase here. Section one outro.</p></section>',
      '<section id="s2"><p>Section two unique before. Shared key phrase here. Section two unique after.</p></section>',
      '<section id="s3"><p>Section three intro. Shared key phrase here. Section three outro.</p></section>'
    ].join('')

    const s2Paragraph = document.querySelector('#s2 p')!
    const s2ScrollSpy = vi.fn()
    s2Paragraph.scrollIntoView = s2ScrollSpy

    const result = await locateExcerptInPage({
      selectedText: 'Shared key phrase here.',
      contextBefore: 'Section two unique before.',
      contextAfter: 'Section two unique after.',
      doc: document,
      win: window,
      maxWaitMs: 200
    })

    expect(result.found).toBe(true)
    expect(result.matchCount).toBe(3)
    const highlight = highlightsMap.get('yiveno-locate-excerpt')
    expect(highlight).toBeDefined()
    const range = highlight!.ranges[0] as Range
    expect(range.startContainer.parentElement?.closest('section')?.id).toBe('s2')
    expect(s2ScrollSpy.mock.calls.length + scrollToSpy.mock.calls.length).toBeGreaterThan(0)
  })

  it('SPA 延迟渲染：初始为空，异步挂载后通过 MutationObserver 命中并高亮', async () => {
    document.body.innerHTML = '<div id="app">Loading…</div>'
    const onNotFound = vi.fn()

    setTimeout(() => {
      const app = document.getElementById('app')
      if (app) {
        app.innerHTML =
          '<article><p>Hydrated SPA content: target highlight arrives later.</p></article>'
      }
    }, 35)

    const result = await locateExcerptInPage({
      selectedText: 'target highlight arrives later.',
      doc: document,
      win: window,
      maxWaitMs: 500,
      retryIntervalMs: 30,
      mutationDebounceMs: 10,
      maxAttempts: 20,
      onNotFound
    })

    expect(result.found).toBe(true)
    expect(onNotFound).not.toHaveBeenCalled()
    const highlight = highlightsMap.get('yiveno-locate-excerpt')
    expect(highlight).toBeDefined()
    expect((highlight!.ranges[0] as Range).toString()).toBe('target highlight arrives later.')

    // pointerdown 也可清除高亮
    document.dispatchEvent(new Event('pointerdown'))
    expect(highlightsMap.has('yiveno-locate-excerpt')).toBe(false)
  })
})
