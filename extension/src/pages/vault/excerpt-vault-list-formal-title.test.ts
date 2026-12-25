/**
 * 摘录正式标题双行：title 非空主+次行；空标题单行正文；aria 以标题为名；行高两形态。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  EXCERPT_VAULT_TITLED_ROW_HEIGHT,
  getExcerptVaultRowStride
} from '@/core/memory/vault-excerpt-virtual-list'
import { BOOKMARK_VAULT_ROW_HEIGHT } from '@/core/memory/bookmark-vault-index'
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
    href: 'chrome-extension://test/detail.html?id=excerpt-1',
    savedAt: '2026-01-15T10:00:00.000Z',
    savedAtLabel: 'Jan 15',
    savedAtTitle: 'Jan 15, 2026, 10:00 AM',
    updatedAt: '2026-01-15T10:00:00.000Z',
    ...overrides
  }
}

function mountList(rows: readonly ExcerptVaultListRow[]): MountResult {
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
          detailExportMode: false,
          selectedDetailExportIds: new Set<string>(),
          detailExportSelectionRevision: 0
        })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('ExcerptVaultList 正式标题双行', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
      i18n: {
        getMessage: (key: string) => key,
        getUILanguage: () => 'en-US'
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

  it('row.title 非空：主行标题 + 次行正文；行高双行；aria 含标题', async () => {
    const { app, root } = mountList([
      excerptRow({
        id: 'titled',
        title: 'Imaging: from echo to maps',
        excerpt: 'body preview text'
      })
    ])
    mounts.push({ app, root })
    await nextTick()

    const item = root.querySelector('.excerpt-vault-item')
    expect(item?.classList.contains('excerpt-vault-item--titled')).toBe(true)
    expect((item as HTMLElement | null)?.style.height).toBe(`${getExcerptVaultRowStride(true)}px`)
    expect(EXCERPT_VAULT_TITLED_ROW_HEIGHT).toBe(114)

    const quote = root.querySelector('.type-card-highlight-quote')
    expect(quote).toBeTruthy()
    expect(quote?.querySelector('.type-card-highlight-quote__formal-title')?.textContent).toContain(
      'Imaging: from echo to maps'
    )
    expect(quote?.querySelector('.type-card-highlight-quote__body')?.textContent).toContain(
      'body preview text'
    )

    const activate = root.querySelector('.app-vault-item-card__activate')
    expect(activate?.getAttribute('aria-label') ?? '').toContain('Imaging: from echo to maps')
  })

  it('row.title 为空：双行几何仍在；标题空槽定高；正文填充；不露 derived', async () => {
    const { app, root } = mountList([
      excerptRow({ id: 'derived', title: '', excerpt: 'only body' })
    ])
    mounts.push({ app, root })
    await nextTick()

    const item = root.querySelector('.excerpt-vault-item')
    expect(item?.classList.contains('excerpt-vault-item--titled')).toBe(true)
    expect((item as HTMLElement | null)?.style.height).toBe(`${getExcerptVaultRowStride(true)}px`)
    expect(EXCERPT_VAULT_TITLED_ROW_HEIGHT).toBe(114)

    const quote = root.querySelector('.type-card-highlight-quote')
    expect(quote).toBeTruthy()
    expect(quote?.querySelector('.type-card-highlight-quote__formal-title')).toBeNull()
    expect(quote?.querySelector('.type-card-highlight-quote__body')?.textContent).toContain(
      'only body'
    )

    const activate = root.querySelector('.app-vault-item-card__activate')
    expect(activate?.getAttribute('aria-label') ?? '').toContain('only body')
  })

  it('书签仍单行标题，不走摘录双行栈', async () => {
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

    expect(root.querySelector('.excerpt-vault-item--titled')).toBeNull()
    expect(root.querySelector('.type-card-highlight-quote')).toBeNull()
    expect(root.querySelector('.type-card-bookmark-doc__title')?.textContent).toContain(
      'Bookmark title'
    )
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBe(96)
  })
})
