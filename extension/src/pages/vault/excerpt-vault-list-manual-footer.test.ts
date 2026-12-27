/**
 * 平铺卡页脚：手动无来源显示 manual 出处文案；有 URL 显示来源域；无 isManualSourcePlaceholder Vue warn。
 * TypeCard 后页脚走 TypeCardHighlightQuote（highlighter + originLabel），不再有 keyboard 专用 class。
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

  it('手动无来源：footer 渲染 originLabel（manual 文案）', async () => {
    const m = mountList([excerptRow()], captureWarn)
    mounts.push(m)
    await nextTick()

    const origin = m.root.querySelector('.type-card-highlight-quote__origin-label')
    expect(origin).toBeTruthy()
    expect(origin?.textContent?.trim().length ?? 0).toBeGreaterThan(0)
  })

  it('有 sourceUrl：footer 仍有 origin 行（域/来源文案）', async () => {
    const m = mountList(
      [excerptRow({ sourceUrl: 'https://example.com/x', domain: 'example.com' })],
      captureWarn
    )
    mounts.push(m)
    await nextTick()

    const origin = m.root.querySelector('.type-card-highlight-quote__origin-label')
    expect(origin).toBeTruthy()
    expect(origin?.textContent ?? '').toContain('example.com')
  })

  it('渲染时不出现 isManualSourcePlaceholder 未定义 Vue warn', async () => {
    const m = mountList(
      [
        excerptRow(),
        excerptRow({
          id: 'excerpt-2',
          sourceUrl: 'https://example.com/y',
          domain: 'example.com'
        })
      ],
      captureWarn
    )
    mounts.push(m)
    await nextTick()

    expect(vueWarns.some(w => w.includes('isManualSourcePlaceholder'))).toBe(false)
  })
})
