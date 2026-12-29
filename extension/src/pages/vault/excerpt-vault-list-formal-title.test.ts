/**
 * 暖纸摘录卡渲染契约：标题前置 → 正文 → 最新批注单行+总数 → 来源时间；
 * 内容定高（无固定内联高）；悬停三钮（复制散花+浮文 / 打开原文 / 删除确认，无编辑）；无展开入口；书签卡不动。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import ExcerptVaultList from '@/pages/vault/ExcerptVaultList.vue'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'

type MountResult = { app: App; root: HTMLElement }

function excerptRow(overrides: Partial<ExcerptVaultListRow> = {}): ExcerptVaultListRow {
  return {
    id: 'excerpt-1',
    kind: 'text_excerpt',
    title: '',
    subtitle: '',
    excerpt: 'body preview text',
    note: null,
    latestNote: null,
    noteCount: 0,
    href: 'chrome-extension://test/detail.html?id=excerpt-1',
    savedAt: '2026-01-15T10:00:00.000Z',
    savedAtLabel: 'Jan 15',
    savedAtTitle: 'Jan 15, 2026, 10:00 AM',
    updatedAt: '2026-01-15T10:00:00.000Z',
    ...overrides
  }
}

function mountList(
  rows: readonly ExcerptVaultListRow[],
  options?: {
    detailExportMode?: boolean
    onRequestDelete?: (row: ExcerptVaultListRow) => void
  }
): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 800
  })
  const app = createApp({
    setup() {
      return () =>
        h(ExcerptVaultList, {
          rows,
          detailExportMode: options?.detailExportMode ?? false,
          selectedDetailExportIds: new Set<string>(),
          detailExportSelectionRevision: 0,
          ...(options?.onRequestDelete ? { onRequestDelete: options.onRequestDelete } : {})
        })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('ExcerptVaultList 暖纸摘录卡方案 B', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
      i18n: {
        getMessage: (key: string, subs?: string | string[]) => {
          if (key === 'vault_highlight_note_count_many') {
            const count = Array.isArray(subs) ? subs[0] : (subs ?? '')
            return `共 ${count} 条`
          }
          if (key === 'vault_highlight_note_count_one') {
            return '1 条'
          }
          return key
        },
        getUILanguage: () => 'zh-CN'
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('row.title 非空：标题小字位于正文上方；Highlight 内容定高无固定 style.height；无展开按钮', async () => {
    const { app, root } = mountList([
      excerptRow({
        id: 'titled',
        title: 'Imaging: from echo to maps',
        excerpt: 'body preview text',
        latestNote: '最新一条原话批注',
        noteCount: 3
      })
    ])
    mounts.push({ app, root })
    await nextTick()

    const item = root.querySelector('.excerpt-vault-item') as HTMLElement | null
    expect(item?.classList.contains('excerpt-vault-item--titled')).toBe(true)
    // 内容定高：Highlight 不设内联固定 height
    expect(item?.style.height).toBe('')

    const quote = root.querySelector('.type-card-highlight-quote')
    expect(quote).toBeTruthy()
    const titleEl = quote?.querySelector('.type-card-highlight-quote__formal-title')
    const bodyEl = quote?.querySelector('.type-card-highlight-quote__body')
    const noteEl = quote?.querySelector('.type-card-highlight-quote__note')
    const footerEl = quote?.querySelector('.type-card-highlight-quote__footer')
    expect(titleEl?.textContent).toContain('Imaging: from echo to maps')
    expect(bodyEl?.textContent).toContain('body preview text')
    expect(noteEl?.querySelector('.type-card-highlight-quote__note-text')?.textContent).toBe(
      '最新一条原话批注'
    )
    expect(noteEl?.querySelector('.type-card-highlight-quote__note-count')?.textContent).toBe(
      '共 3 条'
    )

    // DOM 顺序：标题 → 正文 → 最新批注 → 页脚来源时间
    expect(
      Boolean(titleEl!.compareDocumentPosition(bodyEl!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true)
    expect(
      Boolean(bodyEl!.compareDocumentPosition(noteEl!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true)
    expect(
      Boolean(noteEl!.compareDocumentPosition(footerEl!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true)

    // 无展开更多入口
    expect(quote?.querySelector('button')).toBeNull()

    const activate = root.querySelector('.app-vault-item-card__activate')
    expect(activate?.getAttribute('aria-label') ?? '').toContain('Imaging: from echo to maps')
  })

  it('row.title / latestNote 为空：不渲染标题槽与批注槽（有才显）', async () => {
    const { app, root } = mountList([
      excerptRow({ id: 'plain', title: '', excerpt: 'only body', latestNote: null, noteCount: 0 })
    ])
    mounts.push({ app, root })
    await nextTick()

    const quote = root.querySelector('.type-card-highlight-quote')
    expect(quote).toBeTruthy()
    expect(quote?.querySelector('.type-card-highlight-quote__formal-title')).toBeNull()
    expect(quote?.querySelector('.type-card-highlight-quote__note')).toBeNull()
    expect(quote?.querySelector('.type-card-highlight-quote__body')?.textContent).toContain(
      'only body'
    )
  })

  it('悬停工具条：仅复制(散花+浮文) / 打开原文(有 URL) / 删除(发事件走确认)，无编辑按钮', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const onRequestDelete = vi.fn()

    const row = excerptRow({
      id: 'act-1',
      excerpt: 'copy me please',
      sourceUrl: 'https://example.com/article',
      domain: 'example.com'
    })
    const { app, root } = mountList([row], { onRequestDelete })
    mounts.push({ app, root })
    await nextTick()

    const actions = root.querySelector('.lib-item-actions')
    expect(actions?.querySelectorAll('button').length).toBe(3)
    const copyBtn = actions?.querySelector<HTMLButtonElement>('[data-testid="excerpt-action-copy"]')
    const openBtn = actions?.querySelector<HTMLButtonElement>('[data-testid="excerpt-action-open"]')
    const delBtn = actions?.querySelector<HTMLButtonElement>(
      '[data-testid="excerpt-action-delete"]'
    )
    expect(copyBtn).toBeTruthy()
    expect(openBtn).toBeTruthy()
    expect(delBtn).toBeTruthy()

    copyBtn!.click()
    await nextTick()
    await Promise.resolve()
    await nextTick()
    expect(writeText).toHaveBeenCalledWith('copy me please')
    expect(document.body.querySelector('[data-testid="mc-float-label"]')?.textContent).toContain(
      'micro_confirm_copied'
    )

    openBtn!.click()
    expect(openSpy).toHaveBeenCalledWith(
      'https://example.com/article',
      '_blank',
      'noopener,noreferrer'
    )

    delBtn!.click()
    expect(onRequestDelete).toHaveBeenCalledWith(row)
  })

  it('手动无 URL 摘录：不渲染打开原文钮，编辑态隐藏悬停工具条', async () => {
    const manualRow = excerptRow({ id: 'manual-1', excerpt: 'typed note' })
    const m1 = mountList([manualRow])
    mounts.push(m1)
    await nextTick()
    expect(m1.root.querySelector('[data-testid="excerpt-action-open"]')).toBeNull()
    expect(m1.root.querySelectorAll('.lib-item-actions button').length).toBe(2)

    const m2 = mountList([manualRow], { detailExportMode: true })
    mounts.push(m2)
    await nextTick()
    expect(m2.root.querySelector('.lib-item-actions')).toBeNull()
  })

  it('书签卡不动：仍固定 96+gap stride，不挂摘录悬停工具条', async () => {
    const { app, root } = mountList([
      excerptRow({
        id: 'bm',
        kind: 'bookmark',
        title: 'Bookmark title',
        excerpt: null,
        sourceUrl: 'https://example.com/bm',
        href: 'https://example.com/bm'
      })
    ])
    mounts.push({ app, root })
    await nextTick()

    const item = root.querySelector('.excerpt-vault-item') as HTMLElement | null
    expect(item?.style.height).toBe(`${BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX}px`)
    expect(root.querySelector('.excerpt-vault-item--titled')).toBeNull()
    expect(root.querySelector('.type-card-highlight-quote')).toBeNull()
    expect(root.querySelector('.lib-item-actions')).toBeNull()
    expect(root.querySelector('.type-card-bookmark-doc__title')?.textContent).toContain(
      'Bookmark title'
    )
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBe(96)
  })
})
