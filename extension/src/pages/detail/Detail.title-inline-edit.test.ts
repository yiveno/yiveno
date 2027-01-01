/**
 * Detail 手动摘录标题（A2）内联编辑真实挂载四态测试：
 * 点击进入编辑态 / 失焦或 Enter 自动保存 / Esc 取消恢复原值 / 保存失败原地红边+浮文且草稿与编辑态不丢。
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

describe('Detail 手动摘录标题（A2）内联编辑四态', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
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
  })

  it('点击标题进入编辑态，失焦自动保存并回展示态', async () => {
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

  it('Esc 取消编辑并恢复原值，不触发保存', async () => {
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

  it('保存失败原地红边 + 浮文，保留编辑态与草稿不丢', async () => {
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

    // 留在编辑态且草稿不丢、原地红边标记
    const liveInput = m.root.querySelector('#detail-excerpt-title-edit') as HTMLInputElement
    expect(liveInput).toBeTruthy()
    expect(liveInput.value).toBe('保存失败的标题草稿')
    expect(liveInput.getAttribute('aria-invalid')).toBe('true')
    expect(m.root.querySelector('.app-input--invalid')).toBeTruthy()
  })
})
