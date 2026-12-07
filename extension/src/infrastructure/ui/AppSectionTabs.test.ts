/**
 * AppSectionTabs：responsive 布局下 aria-orientation 随 matchMedia。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppSectionTabs from '@/infrastructure/ui/AppSectionTabs.vue'

describe('AppSectionTabs 样式契约（F3）', () => {
  it('tab min-height 40px', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    expect(source).toMatch(/\.app-section-tabs__tab\s*\{[\s\S]*?min-height:\s*40px/)
  })

  it('窄宽横排有 overflow-x 与末端滚动提示（UIUX-14）', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSectionTabs.vue'), 'utf8')
    expect(source).toMatch(/overflow-x:\s*auto/)
    expect(source).toMatch(/box-shadow:\s*inset/)
    expect(source).toContain('scrollIntoView')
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
  const app = createApp({
    render() {
      return h(AppSectionTabs, {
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
    }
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
