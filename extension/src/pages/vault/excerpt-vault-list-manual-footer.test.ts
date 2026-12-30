/**
 * 平铺卡页脚：手动无来源仅 keyboard icon+title/aria；有 URL 保留域名文案；无录入方式可见文案。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ExcerptVaultList from '@/pages/vault/ExcerptVaultList.vue'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'

type MountResult = { app: App; root: HTMLElement }

function excerptRow(overrides: Partial<ExcerptVaultListRow> = {}): ExcerptVaultListRow {
  return {
    id: 'excerpt-1',
    kind: 'text_excerpt',
    title: '',
    subtitle: '',
    excerpt: 'hand typed excerpt',
    note: null,
    href: 'chrome-extension://test/detail.html?id=excerpt-1',
    savedAt: '2026-01-15T10:00:00.000Z',
    savedAtLabel: 'Jan 15',
    savedAtTitle: 'Jan 15, 2026, 10:00 AM',
    updatedAt: '2026-01-15T10:00:00.000Z',
    captureKind: 'manual',
    ...overrides
  }
}

function mountList(
  rows: readonly ExcerptVaultListRow[],
  onWarn?: (msg: string, trace: string) => void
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
          detailExportMode: false,
          selectedDetailExportIds: new Set<string>(),
          detailExportSelectionRevision: 0
        })
    }
  })
  // 须在 mount 前挂上，否则首帧 warn 漏抓
  if (onWarn) {
    app.config.warnHandler = (msg, _instance, trace) => {
      onWarn(msg, trace)
    }
  }
  app.mount(root)
  return { app, root }
}

describe('ExcerptVaultList 手动来源页脚', () => {
  const mounts: MountResult[] = []
  const vueWarns: string[] = []

  beforeEach(() => {
    vueWarns.length = 0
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
    vi.restoreAllMocks()
  })

  function captureWarn(msg: string, trace: string): void {
    vueWarns.push(`${msg}\n${trace}`)
  }

  it('手动无来源：无 originLabel 可见文案；keyboard glyph 带 title/aria', async () => {
    const m = mountList([excerptRow()], captureWarn)
    mounts.push(m)
    await nextTick()

    const originLabel = m.root.querySelector('.type-card-highlight-quote__origin-label')
    expect(originLabel).toBeNull()

    const glyph = m.root.querySelector('.type-card-highlight-quote__origin-glyph')
    expect(glyph).toBeTruthy()
    expect(glyph?.getAttribute('role')).toBe('img')
    expect(glyph?.getAttribute('title')).toBe('detail_capture_kind_manual')
    expect(glyph?.getAttribute('aria-label')).toBe('detail_capture_kind_manual')
    expect(m.root.textContent ?? '').not.toContain('detail_capture_kind_manual')
  })

  it('有 sourceUrl：footer 仍有域名文案；录入方式仅 icon title', async () => {
    const m = mountList(
      [
        excerptRow({
          captureKind: 'selection',
          sourceUrl: 'https://example.com/x',
          domain: 'example.com'
        })
      ],
      captureWarn
    )
    mounts.push(m)
    await nextTick()

    const origin = m.root.querySelector('.type-card-highlight-quote__origin-label')
    expect(origin).toBeTruthy()
    expect(origin?.textContent ?? '').toContain('example.com')

    const glyph = m.root.querySelector('.type-card-highlight-quote__origin-glyph')
    expect(glyph?.getAttribute('title')).toBe('detail_capture_kind_selection')
    expect(glyph?.getAttribute('aria-label')).toBe('detail_capture_kind_selection')
    expect(origin?.textContent ?? '').not.toContain('detail_capture_kind_selection')
  })

  it('渲染时不出现未定义 Vue warn', async () => {
    const m = mountList(
      [
        excerptRow(),
        excerptRow({
          id: 'excerpt-2',
          captureKind: 'selection',
          sourceUrl: 'https://example.com/y',
          domain: 'example.com'
        })
      ],
      captureWarn
    )
    mounts.push(m)
    await nextTick()

    expect(vueWarns).toEqual([])
  })
})
