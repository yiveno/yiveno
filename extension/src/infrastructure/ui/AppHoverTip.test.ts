/**
 * AUD-14：Esc 单独收起气泡，不挪焦点。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppHoverTip from '@/infrastructure/ui/AppHoverTip.vue'

type MountResult = { app: App; root: HTMLElement }

function mountTip(): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup() {
      return () =>
        h(AppHoverTip, { title: 'Tip title', hint: 'More' }, () =>
          h('button', { type: 'button' }, 'Trigger')
        )
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppHoverTip Esc', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('Esc 加上 esc-dismissed 类且焦点仍在触发钮', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const tip = m.root.querySelector<HTMLElement>('.app-hover-tip')
    const trigger = m.root.querySelector<HTMLButtonElement>('button')
    expect(tip).toBeTruthy()
    expect(trigger).toBeTruthy()
    trigger!.focus()
    expect(document.activeElement).toBe(trigger)

    tip!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await nextTick()
    expect(tip!.classList.contains('app-hover-tip--esc-dismissed')).toBe(true)
    expect(document.activeElement).toBe(trigger)
  })
})
