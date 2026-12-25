/**
 * AppScrollJump：常驻挂载；目标挂 scroll-jump-scroller；点击滚顶/滚底。
 * 显隐 / 贴边禁用 = CSS scroll-state；进度环 = JS resolveScrollProgress（0 不挂 path）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppScrollJump from '@/ui/AppScrollJump.vue'
import { SCROLL_JUMP_SCROLLER_CLASS } from '@/ui/app-scroll-jump'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

describe('AppScrollJump.vue', () => {
  const mounts: App[] = []

  afterEach(() => {
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    document.body.replaceChildren()
    document.documentElement.classList.remove(SCROLL_JUMP_SCROLLER_CLASS)
    vi.restoreAllMocks()
  })

  function mountJump(target: HTMLElement | 'document' | null): {
    root: HTMLElement
  } {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const targetRef = ref<HTMLElement | 'document' | null>(target)
    const app = createApp({
      setup() {
        return () =>
          h(AppScrollJump, {
            target: targetRef.value
          })
      }
    })
    app.mount(root)
    mounts.push(app)
    return { root }
  }

  function makeScrollEl(geometry?: {
    scrollTop?: number
    clientHeight?: number
    scrollHeight?: number
  }): HTMLElement {
    const el = document.createElement('div')
    el.scrollTo = vi.fn() as HTMLElement['scrollTo']
    const scrollTop = geometry?.scrollTop ?? 0
    const clientHeight = geometry?.clientHeight ?? 400
    const scrollHeight = geometry?.scrollHeight ?? 400
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: () => undefined
    })
    Object.defineProperty(el, 'clientHeight', {
      configurable: true,
      get: () => clientHeight
    })
    Object.defineProperty(el, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeight
    })
    return el
  }

  it('常驻挂载；宿主 style 为 position:fixed 且默认 inset token', async () => {
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host).toBeTruthy()
    expect(host?.style.position).toBe('fixed')
    expect(host?.style.right).toBe('var(--space-md)')
    expect(host?.style.bottom).toBe('var(--space-lg)')
  })

  it('挂载时给目标挂 scroll-jump-scroller；卸载卸类', async () => {
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    expect(el.classList.contains(SCROLL_JUMP_SCROLLER_CLASS)).toBe(true)
    for (const app of mounts.splice(0)) {
      app.unmount()
    }
    root.remove()
    expect(el.classList.contains(SCROLL_JUMP_SCROLLER_CLASS)).toBe(false)
  })

  it('document 目标挂到 documentElement', async () => {
    mountJump('document')
    await nextTick()
    expect(document.documentElement.classList.contains(SCROLL_JUMP_SCROLLER_CLASS)).toBe(true)
  })

  it('点击置底调用 scrollTo', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')?.click()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: expect.any(Number), behavior: expect.any(String) })
    )
  })

  it('点击置顶调用 scrollTo(0)', async () => {
    const el = makeScrollEl({ scrollTop: 400, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')?.click()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 0, behavior: expect.any(String) })
    )
  })

  it('不可滚：宿主 inert，消除幽灵 Tab 焦点', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 })
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host?.hasAttribute('inert')).toBe(true)
  })

  it('可滚：宿主不 inert', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host?.hasAttribute('inert')).toBe(false)
  })

  it('初始 progress=0：环 track 在、progress path 不挂（无端帽圆点）', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 400, scrollHeight: 520 })
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')).toBeNull()
  })

  it('小偏移仍归零：progress path 不挂', async () => {
    const el = makeScrollEl({ scrollTop: 8, clientHeight: 400, scrollHeight: 520 })
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')).toBeNull()
  })

  it('中间真实比例：挂 progress path 且 dash 非满环', async () => {
    const el = makeScrollEl({ scrollTop: 400, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const progress = root.querySelector<SVGPathElement>(
      '[data-testid="app-scroll-jump-ring-progress"]'
    )
    expect(progress).toBeTruthy()
    expect(progress?.getAttribute('stroke-dasharray')).toBe('50 100')
  })

  it('贴底满格：dash 满环', async () => {
    const el = makeScrollEl({ scrollTop: 720, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const progress = root.querySelector<SVGPathElement>(
      '[data-testid="app-scroll-jump-ring-progress"]'
    )
    expect(progress).toBeTruthy()
    expect(progress?.getAttribute('stroke-dasharray')).toBe('100 100')
  })

  it('源码契约：显隐/贴边仍 CSS scroll-state；进度走 resolveScrollProgress；inert 跟 canScroll；禁 MutationObserver / animation-timeline', () => {
    const vue = readFileSync(resolve(import.meta.dirname, 'AppScrollJump.vue'), 'utf8')
    expect(vue).not.toMatch(/MutationObserver/)
    expect(vue).toMatch(/resolveScrollProgress/)
    expect(vue).toMatch(/resolveAppScrollJumpMetrics/)
    expect(vue).toMatch(/:inert="jumpInert/)
    expect(vue).toMatch(/SCROLL_JUMP_SCROLLER_CLASS|scroll-jump-scroller/)
    expect(vue).toMatch(/ringDashLength > 0/)
    const css = readFileSync(
      resolve(import.meta.dirname, '../../../packages/design-tokens/css/scroll-jump.css'),
      'utf8'
    )
    expect(css).toMatch(/@container scroll-jump scroll-state\(scrollable:\s*y\)/)
    expect(css).not.toMatch(/animation-timeline\s*:/)
    expect(css).not.toMatch(/@keyframes\s+scroll-jump-ring-fill/)
    expect(css).toMatch(/scroll-state\(scrollable:\s*top\)/)
    expect(css).toMatch(/scroll-state\(scrollable:\s*bottom\)/)
  })
})
