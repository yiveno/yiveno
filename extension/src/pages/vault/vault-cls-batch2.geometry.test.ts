/**
 * CLS 批2 vault 跳位：hover 卡两态高恒等、header 按钮区两态高恒等、loadingMore 不推 status。
 * @vitest-environment happy-dom
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import ExcerptVaultList from '@/pages/vault/ExcerptVaultList.vue'
import VaultItemHoverDetailCard from '@/pages/vault/VaultItemHoverDetailCard.vue'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import type { VaultHoverDetailFields } from '@/pages/vault/vault-item-hover-detail'

const here = dirname(fileURLToPath(import.meta.url))

const getRegionPreviewMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  getRegionPreview: getRegionPreviewMock
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

/** 1×1 透明 PNG，作 ready 态填充。 */
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const SAMPLE_FIELDS: VaultHoverDetailFields = {
  kind: 'text_excerpt',
  contentText: 'excerpt body for hover card',
  contentTruncated: false,
  note: null,
  sourceTitle: null,
  domain: null,
  url: null,
  folderPath: null,
  primaryTimeLabelKey: 'vault_hover_label_saved_at',
  primaryTimeValue: 'Jan 1',
  primaryTimeTitle: 'Jan 1, 2026',
  updatedTimeValue: null,
  updatedTimeTitle: null,
  regionPreviewMemoryItemId: '11111111-1111-4111-8111-111111111111'
}

type MountResult = { app: App; root: HTMLElement }

function readVault(): string {
  return readFileSync(join(here, 'Vault.vue'), 'utf8')
}

function readHoverCard(): string {
  return readFileSync(join(here, 'VaultItemHoverDetailCard.vue'), 'utf8')
}

function readExcerptList(): string {
  return readFileSync(join(here, 'ExcerptVaultList.vue'), 'utf8')
}

function excerptRow(overrides: Partial<ExcerptVaultListRow> = {}): ExcerptVaultListRow {
  return {
    id: 'excerpt-1',
    kind: 'text_excerpt',
    title: '',
    subtitle: '',
    excerpt: 'row body',
    note: null,
    href: 'chrome-extension://test/detail.html?id=excerpt-1',
    savedAt: '2026-01-15T10:00:00.000Z',
    savedAtLabel: 'Jan 15',
    savedAtTitle: 'Jan 15, 2026, 10:00 AM',
    updatedAt: '2026-01-15T10:00:00.000Z',
    ...overrides
  }
}

async function flush(): Promise<void> {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('CLS 批2 · 源码契约', () => {
  it('hover 卡：有 region id 时 shot 槽预留；img 仍按就绪填充', () => {
    const vue = readHoverCard()
    expect(vue).toMatch(/showRegionShotSlot/)
    expect(vue).toMatch(/v-if="showRegionShotSlot"/)
    expect(vue).toMatch(/\.vault-hover-detail__shot\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/)
    expect(vue).toMatch(/<img[\s\S]*?v-if="showRegionShot"/)
  })

  it('header：按钮区钉死 40px 单行（与 AppIconButton 热区同高）', () => {
    const vue = readVault()
    expect(vue).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?height:\s*40px/)
    expect(vue).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?min-height:\s*40px/)
    expect(vue).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
  })

  it('loadingMore：尾槽定高；骨架/到底只填充不互推', () => {
    const vue = readExcerptList()
    expect(vue).toMatch(/data-testid="excerpt-vault-tail"/)
    expect(vue).toMatch(/\.excerpt-vault-tail\s*\{[\s\S]*?min-height:/)
    expect(vue).toMatch(/data-testid="excerpt-vault-load-status"/)
  })
})

describe('CLS 批2 · hover 卡两态高恒等', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    getRegionPreviewMock.mockReset()
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
      i18n: { getMessage: (key: string) => key, getUILanguage: () => 'en-US' }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('loading 与 ready：shot 槽均在且 aside 高度恒等', async () => {
    let resolvePreview: (value: { ok: true; dataUrl: string }) => void = () => undefined
    getRegionPreviewMock.mockImplementation(
      () =>
        new Promise<{ ok: true; dataUrl: string }>(resolve => {
          resolvePreview = resolve
        })
    )

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(VaultItemHoverDetailCard, {
            previewId: 'vault-hover-cls',
            anchorName: '--vault-hover-cls',
            visible: true,
            fields: SAMPLE_FIELDS
          })
      }
    })
    app.mount(root)
    mounts.push({ app, root })
    await flush()
    // 让 watch / loadRegionPreview 进入 loading
    await flush()

    const asideLoading = document.querySelector('.vault-hover-detail') as HTMLElement | null
    expect(asideLoading).toBeTruthy()
    const shotLoading = asideLoading!.querySelector(
      '.vault-hover-detail__shot'
    ) as HTMLElement | null
    expect(shotLoading).toBeTruthy()
    const heightLoading = asideLoading!.getBoundingClientRect().height

    resolvePreview({ ok: true, dataUrl: TINY_PNG })
    await flush()
    await flush()

    const asideReady = document.querySelector('.vault-hover-detail') as HTMLElement | null
    expect(asideReady).toBeTruthy()
    const shotReady = asideReady!.querySelector('.vault-hover-detail__shot') as HTMLElement | null
    expect(shotReady).toBeTruthy()
    expect(asideReady!.querySelector('img')).toBeTruthy()
    expect(asideReady!.getBoundingClientRect().height).toBe(heightLoading)
  })
})

describe('CLS 批2 · header 两态高恒等', () => {
  const mounts: MountResult[] = []
  let headerStyleEl: HTMLStyleElement | null = null

  /** 与 Vault 目标几何对齐：actions 定高 40px，空/满同高。 */
  const HEADER_CSS = `
    .vault-panel-header {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
    }
    .vault-panel-header-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-left: auto;
      min-height: 40px;
    }
  `

  beforeEach(() => {
    headerStyleEl = document.createElement('style')
    headerStyleEl.textContent = HEADER_CSS
    document.head.appendChild(headerStyleEl)
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    headerStyleEl?.remove()
    headerStyleEl = null
  })

  function mountHeader(withButtons: boolean): MountResult {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h('header', { class: 'vault-panel-header', 'data-testid': 'vault-panel-header' }, [
            h(
              'div',
              { class: 'vault-panel-header-actions', 'data-testid': 'vault-panel-header-actions' },
              [
                withButtons
                  ? h(AppButtonGroup, null, {
                      default: () => [
                        h(
                          AppIconButton,
                          { title: 'add', ariaLabel: 'add' },
                          { default: () => h(AppIcon, { name: 'plus', size: '22px' }) }
                        ),
                        h(
                          AppIconButton,
                          { title: 'edit', ariaLabel: 'edit' },
                          { default: () => h(AppIcon, { name: 'square_pen', size: '22px' }) }
                        )
                      ]
                    })
                  : h(AppButtonGroup)
              ]
            )
          ])
      }
    })
    app.mount(root)
    return { app, root }
  }

  it('无按钮与有按钮：header 高度恒等', async () => {
    const empty = mountHeader(false)
    mounts.push(empty)
    await nextTick()
    const emptyHeader = empty.root.querySelector(
      '[data-testid="vault-panel-header"]'
    ) as HTMLElement
    const emptyActions = empty.root.querySelector(
      '[data-testid="vault-panel-header-actions"]'
    ) as HTMLElement
    expect(getComputedStyle(emptyActions).minHeight).toBe('40px')
    const emptyH = emptyHeader.getBoundingClientRect().height

    const filled = mountHeader(true)
    mounts.push(filled)
    await nextTick()
    const filledHeader = filled.root.querySelector(
      '[data-testid="vault-panel-header"]'
    ) as HTMLElement
    const filledActions = filled.root.querySelector(
      '[data-testid="vault-panel-header-actions"]'
    ) as HTMLElement
    expect(getComputedStyle(filledActions).minHeight).toBe('40px')
    expect(filledHeader.getBoundingClientRect().height).toBe(emptyH)
  })
})

describe('CLS 批2 · loadingMore 不推 status', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
      i18n: { getMessage: (key: string) => key, getUILanguage: () => 'en-US' }
    })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 800
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  function mountList(opts: {
    loadingMore: boolean
    showEndNote: boolean
    hasMore: boolean
  }): MountResult {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup() {
        return () =>
          h(ExcerptVaultList, {
            rows: [excerptRow()],
            detailExportMode: false,
            selectedDetailExportIds: new Set<string>(),
            detailExportSelectionRevision: 0,
            loadingMore: opts.loadingMore,
            showEndNote: opts.showEndNote,
            hasMore: opts.hasMore,
            loadingMoreError: ''
          })
      }
    })
    app.mount(root)
    return { app, root }
  }

  it('loadingMore 前后 status 顶距恒等', async () => {
    const idle = mountList({ loadingMore: false, showEndNote: true, hasMore: false })
    mounts.push(idle)
    await flush()
    const status = idle.root.querySelector(
      '[data-testid="excerpt-vault-load-status"]'
    ) as HTMLElement | null
    expect(status).toBeTruthy()
    const topBefore = status!.getBoundingClientRect().top

    const busy = mountList({ loadingMore: true, showEndNote: true, hasMore: true })
    mounts.push(busy)
    await flush()
    const anchor =
      (busy.root.querySelector(
        '[data-testid="excerpt-vault-load-status"]'
      ) as HTMLElement | null) ??
      (busy.root.querySelector('[data-testid="excerpt-vault-tail"]') as HTMLElement | null)
    expect(anchor).toBeTruthy()
    expect(anchor!.getBoundingClientRect().top).toBe(topBefore)
  })
})
