/**
 * AppScrollJump：常驻挂载；目标挂 scroll-jump-scroller；点击滚顶/滚底。
 * 显隐 / 环进度 / 贴边禁用由 CSS scroll-state + animation-timeline（jsdom 不测计算样式）。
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

  function makeScrollEl(): HTMLElement {
    const el = document.createElement('div')
    el.scrollTo = vi.fn() as HTMLElement['scrollTo']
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
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')?.click()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: expect.any(Number), behavior: expect.any(String) })
    )
  })

  it('点击置顶调用 scrollTo(0)', async () => {
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')?.click()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 0, behavior: expect.any(String) })
    )
  })

  it('进度环 path 常挂（CSS timeline 驱动；不再按 progress 卸 path）', async () => {
    const el = makeScrollEl()
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')).toBeTruthy()
  })

  it('源码契约：无 JS 量测显隐；CSS 含 scroll-state 与 animation-timeline', () => {
    const vue = readFileSync(resolve(import.meta.dirname, 'AppScrollJump.vue'), 'utf8')
    expect(vue).not.toMatch(
      /resolveAppScrollJumpMetrics|resolveScrollProgress|ResizeObserver|MutationObserver/
    )
    expect(vue).toMatch(/SCROLL_JUMP_SCROLLER_CLASS|scroll-jump-scroller/)
    const css = readFileSync(
      resolve(import.meta.dirname, '../../../packages/design-tokens/css/scroll-jump.css'),
      'utf8'
    )
    expect(css).toMatch(/@container scroll-jump scroll-state\(scrollable:\s*y\)/)
    expect(css).toMatch(/animation-timeline:\s*--scroll-jump-progress/)
    expect(css).toMatch(/scroll-state\(scrollable:\s*top\)/)
    expect(css).toMatch(/scroll-state\(scrollable:\s*bottom\)/)
  })
})
