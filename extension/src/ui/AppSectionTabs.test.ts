/**
 * AppSectionTabs：responsive 布局下 aria-orientation 随 matchMedia。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppSectionTabs, { type AppSectionTabItem } from '@/ui/AppSectionTabs.vue'

describe('AppSectionTabs 样式契约（F3）', () => {
  it('tab min-height 吃共享 --list-selection-row-min-height（36px）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    expect(source).toMatch(
      /\.app-section-tabs__tab\s*\{[\s\S]*?min-height:\s*var\(--list-selection-row-min-height\)/
    )
    expect(listSelection).toMatch(/--list-selection-row-min-height:\s*36px/)
  })

  it('默认 appearance=card；plain 去卡片壳（Settings 隔离）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    expect(source).toMatch(/appearance\?:\s*'card'\s*\|\s*'plain'/)
    expect(source).toContain("appearance: 'card'")
    expect(source).toContain('app-section-tabs--plain')
    expect(source).toContain('app-section-tabs--card')
  })

  it('窄宽横排有 overflow-x 与末端滚动提示（UIUX-14）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    expect(source).toMatch(/overflow-x:\s*auto/)
    expect(source).toMatch(/box-shadow:\s*inset/)
    expect(source).toContain('scrollIntoView')
  })

  it('对齐轴：轨道水平 padding 0；group-label 与 tab 同 --list-selection-row-pad-inline（§6.3.0）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    expect(source).toMatch(/\.app-section-tabs\s*\{[\s\S]*?padding:\s*var\(--space-2xs\)\s+0/)
    expect(source).toMatch(
      /\.app-section-tabs--plain\s*\{[\s\S]*?padding:\s*var\(--app-outlined-group-label-overhang\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs__group-label\s*\{[\s\S]*?padding:\s*0\s+var\(--list-selection-row-pad-inline\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs__tab\s*\{[\s\S]*?padding:\s*var\(--list-selection-row-pad-block\)\s+var\(--list-selection-row-pad-inline\)/
    )
  })

  it('选中字重不改行盒：label sizer 恒 semibold；icon 挂共享光学类（B5 纠错）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    expect(source).toContain('app-section-tabs__label-sizer')
    expect(source).toContain('app-section-tabs__label-text')
    expect(source).toMatch(
      /\.app-section-tabs__label-sizer\s*\{[\s\S]*?font-weight:\s*var\(--font-weight-semibold\)/
    )
    expect(source).toContain('list-selection-item__icon')
    expect(listSelection).toMatch(/\.list-selection-item__icon\s*\{[\s\S]*?translate:\s*0\s+-1px/)
    // 对齐轴单值：禁 calc(inset+宽+…) 抬 pad（B5 纠错二）
    expect(listSelection).toMatch(/--list-selection-row-pad-inline:\s*var\(--space-sm\)/)
  })

  it('选中/未选同行 pad；短条 inset+宽+gap ≤ pad-inline（B5 纠错三）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    const brand = readFileSync(
      resolve(import.meta.dirname, '../../../packages/design-tokens/css/brand.css'),
      'utf8'
    )

    // 1) 选中态不得另写水平 padding（与未选同 token）
    expect(source).not.toMatch(
      /\.app-section-tabs__tab--active[^{]*\{[^}]*padding(?:-inline|-left|-right)?:/
    )
    expect(source).toMatch(
      /\.app-section-tabs__tab\s*\{[\s\S]*?padding:\s*var\(--list-selection-row-pad-block\)\s+var\(--list-selection-row-pad-inline\)/
    )

    // 2) inset+宽 ≤ pad-inline − accent-to-icon-gap（token 算术：4+4 ≤ 12−4）
    expect(listSelection).toMatch(/--list-selection-accent-inset-inline:\s*var\(--space-2xs\)/)
    expect(listSelection).toMatch(/--list-selection-accent-width:\s*var\(--space-2xs\)/)
    expect(listSelection).toMatch(/--list-selection-accent-to-icon-gap:\s*var\(--space-2xs\)/)
    expect(listSelection).toMatch(/--list-selection-row-pad-inline:\s*var\(--space-sm\)/)
    const space2xs = Number(/--space-2xs:\s*(\d+)px/.exec(brand)?.[1])
    const spaceSm = Number(/--space-sm:\s*(\d+)px/.exec(brand)?.[1])
    expect(space2xs).toBeGreaterThan(0)
    expect(spaceSm).toBeGreaterThan(0)
    expect(space2xs + space2xs).toBeLessThanOrEqual(spaceSm - space2xs)
  })

  it('选中指示层 CSS anchor：无 JS 量测；anchor-name 仅选中行；指示层 transition（§6.2.2a）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    expect(source).toMatch(
      /\.app-section-tabs__tab:hover\s*\{[\s\S]*?background:\s*var\(--surface-chrome\)/
    )
    const extensionUi = readFileSync(
      resolve(import.meta.dirname, '../styles/extension-ui.css'),
      'utf8'
    )
    expect(extensionUi).toMatch(/@import\s+url\(['"]\.\.\/ui\/list-selection\.css['"]\)/)
    expect(source).not.toMatch(/<style\s+src=["'].*list-selection\.css/)

    // 指示层 DOM + 共享类；禁 JS 量测残留
    expect(source).toContain('list-selection-indicator')
    expect(source).toContain('app-section-tabs__indicator')
    expect(source).not.toContain('syncIndicator')
    expect(source).not.toContain('resolveOutlinedIndicatorStyle')
    expect(source).not.toContain('resolveCardTrackIndicatorStyle')
    expect(source).not.toContain('resolveListSelectionAccentPillVars')
    expect(source).not.toContain('list-selection-accent-pill')
    expect(source).not.toContain('ResizeObserver')
    expect(source).not.toContain('getBoundingClientRect')
    expect(source).not.toMatch(/\boffset(?:Width|Height|Top|Left|Parent)\b/)

    // anchor-name 仅挂选中行；指示层 position-anchor + inset anchor + transition
    expect(source).toContain('list-selection-item--selected')
    expect(listSelection).toMatch(
      /\.list-selection-item--selected\s*\{[\s\S]*?anchor-name:\s*var\(--list-selection-anchor-name\)/
    )
    expect(listSelection).not.toMatch(/\.list-selection-item(?!--selected)[^{]*\{[^}]*anchor-name:/)
    expect(listSelection).toMatch(
      /\.list-selection-indicator\s*\{[\s\S]*?position-anchor:\s*var\(--list-selection-anchor-name\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator\s*\{[\s\S]*?inset:\s*anchor\(top\)\s+anchor\(right\)\s+anchor\(bottom\)\s+anchor\(left\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator\s*\{[\s\S]*?transition:[\s\S]*?inset\s+var\(--motion-duration-medium\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator::before\s*\{[\s\S]*?left:\s*var\(--list-selection-accent-inset-inline\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator::before\s*\{[\s\S]*?width:\s*var\(--list-selection-accent-width\)/
    )
    expect(listSelection).toMatch(/\.list-selection-item:focus-visible\s*\{[\s\S]*?outline:\s*none/)
    // 选中 hover 透明，底只走指示层
    expect(source).toMatch(/\.list-selection-item--selected:hover[\s\S]*?background:\s*transparent/)
    expect(listSelection).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*?\.list-selection-indicator/
    )
  })

  it('Settings plain：描边分组容器 + 上边框嵌 label（Material outlined）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const sharedCss = readFileSync(resolve(import.meta.dirname, 'app-outlined-group.css'), 'utf8')
    expect(source).toContain('app-section-tabs__group')
    expect(source).toContain('app-outlined-group')
    expect(source).toContain('AppOutlinedGroupLabel')
    expect(source).toMatch(/gap:\s*var\(--app-outlined-group-gap\)/)
    expect(sharedCss).toMatch(
      /\.app-outlined-group\s*\{[\s\S]*?border:\s*1px\s+solid\s+var\(--border\)/
    )
    expect(sharedCss).toMatch(
      /\.app-outlined-group\s*\{[\s\S]*?border-radius:\s*var\(--radius-lg\)/
    )
    expect(sharedCss).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?position:\s*absolute/)
    expect(sharedCss).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?background:\s*transparent/)
    expect(sharedCss).toMatch(
      /\.app-outlined-group__label::before\s*\{[\s\S]*?background:\s*var\(--app-outlined-group-label-gap-fill\)/
    )
    expect(sharedCss).toMatch(/--app-outlined-group-label-gap-fill:\s*var\(--surface\)/)
    expect(sharedCss).toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?transform:\s*translateY\(-50%\)/
    )
  })

  it('Settings / Vault 共用 list-selection 弱浅底；禁 accent-soft', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    expect(source).not.toMatch(/surface-accent-soft/)
    expect(listSelection).toMatch(
      /--list-selection-fill:\s*color-mix\(in srgb,\s*var\(--on-surface\)\s+8%/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator\s*\{[\s\S]*?background:\s*var\(--list-selection-fill\)/
    )
    expect(source).not.toMatch(
      /\.app-section-tabs__tab--active\s*\{[\s\S]*?background:\s*var\(--surface-accent-soft\)/
    )
  })

  it('Settings plain 描边组：指示层贴行盒；内容盒 padding 恒定；组壳不参与定位', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const sharedCss = readFileSync(resolve(import.meta.dirname, 'app-outlined-group.css'), 'utf8')
    expect(sharedCss).toMatch(
      /\.app-outlined-group\s*\{[\s\S]*?border-radius:\s*var\(--radius-lg\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs--plain\s+\.app-section-tabs__group\s*\{[\s\S]*?gap:\s*0/
    )
    expect(source).toMatch(
      /--app-section-tabs-group-pad-inline:\s*calc\(var\(--space-2xs\)\s*\+\s*var\(--space-3xs\)\)/
    )
    expect(source).toMatch(
      /--app-outlined-group-label-inset-inline:\s*calc\(\s*var\(--app-section-tabs-group-pad-inline\)\s*\+\s*var\(--list-selection-row-pad-inline\)\s*\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs--plain\s+\.app-section-tabs__group\s*\{[\s\S]*?padding:\s*var\(--space-sm\)\s+var\(--app-section-tabs-group-pad-inline\)/
    )
    expect(sharedCss).toMatch(/--app-outlined-group-label-inset-inline:\s*var\(--space-sm\)/)
    expect(sharedCss).toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?left:\s*calc\(var\(--app-outlined-group-label-inset-inline\)\s*-\s*2px\)/
    )
    // 禁 first::after 负 top 上延进标题区；无 plain/card 指示层分支几何
    expect(source).not.toMatch(
      /\.app-section-tabs__tab:first-of-type::after\s*\{[\s\S]*?top:\s*calc\(-1\s*\*\s*var\(--space-sm\)\)/
    )
    expect(source).not.toContain('resolveOutlinedIndicatorStyle')
    expect(sharedCss).toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?z-index:\s*calc\(var\(--z-base\)\s*\+\s*2\)/
    )
    expect(source).not.toMatch(/\.app-section-tabs__tab:first-of-type\s*\{[\s\S]*?padding-top:/)
    expect(source).not.toMatch(/\.app-section-tabs__tab:last-of-type\s*\{[\s\S]*?padding-bottom:/)
    expect(source).toMatch(
      /\.app-section-tabs__tab\s*\{[\s\S]*?padding:\s*var\(--list-selection-row-pad-block\)\s+var\(--list-selection-row-pad-inline\)/
    )
  })
})

type MountResult = {
  app: App
  root: HTMLElement
}

type MediaListener = (event: MediaQueryListEvent) => void

function stubMatchMedia(matches: boolean): {
  setMatches: (next: boolean) => void
  restore: () => void
} {
  const listeners = new Set<MediaListener>()
  let current = matches
  const mql = {
    get matches() {
      return current
    },
    media: '(width <= 640px)',
    onchange: null,
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
      if (typeof listener === 'function') {
        listeners.add(listener as MediaListener)
      }
    },
    removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
      if (typeof listener === 'function') {
        listeners.delete(listener as MediaListener)
      }
    },
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  } as MediaQueryList

  const original = window.matchMedia
  window.matchMedia = vi.fn(() => mql) as unknown as typeof window.matchMedia

  return {
    setMatches(next: boolean) {
      current = next
      for (const listener of listeners) {
        listener({ matches: next } as MediaQueryListEvent)
      }
    },
    restore() {
      window.matchMedia = original
    }
  }
}

function mountTabs(layout: 'side' | 'top' | 'responsive'): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  // 直接挂目标组件，避免 createApp({ render }) 触发 vue/one-component-per-file
  const app = createApp(AppSectionTabs, {
    items: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' }
    ],
    modelValue: 'a',
    ariaLabel: 'Sections',
    panelId: 'panel',
    idPrefix: 'test',
    layout,
    'onUpdate:modelValue': () => undefined
  })
  app.mount(root)
  return { app, root }
}

describe('AppSectionTabs aria-orientation', () => {
  const mounts: MountResult[] = []
  let mediaStub: ReturnType<typeof stubMatchMedia> | null = null

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    mediaStub?.restore()
    mediaStub = null
  })

  it('layout=responsive 宽屏 vertical，窄屏 horizontal，并响应 matchMedia 变化', async () => {
    mediaStub = stubMatchMedia(false)
    const m = mountTabs('responsive')
    mounts.push(m)
    await nextTick()

    const tablist = m.root.querySelector('[role="tablist"]')
    expect(tablist?.getAttribute('aria-orientation')).toBe('vertical')

    mediaStub.setMatches(true)
    await nextTick()
    expect(tablist?.getAttribute('aria-orientation')).toBe('horizontal')

    mediaStub.setMatches(false)
    await nextTick()
    expect(tablist?.getAttribute('aria-orientation')).toBe('vertical')
  })

  it('layout=side 固定 vertical；layout=top 固定 horizontal', async () => {
    mediaStub = stubMatchMedia(true)
    const side = mountTabs('side')
    mounts.push(side)
    await nextTick()
    expect(side.root.querySelector('[role="tablist"]')?.getAttribute('aria-orientation')).toBe(
      'vertical'
    )

    const top = mountTabs('top')
    mounts.push(top)
    await nextTick()
    expect(top.root.querySelector('[role="tablist"]')?.getAttribute('aria-orientation')).toBe(
      'horizontal'
    )
  })

  it('无 matchMedia 时 responsive 回退 vertical', async () => {
    const original = window.matchMedia
    // @ts-expect-error 测试无 matchMedia 环境
    window.matchMedia = undefined
    try {
      const m = mountTabs('responsive')
      mounts.push(m)
      await nextTick()
      expect(m.root.querySelector('[role="tablist"]')?.getAttribute('aria-orientation')).toBe(
        'vertical'
      )
    } finally {
      window.matchMedia = original
    }
  })
})

/** createApp(Comp, props) 对后续 props 突变不重渲；用 h+ref 宿主保证 v-model 类更新。 */
function mountSectionTabsHost(options: {
  layout: 'side' | 'top' | 'responsive'
  items: readonly AppSectionTabItem[]
  idPrefix: string
  appearance?: 'card' | 'plain'
}): {
  mount: MountResult
  selected: { value: string }
} {
  const selected = { value: options.items[0]!.id }
  const modelValue = ref(selected.value)
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    name: 'AppSectionTabsTestHost',
    setup() {
      return () =>
        h(AppSectionTabs, {
          items: options.items,
          modelValue: modelValue.value,
          ariaLabel: 'Sections',
          panelId: 'panel',
          idPrefix: options.idPrefix,
          layout: options.layout,
          ...(options.appearance ? { appearance: options.appearance } : {}),
          'onUpdate:modelValue': (id: string) => {
            selected.value = id
            modelValue.value = id
          }
        })
    }
  })
  app.mount(root)
  return { mount: { app, root }, selected }
}

function mountGroupedTabs(layout: 'side' | 'top' | 'responsive'): {
  mount: MountResult
  selected: { value: string }
} {
  return mountSectionTabsHost({
    layout,
    idPrefix: 'grouped',
    items: [
      { id: 'account', label: 'Account', groupLabel: 'Account group' },
      { id: 'plan_usage', label: 'Usage' },
      { id: 'capture', label: 'Capture', groupLabel: 'App group' }
    ]
  })
}

function mountPlainGroupedTabs(layout: 'side' | 'top' | 'responsive'): {
  mount: MountResult
  selected: { value: string }
} {
  return mountSectionTabsHost({
    layout,
    idPrefix: 'plain-grouped',
    appearance: 'plain',
    items: [
      { id: 'account', label: 'Account', groupLabel: 'Account group' },
      { id: 'plan_usage', label: 'Usage' },
      { id: 'capture', label: 'Capture', groupLabel: 'App group' },
      { id: 'privacy', label: 'Privacy', groupLabel: 'Data group' }
    ]
  })
}

describe('AppSectionTabs 分组标题', () => {
  const mounts: MountResult[] = []
  let mediaStub: ReturnType<typeof stubMatchMedia> | null = null

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    mediaStub?.restore()
    mediaStub = null
  })

  it('竖排渲染分组小标题；标题非 tab、不可聚焦', async () => {
    mediaStub = stubMatchMedia(false)
    const { mount } = mountGroupedTabs('side')
    mounts.push(mount)
    await nextTick()

    const labels = [
      ...mount.root.querySelectorAll('.app-section-tabs__group-label, .app-outlined-group__label')
    ] as HTMLElement[]
    expect(labels.map(el => el.textContent?.trim())).toEqual(['Account group', 'App group'])
    for (const label of labels) {
      expect(label.getAttribute('aria-hidden')).toBe('true')
      expect(label.getAttribute('role')).toBeNull()
      expect(label.tabIndex).toBe(-1)
    }

    const tabs = [...mount.root.querySelectorAll('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs.map(tab => tab.id)).toEqual([
      'grouped-tab-account',
      'grouped-tab-plan_usage',
      'grouped-tab-capture'
    ])
  })

  it('plain 竖排：三组描边容器包住组内 tab；label 在组内', async () => {
    mediaStub = stubMatchMedia(false)
    const { mount } = mountPlainGroupedTabs('side')
    mounts.push(mount)
    await nextTick()

    const groups = [...mount.root.querySelectorAll('.app-section-tabs__group.app-outlined-group')]
    expect(groups).toHaveLength(3)
    expect(
      groups.map(g => g.querySelector('.app-outlined-group__label')?.textContent?.trim())
    ).toEqual(['Account group', 'App group', 'Data group'])
    expect(groups[0]?.querySelectorAll('[role="tab"]')).toHaveLength(2)
    expect(groups[1]?.querySelectorAll('[role="tab"]')).toHaveLength(1)
    expect(groups[2]?.querySelectorAll('[role="tab"]')).toHaveLength(1)
    expect(mount.root.querySelectorAll('[role="tab"]')).toHaveLength(4)
  })

  it('窄屏横排不渲染分组标题', async () => {
    mediaStub = stubMatchMedia(true)
    const { mount } = mountGroupedTabs('responsive')
    mounts.push(mount)
    await nextTick()
    expect(
      mount.root.querySelectorAll('.app-section-tabs__group-label, .app-outlined-group__label')
    ).toHaveLength(0)
    expect(mount.root.querySelectorAll('[role="tab"]')).toHaveLength(3)
  })

  it('方向键只在真实 tab 间移动，跳过分组标题', async () => {
    mediaStub = stubMatchMedia(false)
    const { mount, selected } = mountGroupedTabs('side')
    mounts.push(mount)
    await nextTick()

    const firstTab = mount.root.querySelector('#grouped-tab-account') as HTMLButtonElement
    firstTab.focus()
    firstTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    expect(selected.value).toBe('plan_usage')
    expect(document.activeElement?.id).toBe('grouped-tab-plan_usage')

    const secondTab = mount.root.querySelector('#grouped-tab-plan_usage') as HTMLButtonElement
    secondTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(selected.value).toBe('capture')
    expect(document.activeElement?.id).toBe('grouped-tab-capture')
  })
})

describe('AppSectionTabs 选中指示层 CSS anchor', () => {
  const mounts: MountResult[] = []
  let mediaStub: ReturnType<typeof stubMatchMedia> | null = null

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    mediaStub?.restore()
    mediaStub = null
  })

  it('指示层 DOM 存在；仅选中行挂 selected；键盘切换后跟随', async () => {
    mediaStub = stubMatchMedia(false)
    const { mount, selected } = mountGroupedTabs('side')
    mounts.push(mount)
    await nextTick()

    const indicator = mount.root.querySelector(
      '.app-section-tabs__indicator.list-selection-indicator'
    )
    expect(indicator).toBeTruthy()
    expect(indicator?.getAttribute('aria-hidden')).toBe('true')

    const first = mount.root.querySelector('#grouped-tab-account') as HTMLButtonElement
    expect(first.classList.contains('list-selection-item--selected')).toBe(true)
    expect(mount.root.querySelectorAll('.list-selection-item--selected')).toHaveLength(1)

    first.focus()
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()

    expect(selected.value).toBe('plan_usage')
    expect(first.classList.contains('list-selection-item--selected')).toBe(false)
    const second = mount.root.querySelector('#grouped-tab-plan_usage') as HTMLButtonElement
    expect(second.classList.contains('list-selection-item--selected')).toBe(true)
    expect(mount.root.querySelectorAll('.list-selection-item--selected')).toHaveLength(1)
  })
})
