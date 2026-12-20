/**
 * AppInfoTip：interestfor / popover=hint / 点击 toggle / Esc / aria 契约。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AppInfoTip from '@/ui/AppInfoTip.vue'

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

describe('AppInfoTip interestfor + popover hint', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    // happy-dom 无 ToggleEvent / Popover；桩出供点击与 aria 同步
    function dispatchToggle(el: HTMLElement, newState: 'open' | 'closed'): void {
      const oldState = newState === 'open' ? 'closed' : 'open'
      el.dispatchEvent(
        Object.assign(new Event('toggle'), { newState, oldState }) as Event & {
          newState: string
          oldState: string
        }
      )
    }
    HTMLElement.prototype.showPopover = vi.fn(function (this: HTMLElement) {
      dispatchToggle(this, 'open')
    })
    HTMLElement.prototype.hidePopover = vi.fn(function (this: HTMLElement) {
      dispatchToggle(this, 'closed')
    })
    HTMLElement.prototype.togglePopover = vi.fn(function (this: HTMLElement) {
      const open = this.getAttribute('data-test-open') === '1'
      if (open) {
        this.removeAttribute('data-test-open')
        this.hidePopover()
        return false
      }
      this.setAttribute('data-test-open', '1')
      this.showPopover()
      return true
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
    Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover')
    Reflect.deleteProperty(HTMLElement.prototype, 'togglePopover')
  })

  it('触发钮挂 interestfor；气泡 popover=hint + role=tooltip', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const trigger = m.root.querySelector<HTMLButtonElement>('.app-info-tip__trigger')
    const bubble = m.root.querySelector<HTMLElement>('.app-info-tip__bubble')
    expect(trigger).toBeTruthy()
    expect(bubble).toBeTruthy()
    expect(trigger!.getAttribute('aria-label')).toBe('More information')
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')
    const interestFor = trigger!.getAttribute('interestfor')
    expect(interestFor).toBeTruthy()
    expect(bubble!.id).toBe(interestFor)
    expect(bubble!.getAttribute('popover')).toBe('hint')
    expect(bubble!.getAttribute('role')).toBe('tooltip')
    expect(bubble!.textContent).toContain('Mechanism detail')
  })

  it('点击 togglePopover；aria-expanded / aria-describedby 随 toggle 同步', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const trigger = m.root.querySelector<HTMLButtonElement>('.app-info-tip__trigger')
    const bubble = m.root.querySelector<HTMLElement>('.app-info-tip__bubble')
    expect(trigger && bubble).toBeTruthy()

    trigger!.click()
    await nextTick()
    expect(bubble!.togglePopover).toHaveBeenCalled()
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')
    expect(trigger!.getAttribute('aria-describedby')).toBe(bubble!.id)

    trigger!.click()
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')
  })

  it('Esc 关闭且焦点仍在触发钮', async () => {
    const m = mountTip()
    mounts.push(m)
    await nextTick()
    const wrap = m.root.querySelector<HTMLElement>('.app-info-tip')
    const trigger = m.root.querySelector<HTMLButtonElement>('.app-info-tip__trigger')
    const bubble = m.root.querySelector<HTMLElement>('.app-info-tip__bubble')
    expect(wrap && trigger && bubble).toBeTruthy()

    trigger!.focus()
    trigger!.click()
    await nextTick()
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')

    wrap!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await nextTick()
    expect(bubble!.hidePopover).toHaveBeenCalled()
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })
})
