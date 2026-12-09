/**
 * Accent 下拉：Teleport+fixed 不顶布局；键盘 / aria 不回归。
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'

import type { AccentPreference } from '@/core/settings/accent-preference'
import SettingsAccentPicker from '@/pages/settings/SettingsAccentPicker.vue'

const LABELS: Record<AccentPreference, string> = {
  sage: 'Sage',
  blue: 'Blue',
  amber: 'Amber',
  rose: 'Rose',
  violet: 'Violet',
  graphite: 'Graphite'
}

describe('SettingsAccentPicker', () => {
  let app: App | null = null
  let host: HTMLElement | null = null

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
    document.body.querySelectorAll('.settings-accent-picker__menu').forEach(el => el.remove())
  })

  function mount(modelValue: AccentPreference = 'sage'): {
    card: HTMLElement
    trigger: HTMLButtonElement
  } {
    host = document.createElement('div')
    document.body.appendChild(host)
    // 模拟 settings-group__card overflow:hidden 裁切祖先
    const card = document.createElement('div')
    card.className = 'settings-group__card'
    card.style.overflow = 'hidden'
    card.style.height = '80px'
    host.appendChild(card)
    const mountPoint = document.createElement('div')
    card.appendChild(mountPoint)

    app = createApp(SettingsAccentPicker, {
      modelValue,
      groupLabel: 'Accent color',
      labels: LABELS
    })
    app.mount(mountPoint)
    const trigger = card.querySelector<HTMLButtonElement>('.settings-accent-picker__trigger')
    if (!trigger) {
      throw new Error('missing trigger')
    }
    return { card, trigger }
  }

  it('展开时菜单 Teleport 到 body 且为 fixed，卡片高度不变', async () => {
    const { card, trigger } = mount()
    const heightBefore = card.getBoundingClientRect().height
    trigger.click()
    await nextTick()
    await nextTick()
    await nextTick()

    const menu = document.body.querySelector<HTMLElement>('.settings-accent-picker__menu')
    expect(menu).toBeTruthy()
    expect(card.contains(menu!)).toBe(false)
    // 几何由 inline style 写入（CSS 文件未进本单测）
    expect(menu!.getAttribute('style') ?? '').toMatch(/position:\s*fixed/)
    expect(menu!.getAttribute('role')).toBe('listbox')
    expect(menu!.querySelectorAll('[role="option"]')).toHaveLength(6)

    const heightAfter = card.getBoundingClientRect().height
    expect(heightAfter).toBe(heightBefore)
  })

  it('ArrowDown 打开；Esc 关闭并把焦点还回触发器', async () => {
    const { trigger } = mount()
    trigger.focus()
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    await nextTick()
    await nextTick()
    const menu = document.body.querySelector<HTMLElement>('.settings-accent-picker__menu')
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

  it('点击菜单外关闭', async () => {
    const { trigger } = mount()
    trigger.click()
    await nextTick()
    await nextTick()
    await nextTick()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await nextTick()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
})
