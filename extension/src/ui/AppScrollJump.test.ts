/**
 * AppScrollJump 组件：不可滚不挂；显隐 class；点击滚顶/滚底。
 */
import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppScrollJump from '@/ui/AppScrollJump.vue'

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
    vi.restoreAllMocks()
  })

  function mountJump(target: HTMLElement | 'document' | null): {
    root: HTMLElement
    targetEl: HTMLElement | null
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
    return { root, targetEl: target === 'document' ? null : target }
  }

  function makeScrollEl(opts: {
    scrollTop: number
    clientHeight: number
    scrollHeight: number
  }): HTMLElement {
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollTop', {
      value: opts.scrollTop,
      writable: true,
      configurable: true
    })
    Object.defineProperty(el, 'clientHeight', {
      value: opts.clientHeight,
      configurable: true
    })
    Object.defineProperty(el, 'scrollHeight', {
      value: opts.scrollHeight,
      configurable: true
    })
    el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
      if (typeof options === 'object' && options.top != null) {
        Object.defineProperty(el, 'scrollTop', {
          value: options.top,
          writable: true,
          configurable: true
        })
      }
    }) as HTMLElement['scrollTo']
    return el
  }

  it('不可滚时不挂载胶囊', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 })
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump"]')).toBeNull()
  })

  it('可滚时宿主 style 为 position:fixed 且默认 inset token', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector<HTMLElement>('[data-testid="app-scroll-jump"]')
    expect(host).toBeTruthy()
    expect(host?.style.position).toBe('fixed')
    expect(host?.style.right).toBe('var(--space-md)')
    expect(host?.style.bottom).toBe('var(--space-lg)')
  })

  it('可滚且在顶部：挂载并 visible；顶部段 disabled', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const host = root.querySelector('[data-testid="app-scroll-jump"]')
    expect(host).toBeTruthy()
    expect(host?.classList.contains('app-scroll-jump--visible')).toBe(true)
    const top = root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')
    const bottom = root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')
    expect(top?.disabled).toBe(true)
    expect(bottom?.disabled).toBe(false)
  })

  it('贴底时置底段 disabled', async () => {
    const el = makeScrollEl({ scrollTop: 800, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const top = root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-top"]')
    const bottom = root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')
    expect(top?.disabled).toBe(false)
    expect(bottom?.disabled).toBe(true)
  })

  it('点击置底调用 scrollTo', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    root.querySelector<HTMLButtonElement>('[data-testid="app-scroll-jump-bottom"]')?.click()
    expect(el.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 1000, behavior: expect.any(String) })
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

  it('内容高度由不足一屏变为超一屏且无 scroll 时挂载', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 200 })
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump"]')).toBeNull()

    Object.defineProperty(el, 'scrollHeight', {
      value: 1000,
      configurable: true
    })
    // 仅内容变高：子节点 mutation，不派发 scroll
    el.appendChild(document.createElement('div'))
    await nextTick()
    await Promise.resolve()

    const host = root.querySelector('[data-testid="app-scroll-jump"]')
    expect(host).toBeTruthy()
    expect(host?.classList.contains('app-scroll-jump--visible')).toBe(true)
  })

  it('内容高度由超一屏收回且无 scroll 时卸载', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    el.appendChild(document.createElement('div'))
    const { root } = mountJump(el)
    await nextTick()
    expect(root.querySelector('[data-testid="app-scroll-jump"]')).toBeTruthy()

    Object.defineProperty(el, 'scrollHeight', {
      value: 200,
      configurable: true
    })
    el.replaceChildren()
    await nextTick()
    await Promise.resolve()

    expect(root.querySelector('[data-testid="app-scroll-jump"]')).toBeNull()
  })

  it('环 dash：顶 0 无弧 / 中 0.5 / 底 1 满环', async () => {
    // progress=0：不挂载进度 path（避免 round linecap 端帽圆点）
    {
      for (const app of mounts.splice(0)) {
        app.unmount()
      }
      document.body.replaceChildren()
      const el = makeScrollEl({
        scrollTop: 0,
        clientHeight: 200,
        scrollHeight: 1000
      })
      const { root } = mountJump(el)
      await nextTick()
      expect(root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')).toBeNull()
      expect(root.querySelector('[data-testid="app-scroll-jump-ring"]')).toBeTruthy()
    }

    const cases = [
      { scrollTop: 400, dash: '50 100' },
      { scrollTop: 800, dash: '100 100' }
    ] as const
    for (const row of cases) {
      for (const app of mounts.splice(0)) {
        app.unmount()
      }
      document.body.replaceChildren()
      const el = makeScrollEl({
        scrollTop: row.scrollTop,
        clientHeight: 200,
        scrollHeight: 1000
      })
      const { root } = mountJump(el)
      await nextTick()
      const progress = root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')
      expect(progress).toBeTruthy()
      expect(progress?.getAttribute('stroke-dasharray')).toBe(row.dash)
    }
  })

  it('progress 变化不改变 shell footprint', async () => {
    const el = makeScrollEl({ scrollTop: 0, clientHeight: 200, scrollHeight: 1000 })
    const { root } = mountJump(el)
    await nextTick()
    const shell = root.querySelector('[data-testid="app-scroll-jump-shell"]')
    expect(shell).toBeTruthy()
    const before = {
      w: (shell as HTMLElement).offsetWidth,
      h: (shell as HTMLElement).offsetHeight
    }
    Object.defineProperty(el, 'scrollTop', {
      value: 800,
      writable: true,
      configurable: true
    })
    el.dispatchEvent(new Event('scroll'))
    await nextTick()
    const after = {
      w: (shell as HTMLElement).offsetWidth,
      h: (shell as HTMLElement).offsetHeight
    }
    expect(after).toEqual(before)
    // footprint 由 CSS 固定宽高；jsdom 可能量出 0，只断言 progress 前后不变
    const progress = root.querySelector('[data-testid="app-scroll-jump-ring-progress"]')
    expect(progress?.getAttribute('stroke-dasharray')).toBe('100 100')
  })
})
