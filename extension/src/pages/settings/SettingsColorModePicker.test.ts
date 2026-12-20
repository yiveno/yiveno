/**
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 */
import { createApp, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import SettingsColorModePicker from '@/pages/settings/SettingsColorModePicker.vue'

describe('SettingsColorModePicker', () => {
  let app: App | null = null
  let host: HTMLElement | null = null

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  function mountPicker(modelValue: 'system' | 'light' | 'dark'): {
    emitted: Array<'system' | 'light' | 'dark'>
  } {
    host = document.createElement('div')
    document.body.append(host)
    const emitted: Array<'system' | 'light' | 'dark'> = []
    app = createApp(SettingsColorModePicker, {
      modelValue,
      groupLabel: 'Color mode',
      systemLabel: 'System',
      lightLabel: 'Light',
      darkLabel: 'Dark',
      'onUpdate:modelValue': (value: 'system' | 'light' | 'dark') => {
        emitted.push(value)
      }
    })
    app.mount(host)
    return { emitted }
  }

  it('三档卡选中态：仅 aria-checked，无 aria-pressed', async () => {
    const { emitted } = mountPicker('system')
    await nextTick()
    const radios = host!.querySelectorAll('[role="radio"]')
    expect(radios).toHaveLength(3)
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true')
    expect(radios[1]!.getAttribute('aria-checked')).toBe('false')
    expect(radios[0]!.hasAttribute('aria-pressed')).toBe(false)
    expect(radios[1]!.hasAttribute('aria-pressed')).toBe(false)
    expect(radios[0]!.classList.contains('list-selection-item--selected')).toBe(true)
    expect(radios[1]!.classList.contains('list-selection-item--selected')).toBe(false)

    ;(radios[2] as HTMLButtonElement).click()
    await nextTick()
    expect(emitted).toEqual(['dark'])
  })

  it('方向键切换选中并把 focus 同步到新项；首尾停住', async () => {
    const { emitted } = mountPicker('light')
    await nextTick()
    const radios = host!.querySelectorAll('[role="radio"]')
    const light = radios[1] as HTMLButtonElement
    const dark = radios[2] as HTMLButtonElement
    light.focus()
    light.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(emitted).toEqual(['dark'])
    expect(document.activeElement).toBe(dark)

    dark.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(emitted).toEqual(['dark'])
    expect(document.activeElement).toBe(dark)
  })

  it('选中指示层存在；无 JS transform 量测；根覆写实例锚名', async () => {
    mountPicker('system')
    await nextTick()
    const root = host!.querySelector<HTMLElement>('.settings-color-mode-picker')
    const indicator = host!.querySelector('.settings-color-mode-picker__indicator')
    expect(root).toBeTruthy()
    expect(indicator).toBeTruthy()
    expect((indicator as HTMLElement).getAttribute('style')).toBeNull()
    expect(host!.querySelector('[aria-pressed]')).toBeNull()
    const anchorVar = root!.style.getPropertyValue('--list-selection-anchor-name').trim()
    expect(anchorVar).toMatch(/^--settings-color-mode-/)
  })

  it('settings-panel.css：指示层用 inset anchor，禁 position-area / transform 量测', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'settings-panel.css'), 'utf8')
    expect(css).toMatch(
      /\.settings-color-mode-picker__indicator\s*\{[\s\S]*?inset:\s*anchor\(top\)\s+anchor\(right\)\s+anchor\(bottom\)\s+anchor\(left\)/
    )
    expect(css).toMatch(
      /\.settings-color-mode-picker__indicator\s*\{[\s\S]*?position-anchor:\s*var\(--list-selection-anchor-name\)/
    )
    expect(css).not.toMatch(/settings-color-mode-picker__indicator[\s\S]{0,400}position-area:/)
    expect(css).not.toMatch(/settings-color-mode-picker__indicator--ready/)
  })
})
