/**
 * AppInfoTip：悬停延迟 / 焦点 / 点击切换 / Esc / aria 契约。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AppInfoTip from '@/infrastructure/ui/AppInfoTip.vue'

type MountResult = { app: App; root: HTMLElement }

function mountTip(text = 'Mechanism detail'): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(AppInfoTip, {
          text,
          ariaLabel: 'More information'
        })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppInfoTip 三路触发与 aria', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.useRealTimers()
  })

  it('悬停短延迟后显示；aria-describedby 关联 tooltip', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const trigger = m.root.querySelector<HTMLButtonElement>('.app-info-tip__trigger')
    expect(trigger).toBeTruthy()
    expect(trigger!.getAttribute('aria-label')).toBe('More information')
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')

    trigger!.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')

    await vi.advanceTimersByTimeAsync(280)
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')
    const describedBy = trigger!.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const bubble = document.getElementById(describedBy!)
    expect(bubble).toBeTruthy()
    expect(bubble!.getAttribute('role')).toBe('tooltip')
    expect(bubble!.textContent).toContain('Mechanism detail')
  })

  it('键盘 focus 立即显示；Esc 关闭且焦点仍在触发钮', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const wrap = m.root.querySelector<HTMLElement>('.app-info-tip')
    const trigger = m.root.querySelector<HTMLButtonElement>('.app-info-tip__trigger')
    expect(wrap && trigger).toBeTruthy()
    trigger!.focus()
    trigger!.dispatchEvent(new FocusEvent('focus'))
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(trigger)

    wrap!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('点击切换钉住显示；再点关闭', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const trigger = m.root.querySelector<HTMLButtonElement>('.app-info-tip__trigger')
    expect(trigger).toBeTruthy()
    trigger!.click()
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')

    trigger!.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')

    trigger!.click()
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')
  })
})
