/**
 * Detail 摘录标题（A2：手动摘录 + 网页划重点）内联编辑真实挂载四态测试：
 * 点击进入编辑态 / 失焦或 Enter 自动保存 / Esc 取消恢复原值 / 保存失败原地红边+浮文且草稿与编辑态不丢；
 * 同时验证书签原网页标题保持只读，不渲染内联编辑触发器。
 */
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getMemoryItemMock = vi.fn()
const updateMemoryTitleMock = vi.fn()
const listNoteEntriesMock = vi.fn()
const recordMemoryOpenMock = vi.fn()
const listAutoExtractIndexMock = vi.fn()

vi.mock('@/infrastructure/messaging/background-client', () => ({
  callBackground: vi.fn().mockResolvedValue({ ok: true }),
  deleteMemoryItem: vi.fn().mockResolvedValue({ ok: true }),
  getMemoryItem: (...args: unknown[]) => getMemoryItemMock(...args),
  listAutoExtractIndex: (...args: unknown[]) => listAutoExtractIndexMock(...args),
  listMemoryItems: vi.fn().mockResolvedValue({ ok: true, items: [] }),
  listNoteEntries: (...args: unknown[]) => listNoteEntriesMock(...args),
  recordMemoryOpen: (...args: unknown[]) => recordMemoryOpenMock(...args),
  updateMemoryTitle: (...args: unknown[]) => updateMemoryTitleMock(...args)
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  getUILanguage: () => 'zh-CN',
  t: (key: string, subs?: string[]) => (subs?.length ? `${key}:${subs.join(',')}` : key)
}))

vi.mock('@/infrastructure/i18n/memory-error', () => ({
  tMemoryError: (code: string) => `err:${code}`
}))

vi.mock('@/pages/shared/use-memory-cloud-sync-context', () => ({
  useMemoryCloudSyncContext: () => ({
    cloudSyncContext: ref(null),
    refreshCloudSyncContext: vi.fn().mockResolvedValue(undefined)
  })
}))

vi.mock('@/pages/shared/page-header-auth-actions', () => ({
  handlePageHeaderOpenProbeConsole: vi.fn(),
  handlePageHeaderSignIn: vi.fn()
}))

vi.mock('@/ui/AppPageHeader.vue', () => ({
  default: defineComponent({
    name: 'AppPageHeaderStub',
    render: () => h('div', { class: 'stub-page-header' })
  })
}))

vi.mock('@/pages/detail/DetailNoteTimeline.vue', () => ({
  default: defineComponent({
    name: 'DetailNoteTimelineStub',
    render: () => h('div', { class: 'stub-note-timeline' })
  })
}))

vi.mock('@/ui/use-bookmark-og-preview-card', () => ({
  useBookmarkOgPreviewCard: () => ref(null)
}))

import Detail from '@/pages/detail/Detail.vue'

type MountResult = { app: App; root: HTMLElement }

function makeManualExcerpt(title = '原始手动标题') {
  return {
    id: 'manual-excerpt-1',
    ownerId: '22222222-2222-4222-8222-222222222222',
    type: 'text_excerpt' as const,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    payload: {
      selectedText: '这是一段手动录入的摘录正文。',
      pageTitle: '',
      sourceUrl: '',
      origin: 'manual' as const
    },
    clues: {
      captureEntry: 'manual' as const,
      title,
      titleSource: 'user' as const,
      tags: []
    }
  }
}

function makeWebExcerpt(options?: {
  pageTitle?: string
  title?: string
  titleSource?: 'derived' | 'llm' | 'user'
}) {
  return {
    id: 'web-excerpt-1',
    ownerId: '22222222-2222-4222-8222-222222222222',
    type: 'text_excerpt' as const,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    payload: {
      selectedText: '这是一段从网页划词保存的正文证据。',
      pageTitle: options?.pageTitle ?? '原网页文章标题',
      sourceUrl: 'https://example.com/article',
      domain: 'example.com',
      origin: 'user' as const
    },
    clues: {
      captureEntry: 'selection_toolbar' as const,
      ...(options?.title !== undefined ? { title: options.title } : {}),
      ...(options?.titleSource !== undefined ? { titleSource: options.titleSource } : {}),
      tags: []
    }
  }
}

function makeBookmark(title = '书签原网页只读标题') {
  return {
    id: 'bookmark-1',
    ownerId: '22222222-2222-4222-8222-222222222222',
    type: 'bookmark' as const,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    payload: {
      title,
      url: 'https://yiveno.com/docs',
      domain: 'yiveno.com'
    },
    clues: {
      openCount: 0,
      tags: []
    }
  }
}

function mountDetail(): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(Detail)
  app.mount(root)
  return { app, root }
}

async function waitDetailReady(root: HTMLElement): Promise<void> {
  await vi.waitFor(
    () => {
      expect(root.querySelector('[data-testid="detail-title-inline-trigger"]')).toBeTruthy()
    },
    { timeout: 2000 }
  )
  await nextTick()
}

describe('Detail 摘录标题（A2：手动摘录 + 网页划重点）内联编辑四态', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test/${path}`
      }
    })
    window.history.replaceState({}, '', '?id=manual-excerpt-1')
    getMemoryItemMock.mockReset()
    updateMemoryTitleMock.mockReset()
    listNoteEntriesMock.mockReset()
    recordMemoryOpenMock.mockReset()
    listAutoExtractIndexMock.mockReset()

    getMemoryItemMock.mockResolvedValue({ ok: true, item: makeManualExcerpt('原始手动标题') })
    listNoteEntriesMock.mockResolvedValue({ ok: true, noteEntries: [] })
    recordMemoryOpenMock.mockResolvedValue({ ok: true })
    listAutoExtractIndexMock.mockResolvedValue({ ok: true, entries: [] })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('手动摘录：点击标题进入编辑态，失焦自动保存并回展示态', async () => {
    updateMemoryTitleMock.mockResolvedValue({
      ok: true,
      item: makeManualExcerpt('更新后的标题')
    })
    const m = mountDetail()
    mounts.push(m)
    await waitDetailReady(m.root)

    const trigger = m.root.querySelector(
      '[data-testid="detail-title-inline-trigger"]'
    ) as HTMLElement
    expect(trigger.textContent?.trim()).toBe('原始手动标题')
    trigger.click()
    await nextTick()

    expect(m.root.querySelector('[data-testid="detail-title-inline-edit"]')).toBeTruthy()
    const input = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.value).toBe('原始手动标题')

    input.value = '更新后的标题'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(updateMemoryTitleMock).toHaveBeenCalledWith({
        id: 'manual-excerpt-1',
        title: '更新后的标题'
      })
    })
    await vi.waitFor(() => {
      expect(m.root.querySelector('[data-testid="detail-title-inline-edit"]')).toBeNull()
      expect(
        m.root.querySelector('[data-testid="detail-title-inline-trigger"]')?.textContent?.trim()
      ).toBe('更新后的标题')
    })
  })

  it('手动摘录：Esc 取消编辑并恢复原值，不触发保存', async () => {
    const m = mountDetail()
    mounts.push(m)
    await waitDetailReady(m.root)

    ;(m.root.querySelector('[data-testid="detail-title-inline-trigger"]') as HTMLElement).click()
    await nextTick()

    const input = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(input).toBeTruthy()
    input.value = '临时草稿'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()

    expect(updateMemoryTitleMock).not.toHaveBeenCalled()
    expect(m.root.querySelector('[data-testid="detail-title-inline-edit"]')).toBeNull()
    expect(
      m.root.querySelector('[data-testid="detail-title-inline-trigger"]')?.textContent?.trim()
    ).toBe('原始手动标题')
  })

  it('手动摘录：保存失败原地红边 + 浮文，保留编辑态与草稿不丢', async () => {
    updateMemoryTitleMock.mockResolvedValue({ ok: false, errorCode: 'NETWORK' })
    const m = mountDetail()
    mounts.push(m)
    await waitDetailReady(m.root)

    ;(m.root.querySelector('[data-testid="detail-title-inline-trigger"]') as HTMLElement).click()
    await nextTick()

    const input = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(input).toBeTruthy()
    input.value = '保存失败的标题草稿'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      const errFloat = m.root.querySelector('[data-testid="detail-title-inline-error"]')
      expect(errFloat).toBeTruthy()
      expect(errFloat?.textContent?.trim()).toBe('detail_excerpt_title_save_failed')
    })

    const liveInput = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(liveInput).toBeTruthy()
    expect(liveInput.value).toBe('保存失败的标题草稿')
    expect(liveInput.getAttribute('aria-invalid')).toBe('true')
    expect(m.root.querySelector('.app-input--invalid')).toBeTruthy()
  })

  it('网页划重点：点击标题进入编辑态，失焦自动保存为 clues.title（titleSource=user）并回展示态', async () => {
    window.history.replaceState({}, '', '?id=web-excerpt-1')
    getMemoryItemMock.mockResolvedValue({
      ok: true,
      item: makeWebExcerpt({ pageTitle: '原网页文章标题' })
    })
    updateMemoryTitleMock.mockResolvedValue({
      ok: true,
      item: makeWebExcerpt({
        pageTitle: '原网页文章标题',
        title: '我改的划重点标题',
        titleSource: 'user'
      })
    })

    const m = mountDetail()
    mounts.push(m)
    await waitDetailReady(m.root)

    const trigger = m.root.querySelector(
      '[data-testid="detail-title-inline-trigger"]'
    ) as HTMLElement
    expect(trigger.textContent?.trim()).toBe('原网页文章标题')
    trigger.click()
    await nextTick()

    const input = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.value).toBe('原网页文章标题')

    input.value = '我改的划重点标题'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(updateMemoryTitleMock).toHaveBeenCalledWith({
        id: 'web-excerpt-1',
        title: '我改的划重点标题'
      })
    })
    await vi.waitFor(() => {
      expect(m.root.querySelector('[data-testid="detail-title-inline-edit"]')).toBeNull()
      expect(
        m.root.querySelector('[data-testid="detail-title-inline-trigger"]')?.textContent?.trim()
      ).toBe('我改的划重点标题')
    })
    await vi.waitFor(() => {
      const confirmFloat = m.root.querySelector<HTMLElement>(
        '[data-testid="detail-title-inline-confirm"]'
      )
      expect(confirmFloat).toBeTruthy()
      expect(confirmFloat?.textContent?.trim()).toBe('micro_confirm_saved')
      expect(confirmFloat?.getAttribute('data-placement')).toBe('top')
      expect(confirmFloat?.closest('.detail-title-inline')).toBeTruthy()
    })
    expect(m.root.querySelector('.detail-title-actions .mc-stage')).toBeNull()
  })

  it('网页划重点：Esc 取消编辑并恢复原网页标题，不触发保存', async () => {
    window.history.replaceState({}, '', '?id=web-excerpt-1')
    getMemoryItemMock.mockResolvedValue({
      ok: true,
      item: makeWebExcerpt({ pageTitle: '原网页文章标题' })
    })

    const m = mountDetail()
    mounts.push(m)
    await waitDetailReady(m.root)

    ;(m.root.querySelector('[data-testid="detail-title-inline-trigger"]') as HTMLElement).click()
    await nextTick()

    const input = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(input).toBeTruthy()
    input.value = '临时改一半的划重点标题'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()

    expect(updateMemoryTitleMock).not.toHaveBeenCalled()
    expect(m.root.querySelector('[data-testid="detail-title-inline-edit"]')).toBeNull()
    expect(
      m.root.querySelector('[data-testid="detail-title-inline-trigger"]')?.textContent?.trim()
    ).toBe('原网页文章标题')
  })

  it('网页划重点：保存失败原地红边 + 浮文，保留编辑态与草稿不丢', async () => {
    window.history.replaceState({}, '', '?id=web-excerpt-1')
    getMemoryItemMock.mockResolvedValue({
      ok: true,
      item: makeWebExcerpt({ pageTitle: '原网页文章标题' })
    })
    updateMemoryTitleMock.mockResolvedValue({ ok: false, errorCode: 'MEMORY_OPERATION_FAILED' })

    const m = mountDetail()
    mounts.push(m)
    await waitDetailReady(m.root)

    ;(m.root.querySelector('[data-testid="detail-title-inline-trigger"]') as HTMLElement).click()
    await nextTick()

    const input = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(input).toBeTruthy()
    input.value = '网页划重点失败草稿'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      const errFloat = m.root.querySelector('[data-testid="detail-title-inline-error"]')
      expect(errFloat).toBeTruthy()
      expect(errFloat?.textContent?.trim()).toBe('detail_excerpt_title_save_failed')
    })

    const liveInput = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(liveInput).toBeTruthy()
    expect(liveInput.value).toBe('网页划重点失败草稿')
    expect(liveInput.getAttribute('aria-invalid')).toBe('true')
    expect(m.root.querySelector('.app-input--invalid')).toBeTruthy()
  })

  it('书签详情：原网页标题保持只读 h1，不渲染内联编辑触发器', async () => {
    window.history.replaceState({}, '', '?id=bookmark-1')
    getMemoryItemMock.mockResolvedValue({
      ok: true,
      item: makeBookmark('书签原网页只读标题')
    })

    const m = mountDetail()
    mounts.push(m)
    await vi.waitFor(
      () => {
        expect(
          m.root.querySelector('.detail-reading--bookmark h1.detail-title')?.textContent?.trim()
        ).toBe('书签原网页只读标题')
      },
      { timeout: 2000 }
    )
    expect(m.root.querySelector('[data-testid="detail-title-inline-trigger"]')).toBeNull()
    expect(m.root.querySelector('[data-testid="detail-title-inline-edit"]')).toBeNull()
  })
})
