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
  graphite: 'Graphite',
  teal: 'Teal',
  terracotta: 'Terracotta'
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

  it('展开时菜单 Teleport 到 body 且为 fixed，卡片高度不变；无 aria-activedescendant', async () => {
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
    expect(menu!.hasAttribute('aria-activedescendant')).toBe(false)
    expect(menu!.querySelectorAll('[role="option"]')).toHaveLength(8)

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

  it('选项内 ArrowDown 切换选中且菜单保持开；末项再下停住', async () => {
    const { trigger, emitted } = mount('sage')
    trigger.click()
    await nextTick()
    await nextTick()
    await nextTick()
    const menu = document.body.querySelector<HTMLElement>('.settings-accent-picker__menu')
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
