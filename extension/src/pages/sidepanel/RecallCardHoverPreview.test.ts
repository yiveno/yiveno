/**
 * RecallCardHoverPreview：摘录卡查图优先 sourceUrl；popover=hint；无图零可视内容。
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
  previewId: string
  anchorName: string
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
    previewId: initial.previewId ?? 'preview-test',
    anchorName: initial.anchorName ?? '--recall-hover-test'
  })
  const presence = reactive({ present: false })
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(RecallCardHoverPreview, {
          card: state.card,
          previewId: state.previewId,
          anchorName: state.anchorName,
          onLayerPresenceChange: (present: boolean) => {
            presence.present = present
          }
        })
    }
  })
  app.mount(root)
  return { app, root, state, presence }
}

async function openPopover(root: HTMLElement): Promise<void> {
  const bubble = root.querySelector('.recall-card-hover-preview')
  expect(bubble).toBeTruthy()
  const toggle = new Event('toggle', { bubbles: true })
  Object.defineProperty(toggle, 'newState', { value: 'open' })
  bubble!.dispatchEvent(toggle)
  await nextTick()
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
        getMessage: (key: string) => key
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('气泡 popover=hint + 实例 position-anchor', async () => {
    const mounted = mountPreview({
      card: baseCard({ id: '1', itemKind: 'bookmark', typeLabel: 'Bookmark' })
    })
    mounts.push(mounted)
    await nextTick()
    const bubble = mounted.root.querySelector('.recall-card-hover-preview') as HTMLElement
    expect(bubble?.getAttribute('popover')).toBe('hint')
    expect(bubble?.id).toBe('preview-test')
    expect(bubble.style.getPropertyValue('position-anchor')).toBe('--recall-hover-test')
  })

  it('toggle open + 有图 → 露内容；优先 sourceUrl 查图', async () => {
    getPagePreviewMock.mockResolvedValue({
      ok: true,
      dataUrl: 'data:image/png;base64,abc',
      width: 320,
      height: 180
    })
    const mounted = mountPreview({
      card: baseCard({
        id: 'ex1',
        itemKind: 'text_excerpt',
        typeLabel: 'Excerpt',
        url: 'chrome-extension://test/detail.html?id=ex1',
        sourceUrl: 'https://source.example/article'
      })
    })
    mounts.push(mounted)
    await openPopover(mounted.root)
    expect(getPagePreviewMock).toHaveBeenCalledWith({ url: 'https://source.example/article' })
    expect(mounted.root.querySelector('.recall-card-hover-preview__shot img')).not.toBeNull()
    expect(mounted.presence.present).toBe(true)
  })

  it('toggle open + 无图 → 零可视内容', async () => {
    getPagePreviewMock.mockResolvedValue({
      ok: false,
      errorCode: 'PAGE_PREVIEW_NOT_FOUND'
    })
    const mounted = mountPreview({
      card: baseCard({ id: '2', itemKind: 'bookmark', typeLabel: 'Bookmark' })
    })
    mounts.push(mounted)
    await openPopover(mounted.root)
    expect(mounted.root.querySelector('.recall-card-hover-preview__shot')).toBeNull()
    expect(mounted.presence.present).toBe(false)
  })
})
