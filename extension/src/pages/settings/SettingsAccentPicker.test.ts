/**
 * Accent 下拉：popover=auto 顶层；键盘 / aria 不回归。
 * @vitest-environment happy-dom
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'

import type { AccentPreference } from '@/core/settings/accent-preference'
import SettingsAccentPicker from '@/pages/settings/SettingsAccentPicker.vue'

const LABELS: Record<AccentPreference, string> = {
  sage: 'Sage',
  blue: 'Blue',
  amber: 'Amber',
  rose: 'Rose',
  violet: 'Violet',
  graphite: 'Graphite',
  teal: 'Teal',
  terracotta: 'Terracotta'
}

describe('SettingsAccentPicker', () => {
  let app: App | null = null
  let host: HTMLElement | null = null

  beforeEach(() => {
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
      this.setAttribute('data-test-open', '1')
      dispatchToggle(this, 'open')
    })
    HTMLElement.prototype.hidePopover = vi.fn(function (this: HTMLElement) {
      this.removeAttribute('data-test-open')
      dispatchToggle(this, 'closed')
    })
    HTMLElement.prototype.togglePopover = vi.fn(function (this: HTMLElement) {
      if (this.getAttribute('data-test-open') === '1') {
        this.hidePopover()
        return false
      }
      this.showPopover()
      return true
    })
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
    document.body.querySelectorAll('.settings-accent-picker__menu').forEach(el => el.remove())
    Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
    Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover')
    Reflect.deleteProperty(HTMLElement.prototype, 'togglePopover')
  })

  function mount(modelValue: AccentPreference = 'sage'): {
    card: HTMLElement
    trigger: HTMLButtonElement
    labelId: string
    emitted: AccentPreference[]
  } {
    host = document.createElement('div')
    document.body.appendChild(host)
    // 模拟 settings-group__card overflow:hidden 裁切祖先
    const card = document.createElement('div')
    card.className = 'settings-group__card'
    card.style.overflow = 'hidden'
    card.style.height = '80px'
    host.appendChild(card)
    const labelId = 'settings-accent-field-label-test'
    const label = document.createElement('p')
    label.id = labelId
    label.textContent = 'Accent'
    card.appendChild(label)
    const mountPoint = document.createElement('div')
    card.appendChild(mountPoint)

    const emitted: AccentPreference[] = []
    app = createApp(SettingsAccentPicker, {
      modelValue,
      groupLabel: 'Accent color',
      labelledBy: labelId,
      labels: LABELS,
      'onUpdate:modelValue': (value: AccentPreference) => {
        emitted.push(value)
      }
    })
    app.mount(mountPoint)
    const trigger = card.querySelector<HTMLButtonElement>('.settings-accent-picker__trigger')
    if (!trigger) {
      throw new Error('missing trigger')
    }
    return { card, trigger, labelId, emitted }
  }

  it('触发钮用 aria-labelledby 串联字段标题与当前色名，无覆盖性 aria-label', async () => {
    const { trigger, labelId } = mount()
    await nextTick()
    expect(trigger.hasAttribute('aria-label')).toBe(false)
    const labelledBy = trigger.getAttribute('aria-labelledby') ?? ''
    expect(labelledBy.split(/\s+/)).toContain(labelId)
    const nameId = labelledBy.split(/\s+/).find(id => id !== labelId)
    expect(nameId).toBeTruthy()
    expect(document.getElementById(nameId!)?.textContent).toBe('Sage')
  })

  it('展开时菜单 popover=auto；卡片高度不变；无 aria-activedescendant', async () => {
    const { card, trigger } = mount()
    const heightBefore = card.getBoundingClientRect().height
    trigger.click()
    await nextTick()
    await nextTick()

    const menu = card.querySelector<HTMLElement>('.settings-accent-picker__menu')
    expect(menu).toBeTruthy()
    expect(menu!.getAttribute('popover')).toBe('auto')
    expect(menu!.getAttribute('role')).toBe('listbox')
    expect(menu!.hasAttribute('aria-activedescendant')).toBe(false)
    expect(menu!.querySelectorAll('[role="option"]')).toHaveLength(8)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const heightAfter = card.getBoundingClientRect().height
    expect(heightAfter).toBe(heightBefore)
  })

  it('色点 data-accent + 左浅右深双态；菜单 :popover-open + position-try；无 MutationObserver', async () => {
    const { trigger } = mount()
    await nextTick()
    const swatch = trigger.querySelector<HTMLElement>('.settings-accent-picker__swatch')
    expect(swatch).toBeTruthy()
    expect(swatch!.getAttribute('data-accent')).toBe('sage')
    const vueSrc = readFileSync(resolve(import.meta.dirname, 'SettingsAccentPicker.vue'), 'utf8')
    expect(vueSrc).not.toMatch(/MutationObserver/)
    const css = readFileSync(resolve(import.meta.dirname, 'settings-panel.css'), 'utf8')
    expect(css).toMatch(
      /\.settings-accent-picker__swatch\[data-accent=['"]sage['"]\]\s*\{[\s\S]*?linear-gradient\(\s*to right/
    )
    expect(css).toMatch(/\.settings-accent-picker__menu:popover-open\s*\{/)
    expect(css).toMatch(/@position-try\s+--settings-accent-menu-flip-block/)
    expect(css).toMatch(
      /position-try-fallbacks:\s*[\s\S]*?--settings-accent-menu-flip-block[\s\S]*?flip-block/
    )
    expect(css).toMatch(
      /\.settings-group__card\.settings-group__card--appearance\s*\{[\s\S]*?overflow:\s*visible/
    )
    expect(css).toMatch(/\.settings-block--appearance\s*\{[\s\S]*?content-visibility:\s*visible/)
    // 定位：锚点 inset 不得被随后 inset:auto 冲掉（真机曾飞到左上角）
    const menuBlock = css.match(/\.settings-accent-picker__menu\s*\{[^}]+\}/)
    expect(menuBlock?.[0]).toMatch(/inset:\s*calc\(anchor\(bottom\)/)
    expect(menuBlock?.[0]).not.toMatch(/inset:\s*auto\s*;/)
  })

  it('ArrowDown 打开；Esc 关闭并把焦点还回触发器', async () => {
    const { trigger } = mount()
    trigger.focus()
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    await nextTick()
    const menu = host!.querySelector<HTMLElement>('.settings-accent-picker__menu')
    expect(menu).toBeTruthy()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const option = menu!.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    expect(option).toBeTruthy()
    option!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await nextTick()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('选项内 ArrowDown 切换选中且菜单保持开；末项再下停住', async () => {
    const { trigger, emitted } = mount('sage')
    trigger.click()
    await nextTick()
    await nextTick()
    const menu = host!.querySelector<HTMLElement>('.settings-accent-picker__menu')
    expect(menu).toBeTruthy()
    const options = [...menu!.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(options).toHaveLength(8)

    options[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(emitted).toEqual(['blue'])
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(options[1])

    options[7]!.focus()
    options[7]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(emitted).toEqual(['blue'])
    expect(document.activeElement).toBe(options[7])
  })

  it('popover light-dismiss：hidePopover 后 aria-expanded 关', async () => {
    const { trigger } = mount()
    trigger.click()
    await nextTick()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const menu = host!.querySelector<HTMLElement>('.settings-accent-picker__menu')
    expect(menu).toBeTruthy()
    menu!.hidePopover()
    await nextTick()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
})
