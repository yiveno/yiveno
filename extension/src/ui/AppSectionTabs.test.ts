/**
 * AppSectionTabs：responsive 布局下 aria-orientation 随 matchMedia。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppSectionTabs from '@/ui/AppSectionTabs.vue'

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

  it('对齐轴：轨道水平 padding 0；group-label 与 tab 同 --space-sm（§6.3.0）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    expect(source).toMatch(/\.app-section-tabs\s*\{[\s\S]*?padding:\s*var\(--space-2xs\)\s+0/)
    expect(source).toMatch(
      /\.app-section-tabs--plain\s*\{[\s\S]*?padding:\s*var\(--app-outlined-group-label-overhang\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs__group-label\s*\{[\s\S]*?padding:\s*0\s+var\(--space-sm\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs__tab\s*\{[\s\S]*?padding:\s*var\(--list-selection-row-pad-block\)\s+var\(--list-selection-row-pad-inline\)/
    )
  })

  it('hover 用 surface-chrome；选中指示层走共享 list-selection（底+短条；§6.2.2a）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    expect(source).toMatch(
      /\.app-section-tabs__tab:hover\s*\{[\s\S]*?background:\s*var\(--surface-chrome\)/
    )
    // 共享样式走 extension-ui 全局 @import（禁 Vue style src 纯 css）
    const extensionUi = readFileSync(
      resolve(import.meta.dirname, '../styles/extension-ui.css'),
      'utf8'
    )
    expect(extensionUi).toMatch(/@import\s+url\(['"]\.\.\/ui\/list-selection\.css['"]\)/)
    expect(source).not.toMatch(/<style\s+src=["'].*list-selection\.css/)
    expect(source).toContain('list-selection-indicator')
    expect(source).toContain('list-selection-item')
    expect(source).toContain('resolveListSelectionAccentPillVars')
    expect(source).toContain('resolveCardTrackIndicatorStyle')
    // 几何只在共享层；组件内禁止再写指示层底色/短条
    expect(source).not.toMatch(/\.app-section-tabs__indicator::before\s*\{/)
    expect(source).not.toMatch(
      /\.app-section-tabs__indicator\s*\{[\s\S]*?background:\s*var\(--surface-accent-soft\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator\s*\{[\s\S]*?background:\s*var\(--list-selection-fill\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator::before\s*\{[\s\S]*?width:\s*var\(--list-selection-accent-width\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator::before\s*\{[\s\S]*?left:\s*var\(--list-selection-accent-inset-inline\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator::before\s*\{[\s\S]*?border-radius:\s*var\(--radius-full\)/
    )
    expect(listSelection).toMatch(
      /\.list-selection-indicator::before\s*\{[\s\S]*?height:\s*var\(--list-selection-accent-height/
    )
    expect(listSelection).toMatch(/\.list-selection-item:focus-visible\s*\{[\s\S]*?outline:\s*none/)
    // 选中底不挂在 tab 上（由指示层 transform 滑动）
    expect(source).toMatch(/\.app-section-tabs__tab--active\s*\{[\s\S]*?background:\s*transparent/)
    expect(source).not.toMatch(
      /\.app-section-tabs__tab--active\s*\{[\s\S]*?box-shadow:\s*inset\s+var\(--space-2xs\)/
    )
    expect(source).toMatch(/prefers-reduced-motion:\s*reduce/)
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

  it('Settings / Vault 共用 list-selection 弱浅底；tab 自身无填充', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const listSelection = readFileSync(resolve(import.meta.dirname, 'list-selection.css'), 'utf8')
    // 禁止组件内再挂 accent-soft / 表面私有指示层底色
    expect(source).not.toMatch(/surface-accent-soft/)
    expect(listSelection).toMatch(
      /--list-selection-fill:\s*color-mix\(in srgb,\s*var\(--on-surface\)\s+8%/
    )
    expect(source).toMatch(/\.app-section-tabs__tab--active\s*\{[\s\S]*?background:\s*transparent/)
    expect(source).not.toMatch(
      /\.app-section-tabs__tab--active\s*\{[\s\S]*?background:\s*var\(--surface-accent-soft\)/
    )
  })

  it('Settings plain 描边组：贴边只走底色层；内容盒 padding 恒定；末项底角 = 组 --radius-lg', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    const sharedCss = readFileSync(resolve(import.meta.dirname, 'app-outlined-group.css'), 'utf8')
    expect(sharedCss).toMatch(
      /\.app-outlined-group\s*\{[\s\S]*?border-radius:\s*var\(--radius-lg\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs--plain\s+\.app-section-tabs__group\s*\{[\s\S]*?gap:\s*0/
    )
    // 组顶 padding 留给嵌边 label；不并入 tab 盒
    expect(source).toMatch(
      /\.app-section-tabs--plain\s+\.app-section-tabs__group\s*\{[\s\S]*?padding:\s*var\(--space-sm\)\s+0\s+0/
    )
    // 底色不上延进标题区（禁 first 负 top）；末项/单项仅底角
    expect(source).not.toMatch(
      /\.app-section-tabs__tab:first-of-type::after\s*\{[\s\S]*?top:\s*calc\(-1\s*\*\s*var\(--space-sm\)\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs__tab:last-of-type::after\s*\{[\s\S]*?border-end-end-radius:\s*var\(--radius-lg\)/
    )
    expect(source).toMatch(
      /\.app-section-tabs__tab:only-of-type::after\s*\{[\s\S]*?border-radius:\s*0\s+0\s+var\(--radius-lg\)/
    )
    expect(source).toContain('resolveOutlinedIndicatorStyle')
    expect(sharedCss).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?z-index:\s*2/)
    expect(source).not.toMatch(/\.app-section-tabs__tab:first-of-type\s*\{[\s\S]*?padding-top:/)
    expect(source).not.toMatch(/\.app-section-tabs__tab:last-of-type\s*\{[\s\S]*?padding-bottom:/)
    // 全员同一内容盒 padding（上下相等；共享 list-selection token）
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

function mountGroupedTabs(layout: 'side' | 'top' | 'responsive'): {
  mount: MountResult
  selected: { value: string }
} {
  const selected = { value: 'account' }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const rootProps = {
    items: [
      { id: 'account', label: 'Account', groupLabel: 'Account group' },
      { id: 'plan_usage', label: 'Usage' },
      { id: 'capture', label: 'Capture', groupLabel: 'App group' }
    ],
    modelValue: selected.value,
    ariaLabel: 'Sections',
    panelId: 'panel',
    idPrefix: 'grouped',
    layout,
    'onUpdate:modelValue': (id: string) => {
      selected.value = id
      rootProps.modelValue = id
    }
  }
  const app = createApp(AppSectionTabs, rootProps)
  app.mount(root)
  return { mount: { app, root }, selected }
}

function mountPlainGroupedTabs(layout: 'side' | 'top' | 'responsive'): {
  mount: MountResult
  selected: { value: string }
} {
  const selected = { value: 'account' }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const rootProps = {
    items: [
      { id: 'account', label: 'Account', groupLabel: 'Account group' },
      { id: 'plan_usage', label: 'Usage' },
      { id: 'capture', label: 'Capture', groupLabel: 'App group' },
      { id: 'privacy', label: 'Privacy', groupLabel: 'Data group' }
    ],
    modelValue: selected.value,
    ariaLabel: 'Sections',
    panelId: 'panel',
    idPrefix: 'plain-grouped',
    layout,
    appearance: 'plain' as const,
    'onUpdate:modelValue': (id: string) => {
      selected.value = id
      rootProps.modelValue = id
    }
  }
  const app = createApp(AppSectionTabs, rootProps)
  app.mount(root)
  return { mount: { app, root }, selected }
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

describe('AppSectionTabs 选中框滑动', () => {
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

  it('指示层存在且 transform 随选中 tab 同步；键盘切换后仍同步', async () => {
    mediaStub = stubMatchMedia(false)
    const { mount, selected } = mountGroupedTabs('side')
    mounts.push(mount)
    await nextTick()
    await new Promise<void>(done => {
      requestAnimationFrame(() => done())
    })

    const indicator = mount.root.querySelector('.app-section-tabs__indicator') as HTMLElement
    expect(indicator).toBeTruthy()
    expect(indicator.style.transform).toMatch(/translate\(/)
    const firstTransform = indicator.style.transform

    const firstTab = mount.root.querySelector('#grouped-tab-account') as HTMLButtonElement
    firstTab.focus()
    firstTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    await new Promise<void>(done => {
      requestAnimationFrame(() => done())
    })

    expect(selected.value).toBe('plan_usage')
    expect(indicator.style.transform).toMatch(/translate\(/)
    // 竖排切换后 Y 位移应变化（布局几何在 jsdom 可能为 0；至少 style 已写入）
    expect(indicator.style.transform.length).toBeGreaterThan(0)
    expect(indicator.getAttribute('aria-hidden')).toBe('true')
    // 若几何非零，位移应不同于首项
    if (firstTransform !== 'translate(0px, 0px)') {
      expect(indicator.style.transform).not.toBe(firstTransform)
    }
  })
})
