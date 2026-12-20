/**
 * 详情本机优先读图：blob 首帧、pending 保存中、失败重试、http 手动保存、锁帧、revoke。
 */
/* eslint-disable vue/one-component-per-file -- 单测分别挂载 ExcerptRemoteImage / ExcerptMarkdownView */
import { createApp, nextTick, ref, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ExcerptMediaDisplayEntry } from '@/application/memory/load-excerpt-media-display'
import { setUiLocaleCatalogForTests } from '@/infrastructure/i18n/t'
import ExcerptMarkdownView from '@/pages/detail/excerpt-markdown/ExcerptMarkdownView.vue'
import ExcerptRemoteImage from '@/pages/detail/excerpt-markdown/ExcerptRemoteImage.vue'
import {
  excerptMediaSessionKey,
  type ExcerptMediaSessionApi
} from '@/pages/detail/excerpt-markdown/excerpt-media-session'
import type { MdRemoteImagePlaceholder } from '@/pages/detail/excerpt-markdown/types'

type MountResult = { app: App; root: HTMLElement }

const mounts: MountResult[] = []

const I18N = {
  detail_excerpt_image_not_saved: { message: 'Image not saved yet' },
  detail_excerpt_image_load_failed: { message: "Couldn't load image" },
  detail_excerpt_view_original_image: { message: 'View original image' },
  detail_excerpt_open_image_source: { message: 'Open source' },
  detail_excerpt_untitled_image: { message: 'Untitled image' },
  detail_excerpt_media_saving: { message: 'Saving a local copy…' },
  detail_excerpt_media_first_frame_only: { message: 'Saved first frame only' },
  detail_excerpt_media_retry: { message: 'Try again' },
  detail_excerpt_media_manual_save: { message: 'Save local copy' },
  detail_excerpt_media_fail_auth: { message: 'Needs a signed-in session to fetch this image' },
  detail_excerpt_media_fail_gone: { message: 'Original image is gone' },
  detail_excerpt_media_fail_http: { message: 'HTTP images aren’t saved automatically' },
  detail_excerpt_media_fail_unsupported_type: { message: 'This image type isn’t supported' },
  detail_excerpt_media_fail_quota: { message: 'Not enough storage for a local copy' },
  detail_excerpt_media_fail_network: { message: 'Couldn’t reach the image. Try again.' },
  detail_excerpt_media_fail_size: { message: 'Image is too large to save' },
  detail_excerpt_media_fail_dimension: { message: 'Image dimensions are too large to save' },
  detail_excerpt_media_fail_encoded_too_large: {
    message: 'Couldn’t shrink this image enough to save'
  },
  detail_excerpt_media_fail_protocol: { message: 'This image address can’t be saved' },
  detail_excerpt_media_fail_private_host: { message: 'Local network images aren’t saved' },
  detail_excerpt_media_fail_redirect: { message: 'Too many redirects while fetching the image' },
  detail_excerpt_media_fail_decode: { message: 'Couldn’t decode this image' },
  detail_excerpt_media_fail_too_many: { message: 'Too many images in this excerpt to save' }
}

function mountRemoteImage(
  node: MdRemoteImagePlaceholder,
  session: ExcerptMediaSessionApi,
  layout: 'block' | 'inline' = 'block'
): MountResult & { vm: InstanceType<typeof ExcerptRemoteImage> } {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(ExcerptRemoteImage, { node, layout })
  app.provide(excerptMediaSessionKey, session)
  const vm = app.mount(root) as unknown as InstanceType<typeof ExcerptRemoteImage>
  mounts.push({ app, root })
  return { app, root, vm }
}

function makeSession(
  entry: ExcerptMediaDisplayEntry | null,
  overrides?: Partial<ExcerptMediaSessionApi>
): ExcerptMediaSessionApi {
  const entries = ref<readonly ExcerptMediaDisplayEntry[]>(entry ? [entry] : [])
  const pendingActionIds = ref<ReadonlySet<string>>(new Set())
  return {
    entries,
    loading: ref(false),
    pendingActionIds,
    lookupByImageHref: href => {
      if (!entry || !href) {
        return null
      }
      return entry.sourceUrl === href || entry.sourceUrl === href.replace(/#.*$/, '') ? entry : null
    },
    requestRetry: vi.fn(async () => true),
    ...overrides
  }
}

beforeEach(() => {
  setUiLocaleCatalogForTests('en', I18N)
})

afterEach(() => {
  for (const m of mounts.splice(0)) {
    m.app.unmount()
    m.root.remove()
  }
  setUiLocaleCatalogForTests('en', null)
  vi.restoreAllMocks()
})

describe('ExcerptRemoteImage · 本机优先', () => {
  it('ready 首帧 src 为 blob，不渲染远程地址', async () => {
    const entry: ExcerptMediaDisplayEntry = {
      refId: 'ref-1',
      refKey: 'md1',
      sourceUrl: 'https://cdn.example.com/a.png',
      status: 'ready',
      failureCode: null,
      firstFrameOnly: false,
      width: 80,
      height: 40,
      objectUrl: 'blob:local-ready'
    }
    const { root, vm } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'diagram',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      makeSession(entry)
    )
    await nextTick()

    const img = root.querySelector<HTMLImageElement>('img.ex-md-remote-img__img')
    expect(img).toBeTruthy()
    expect(img!.getAttribute('src')).toBe('blob:local-ready')
    // 零第三方：img 不挂远程；查看原图链接可保留远程 href
    expect(root.querySelectorAll('img[src^="https://"]')).toHaveLength(0)
    expect(root.textContent).not.toContain('Image not saved yet')
    // ready 本机成功默认沉默：不显示「已保存在本机」
    expect(root.textContent).not.toContain('Saved on this device')
    expect(root.querySelector('.ex-md-remote-img__status')).toBeNull()
    // 描述性 alt 保留；CDN hostname 不进图注
    expect(root.querySelector('.ex-md-remote-img__alt')?.textContent).toBe('diagram')
    expect(root.textContent).not.toContain('cdn.example.com')
    const frame = root.querySelector('.ex-md-remote-img__frame--locked')
    expect(frame).toBeTruthy()
    expect((frame as HTMLElement).style.aspectRatio).toBe('80 / 40')
    void vm
  })

  it('firstFrameOnly 显示已保存首帧标记', async () => {
    const entry: ExcerptMediaDisplayEntry = {
      refId: 'ref-1',
      refKey: 'md1',
      sourceUrl: 'https://cdn.example.com/a.png',
      status: 'ready',
      failureCode: null,
      firstFrameOnly: true,
      width: 10,
      height: 10,
      objectUrl: 'blob:frame'
    }
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'gif',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      makeSession(entry)
    )
    await nextTick()
    expect(root.textContent).toContain('Saved first frame only')
    expect(root.textContent).not.toContain('Saved on this device')
    expect(root.querySelector('.ex-md-remote-img__status')?.textContent?.trim()).toBe(
      'Saved first frame only'
    )
  })

  it('行内 ready 不显示 saved badge', async () => {
    const entry: ExcerptMediaDisplayEntry = {
      refId: 'ref-1',
      refKey: 'md1',
      sourceUrl: 'https://cdn.example.com/a.png',
      status: 'ready',
      failureCode: null,
      firstFrameOnly: false,
      width: 10,
      height: 10,
      objectUrl: 'blob:inline-ready'
    }
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'tiny',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      makeSession(entry),
      'inline'
    )
    await nextTick()
    expect(root.querySelector('img.ex-md-remote-img-inline')).toBeTruthy()
    expect(root.querySelector('.ex-md-remote-img__badge')).toBeNull()
    expect(root.textContent).not.toContain('Saved on this device')
  })

  it('pending 远程显示 + 保存中', async () => {
    const entry: ExcerptMediaDisplayEntry = {
      refId: 'ref-1',
      refKey: 'md1',
      sourceUrl: 'https://cdn.example.com/a.png',
      status: 'pending',
      failureCode: null,
      firstFrameOnly: false,
      width: null,
      height: null,
      objectUrl: null
    }
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'diagram',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      makeSession(entry)
    )
    await nextTick()
    const img = root.querySelector<HTMLImageElement>('img')
    expect(img?.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(root.textContent).toContain('Saving a local copy…')
  })

  it('failed 占位文案 + 重试按钮', async () => {
    const requestRetry = vi.fn(async () => true)
    const entry: ExcerptMediaDisplayEntry = {
      refId: 'ref-fail',
      refKey: 'md1',
      sourceUrl: 'https://cdn.example.com/a.png',
      status: 'failed',
      failureCode: 'auth_required',
      firstFrameOnly: false,
      width: null,
      height: null,
      objectUrl: null
    }
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'diagram',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      makeSession(entry, { requestRetry })
    )
    await nextTick()
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toContain('Needs a signed-in session to fetch this image')
    const btn = root.querySelector<HTMLButtonElement>('button.ex-md-img-ph__btn')
    // icon 优先：可见字清空，同源 aria-label / title
    expect(btn?.textContent?.trim()).toBe('')
    expect(btn?.getAttribute('aria-label')).toBe('Try again')
    expect(btn?.getAttribute('title')).toBe('Try again')
    btn!.click()
    await nextTick()
    expect(requestRetry).toHaveBeenCalledWith('ref-fail')
  })

  it('http blocked 显示手动保存按钮', async () => {
    const requestRetry = vi.fn(async () => true)
    const entry: ExcerptMediaDisplayEntry = {
      refId: 'ref-http',
      refKey: 'md1',
      sourceUrl: 'http://cdn.example.com/a.png',
      status: 'blocked_unsafe',
      failureCode: 'http_not_auto_fetched',
      firstFrameOnly: false,
      width: null,
      height: null,
      objectUrl: null
    }
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'diagram',
        domain: 'cdn.example.com',
        imageHref: 'http://cdn.example.com/a.png',
        sourceHref: null
      },
      makeSession(entry, { requestRetry })
    )
    await nextTick()
    expect(root.textContent).toContain('HTTP images aren’t saved automatically')
    const btn = root.querySelector<HTMLButtonElement>('button.ex-md-img-ph__btn')
    expect(btn?.textContent?.trim()).toBe('Save local copy')
    btn!.click()
    expect(requestRetry).toHaveBeenCalledWith('ref-http')
  })

  it('远程已加载后 ready 不换 src，且不显示已保存在本机', async () => {
    const entries = ref<readonly ExcerptMediaDisplayEntry[]>([
      {
        refId: 'ref-1',
        refKey: 'md1',
        sourceUrl: 'https://cdn.example.com/a.png',
        status: 'pending',
        failureCode: null,
        firstFrameOnly: false,
        width: null,
        height: null,
        objectUrl: null
      }
    ])
    const session = makeSession(null, {
      entries,
      lookupByImageHref: () => entries.value[0] ?? null
    })
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'diagram',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      session
    )
    await nextTick()
    const img = root.querySelector<HTMLImageElement>('img')!
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(root.textContent).toContain('Saving a local copy…')
    img.dispatchEvent(new Event('load'))
    await nextTick()

    entries.value = [
      {
        ...entries.value[0]!,
        status: 'ready',
        objectUrl: 'blob:should-not-replace',
        width: 12,
        height: 8
      }
    ]
    await nextTick()
    // 远程已成功：不换 src；ready 沉默，不出现「已保存在本机」
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(root.textContent).not.toContain('Saved on this device')
    expect(root.textContent).not.toContain('Saving a local copy…')
  })

  it('远程失败后 ready 原子切换到 blob', async () => {
    const OriginalImage = globalThis.Image
    class MockImage {
      onload: ((ev: Event) => void) | null = null
      onerror: ((ev: Event) => void) | null = null
      naturalWidth = 30
      naturalHeight = 15
      decoding = ''
      set src(_v: string) {
        queueMicrotask(() => this.onload?.(new Event('load')))
      }
    }
    vi.stubGlobal('Image', MockImage as unknown as typeof Image)

    const entries = ref<readonly ExcerptMediaDisplayEntry[]>([
      {
        refId: 'ref-1',
        refKey: 'md1',
        sourceUrl: 'https://cdn.example.com/a.png',
        status: 'pending',
        failureCode: null,
        firstFrameOnly: false,
        width: null,
        height: null,
        objectUrl: null
      }
    ])
    const session = makeSession(null, {
      entries,
      lookupByImageHref: () => entries.value[0] ?? null
    })
    const { root } = mountRemoteImage(
      {
        type: 'remote_image_placeholder',
        alt: 'diagram',
        domain: 'cdn.example.com',
        imageHref: 'https://cdn.example.com/a.png',
        sourceHref: null
      },
      session
    )
    await nextTick()
    const img = root.querySelector<HTMLImageElement>('img')!
    img.dispatchEvent(new Event('error'))
    await nextTick()

    entries.value = [
      {
        ...entries.value[0]!,
        status: 'ready',
        objectUrl: 'blob:after-fail',
        width: 30,
        height: 15
      }
    ]
    await nextTick()
    await vi.waitFor(() => {
      expect(root.querySelector('img')?.getAttribute('src')).toBe('blob:after-fail')
    })
    const frame = root.querySelector('.ex-md-remote-img__frame--locked') as HTMLElement | null
    expect(frame).toBeTruthy()
    expect(frame!.style.aspectRatio).toBe('30 / 15')

    vi.stubGlobal('Image', OriginalImage)
  })
})

describe('ExcerptMarkdownView · 无媒体上下文不回归', () => {
  it('无 ownerId 时仍远程渲染（既有行为）', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp(ExcerptMarkdownView, {
      source: '![diagram](https://cdn.example.com/a.png)'
    })
    app.mount(root)
    mounts.push({ app, root })
    await nextTick()
    const img = root.querySelector<HTMLImageElement>('img')
    expect(img?.getAttribute('src')).toBe('https://cdn.example.com/a.png')
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })
})
