/**
 * AUD-14：书签树行 treeitem / aria-level / aria-expanded。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { BookmarkVaultVisibleRow } from '@/core/memory/bookmark-vault-index'
import BookmarkVaultTreeRow from '@/pages/vault/BookmarkVaultTreeRow.vue'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/i18n/format-vault-saved-at', () => ({
  formatVaultSavedAt: () => 'Jun 1',
  formatVaultSavedAtTitle: () => 'Jun 1, 2026, 12:00 AM'
}))

beforeAll(() => {
  vi.stubGlobal('chrome', {
    i18n: {
      getMessage: (key: string) => key,
      getUILanguage: () => 'en'
    },
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`
    }
  })
})

type MountResult = { app: App; root: HTMLElement }

function mountRow(row: BookmarkVaultVisibleRow, treeTabIndex: 0 | -1 = 0): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(BookmarkVaultTreeRow, {
          row,
          treeTabIndex,
          'data-tree-chrome-id': row.chromeId
        })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('BookmarkVaultTreeRow aria', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('文件夹行：treeitem + aria-level=depth+1 + aria-expanded', async () => {
    const m = mountRow({
      kind: 'folder',
      chromeId: 'f1',
      depth: 0,
      title: 'Root',
      hasNote: false,
      expanded: true
    })
    mounts.push(m)
    await nextTick()
    const item = m.root.querySelector('[role="treeitem"]')
    expect(item).toBeTruthy()
    expect(item?.getAttribute('aria-level')).toBe('1')
    expect(item?.getAttribute('aria-expanded')).toBe('true')
    expect(item?.getAttribute('tabindex')).toBe('0')
  })

  it('书签行：treeitem + aria-level；无 aria-expanded', async () => {
    const m = mountRow({
      kind: 'bookmark',
      chromeId: 'b1',
      depth: 2,
      title: 'Page',
      url: 'https://example.com',
      hasNote: false,
      savedAt: '2026-06-01T00:00:00.000Z'
    })
    mounts.push(m)
    await nextTick()
    const item = m.root.querySelector('[role="treeitem"]')
    expect(item).toBeTruthy()
    expect(item?.getAttribute('aria-level')).toBe('3')
    expect(item?.hasAttribute('aria-expanded')).toBe(false)
    const activate = m.root.querySelector('.app-vault-item-card__activate')
    expect(activate?.getAttribute('tabindex')).toBe('-1')
    expect(activate?.getAttribute('aria-label')?.length ?? 0).toBeLessThanOrEqual(120)
  })

  it('书签行页脚右：创建/收藏时刻', async () => {
    const m = mountRow({
      kind: 'bookmark',
      chromeId: 'b2',
      depth: 0,
      title: 'Guide',
      url: 'https://owl.purdue.edu/owl/apa',
      hasNote: false,
      savedAt: '2026-06-01T00:00:00.000Z'
    })
    mounts.push(m)
    await nextTick()
    const time = m.root.querySelector('time.type-card-bookmark-doc__saved')
    expect(time).toBeTruthy()
    expect(time?.getAttribute('datetime')).toBe('2026-06-01T00:00:00.000Z')
    expect(time?.textContent?.trim()).toBe('Jun 1')
  })
})
