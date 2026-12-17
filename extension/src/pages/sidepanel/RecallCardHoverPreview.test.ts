/**
 * RecallCardHoverPreview：摘录卡查图优先 sourceUrl（card.url 常为 detail.html）。
 * 无图 / 加载中 / missing → 零浮层；有图才挂 aside。
 * 用 createApp + 响应式 wrapper（仓内尚无 @vue/test-utils）。
 */
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'
import RecallCardHoverPreview from '@/pages/sidepanel/RecallCardHoverPreview.vue'

const getPagePreviewMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  getPagePreview: (...args: unknown[]) => getPagePreviewMock(...args)
}))

vi.mock('@/infrastructure/browser/chrome-favicon', () => ({
  getChromeFaviconUrl: (pageUrl: string) => `mock-favicon://${pageUrl}`
}))

function emptyParts(): RecallCardModel['titleParts'] {
  return []
}

function baseCard(
  partial: Partial<RecallCardModel> & Pick<RecallCardModel, 'id' | 'itemKind' | 'typeLabel'>
): RecallCardModel {
  return {
    title: 'Sample title',
    subtitle: '',
    url: 'https://example.com/page',
    titleParts: emptyParts(),
    subtitleParts: emptyParts(),
    excerptParts: emptyParts(),
    noteParts: emptyParts(),
    ...partial
  }
}

type PreviewProps = {
  card: RecallCardModel
  visible: boolean
  anchorRect: DOMRect | null
  panelRect: DOMRect | null
}

type MountResult = {
  app: App
  root: HTMLElement
  state: PreviewProps
  presence: { present: boolean }
}

function mountPreview(initial: Partial<PreviewProps> & { card: RecallCardModel }): MountResult {
  const state = reactive<PreviewProps>({
    card: initial.card,
    visible: initial.visible ?? false,
    anchorRect: initial.anchorRect ?? new DOMRect(20, 100, 320, 80),
    panelRect: initial.panelRect ?? new DOMRect(0, 0, 360, 800)
  })
  const presence = reactive({ present: false })
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(RecallCardHoverPreview, {
          card: state.card,
          visible: state.visible,
          anchorRect: state.anchorRect,
          panelRect: state.panelRect,
          onLayerPresenceChange: (present: boolean) => {
            presence.present = present
          }
        })
    }
  })
  app.mount(root)
  return { app, root, state, presence }
}

async function showPreview(state: PreviewProps): Promise<void> {
  state.visible = true
  await nextTick()
  // loadPreview 为 async；再等一拍让 getPagePreview 结算
  await Promise.resolve()
  await nextTick()
}

describe('RecallCardHoverPreview 查图 URL', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    getPagePreviewMock.mockReset()
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test${path}`
      },
      i18n: {
        getUILanguage: () => 'en',
        getMessage: (key: string) => key
      }
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function previewDataUrlOk(label = 'jpeg'): {
    ok: true
    dataUrl: string
    width: number
    height: number
  } {
    // 最小合法 JPEG data URL 前缀 + 可区分 payload（非真图，仅测接线）
    const payload = btoa(label)
    return {
      ok: true,
      dataUrl: `data:image/jpeg;base64,${payload}`,
      width: 800,
      height: 500
    }
  }

  it('摘录卡：detail.html + sourceUrl → getPagePreview(sourceUrl)，dataUrl 后 ready', async () => {
    const sourceUrl = 'https://news.example.com/article/1'
    getPagePreviewMock.mockResolvedValue(previewDataUrlOk())
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-1',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-1',
        sourceUrl,
        excerpt: 'Saved line'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(getPagePreviewMock).toHaveBeenCalledTimes(1)
    expect(getPagePreviewMock).toHaveBeenCalledWith({ url: sourceUrl })
    expect(mounted.root.querySelector('.recall-card-hover-preview')).not.toBeNull()
    expect(mounted.root.querySelector('.recall-card-hover-preview__shot img')).not.toBeNull()
    expect(mounted.root.querySelector('.recall-card-hover-preview__meta')).not.toBeNull()
    expect(
      mounted.root
        .querySelector('.recall-card-hover-preview__shot')
        ?.getAttribute('data-shot-ready')
    ).toBe('true')
    expect(mounted.presence.present).toBe(true)
  })

  it('书签卡：无 sourceUrl → 仍以 card.url 调用', async () => {
    const bookmarkUrl = 'https://docs.example.com/guide'
    getPagePreviewMock.mockResolvedValue(previewDataUrlOk())
    const mounted = mountPreview({
      card: baseCard({
        id: 'bm-1',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        url: bookmarkUrl
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(getPagePreviewMock).toHaveBeenCalledWith({ url: bookmarkUrl })
    expect(mounted.root.querySelector('.recall-card-hover-preview__shot img')).not.toBeNull()
    expect(mounted.presence.present).toBe(true)
  })

  it('摘录卡无 sourceUrl（仅 detail URL）→ 零浮层，不发 getPagePreview', async () => {
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-no-src',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-no-src',
        excerpt: 'No source'
      })
    })
    mounts.push(mounted)

    await expect(showPreview(mounted.state)).resolves.toBeUndefined()
    expect(getPagePreviewMock).not.toHaveBeenCalled()
    expect(mounted.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(mounted.root.querySelector('.recall-card-hover-preview__shot')).toBeNull()
    expect(mounted.presence.present).toBe(false)
  })

  it('getPagePreview 返回 PAGE_PREVIEW_NOT_FOUND → 零浮层 + debug（非 warn）', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    getPagePreviewMock.mockResolvedValue({
      ok: false,
      errorCode: 'PAGE_PREVIEW_NOT_FOUND'
    })
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-miss',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-miss',
        sourceUrl: 'https://example.com/miss',
        excerpt: 'Missing shot'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(getPagePreviewMock).toHaveBeenCalledWith({ url: 'https://example.com/miss' })
    expect(mounted.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(mounted.root.querySelector('.recall-card-hover-preview__shot')).toBeNull()
    expect(mounted.presence.present).toBe(false)
    // 预期缺图 → debug 单参字符串，含 cardId/url；不进扩展错误页
    expect(debugSpy).toHaveBeenCalledTimes(1)
    expect(debugSpy.mock.calls[0]).toHaveLength(1)
    expect(String(debugSpy.mock.calls[0]?.[0])).toContain('cardId=ex-miss')
    expect(String(debugSpy.mock.calls[0]?.[0])).toContain('url=https://example.com/miss')
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('MEMORY_OPERATION_FAILED → warn 单行含 cardId/原因', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    getPagePreviewMock.mockResolvedValue({
      ok: false,
      errorCode: 'MEMORY_OPERATION_FAILED'
    })
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-fail',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-fail',
        sourceUrl: 'https://example.com/fail',
        excerpt: 'Op failed'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(mounted.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]).toHaveLength(1)
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('cardId=ex-fail')
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('errorCode=MEMORY_OPERATION_FAILED')
    expect(debugSpy).not.toHaveBeenCalled()
  })

  it('getPagePreview throw → catch warn 含 cardId/error', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    getPagePreviewMock.mockRejectedValue(new Error('channel down'))
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-throw',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        url: 'https://example.com/throw'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(mounted.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]).toHaveLength(1)
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('cardId=ex-throw')
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('error=channel down')
    expect(debugSpy).not.toHaveBeenCalled()
  })

  it('ok=true 但无有效 dataUrl → debug（非 warn），零浮层', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    getPagePreviewMock.mockResolvedValue({
      ok: true,
      dataUrl: '',
      width: 800,
      height: 500
    })
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-empty-diag',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-empty-diag',
        sourceUrl: 'https://example.com/empty-diag',
        excerpt: 'Empty dataUrl diag'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(mounted.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(mounted.presence.present).toBe(false)
    expect(debugSpy).toHaveBeenCalledTimes(1)
    expect(debugSpy.mock.calls[0]).toHaveLength(1)
    expect(String(debugSpy.mock.calls[0]?.[0])).toContain('cardId=ex-empty-diag')
    expect(String(debugSpy.mock.calls[0]?.[0])).toContain('url=https://example.com/empty-diag')
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('无 lookup URL → 不打 HoverPreview 日志', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-no-log',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-no-log',
        excerpt: 'Silent missing'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    expect(getPagePreviewMock).not.toHaveBeenCalled()
    expect(warnSpy.mock.calls.some(call => String(call[0] ?? '').includes('[HoverPreview]'))).toBe(
      false
    )
    expect(debugSpy.mock.calls.some(call => String(call[0] ?? '').includes('[HoverPreview]'))).toBe(
      false
    )
  })

  it('domainLine：subtitle 空时用 sourceUrl 主机名（有图浮层）', async () => {
    getPagePreviewMock.mockResolvedValue(previewDataUrlOk())
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-domain',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        subtitle: '',
        url: 'chrome-extension://testid/detail.html?id=ex-domain',
        sourceUrl: 'https://wiki.example.org/page',
        excerpt: 'Body'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    const domain = mounted.root.querySelector('.recall-card-hover-preview__domain')
    expect(domain?.textContent).toBe('wiki.example.org')
  })

  it('dataUrl → ready，objectUrl 为该 dataUrl', async () => {
    const ok = previewDataUrlOk('payload')
    getPagePreviewMock.mockResolvedValue(ok)
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-dataurl',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-dataurl',
        sourceUrl: 'https://news.example.com/dataurl',
        excerpt: 'Data URL path'
      })
    })
    mounts.push(mounted)

    await showPreview(mounted.state)

    const img = mounted.root.querySelector('.recall-card-hover-preview__shot img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toBe(ok.dataUrl)
  })

  it('dataUrl 为空字符串 / 非 data:image/ 前缀 → 零浮层', async () => {
    getPagePreviewMock.mockResolvedValueOnce({
      ok: true,
      dataUrl: '',
      width: 800,
      height: 500
    })
    const mountedEmpty = mountPreview({
      card: baseCard({
        id: 'ex-empty-url',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-empty-url',
        sourceUrl: 'https://example.com/empty-url',
        excerpt: 'Empty dataUrl'
      })
    })
    mounts.push(mountedEmpty)
    await showPreview(mountedEmpty.state)
    expect(mountedEmpty.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(mountedEmpty.presence.present).toBe(false)

    getPagePreviewMock.mockResolvedValueOnce({
      ok: true,
      dataUrl: 'data:text/plain;base64,YQ==',
      width: 800,
      height: 500
    })
    const mountedBad = mountPreview({
      card: baseCard({
        id: 'ex-bad-prefix',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        url: 'chrome-extension://testid/detail.html?id=ex-bad-prefix',
        sourceUrl: 'https://example.com/bad-prefix',
        excerpt: 'Bad prefix'
      })
    })
    mounts.push(mountedBad)
    await showPreview(mountedBad.state)
    expect(mountedBad.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(mountedBad.presence.present).toBe(false)
  })

  it('加载中：getPagePreview 未 settle 前零浮层', async () => {
    let resolvePreview: ((value: unknown) => void) | undefined
    getPagePreviewMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolvePreview = resolve
        })
    )
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex-loading',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        title: 'Loading'
      })
    })
    mounts.push(mounted)

    mounted.state.visible = true
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(mounted.root.querySelector('.recall-card-hover-preview')).toBeNull()
    expect(mounted.presence.present).toBe(false)

    resolvePreview?.(previewDataUrlOk())
    await Promise.resolve()
    await nextTick()
    expect(mounted.root.querySelector('.recall-card-hover-preview')).not.toBeNull()
    expect(mounted.presence.present).toBe(true)
  })

  it('AUD-14：语义为 aside[role=note][aria-hidden]，非 dialog', async () => {
    getPagePreviewMock.mockResolvedValue(previewDataUrlOk())
    const mounted = mountPreview({
      card: baseCard({
        id: 'aria-note',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        title: 'A'
      })
    })
    mounts.push(mounted)
    await showPreview(mounted.state)
    const el = mounted.root.querySelector('.recall-card-hover-preview')
    expect(el?.tagName.toLowerCase()).toBe('aside')
    expect(el?.getAttribute('role')).toBe('note')
    expect(el?.getAttribute('aria-hidden')).toBe('true')
  })
})
