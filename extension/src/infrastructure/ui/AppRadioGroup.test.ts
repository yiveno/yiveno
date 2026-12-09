/**
 * AppRadioGroup：渲染、切换、禁用、方向键 focus 同步。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppRadioGroup, { type AppRadioOption } from '@/infrastructure/ui/AppRadioGroup.vue'

const source = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'AppRadioGroup.vue'),
  'utf8'
)

const OPTIONS: readonly AppRadioOption[] = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma', disabled: true },
  { value: 'd', label: 'Delta' }
]

type MountResult = {
  app: App
  root: HTMLElement
  model: ReturnType<typeof ref<string>>
  onUpdate: ReturnType<typeof vi.fn>
}

function mountGroup(options: {
  value?: string
  disabled?: boolean
  opts?: readonly AppRadioOption[]
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const model = ref(options.value ?? 'a')
  const onUpdate = vi.fn((value: string) => {
    model.value = value
  })
  const app = createApp({
    setup() {
      return () =>
        h(AppRadioGroup, {
          modelValue: model.value,
          options: options.opts ?? OPTIONS,
          name: 'test-radio',
          ariaLabel: 'Test group',
          disabled: options.disabled ?? false,
          'onUpdate:modelValue': onUpdate
        })
    }
  })
  app.mount(root)
  return { app, root, model, onUpdate }
}

describe('AppRadioGroup 样式契约', () => {
  it('圆点 18px、边 --border-control、热区 min-height 36', () => {
    expect(source).toMatch(/\.app-radio\s*\{[\s\S]*?min-height:\s*36px/)
    expect(source).toMatch(/\.app-radio__dot\s*\{[\s\S]*?width:\s*18px/)
    expect(source).toMatch(
      /\.app-radio__dot\s*\{[\s\S]*?border:\s*1\.5px solid var\(--border-control\)/
    )
    expect(source).toContain('原生 radio')
  })
})

describe('AppRadioGroup 行为', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('渲染 radiogroup 与原生 radio', async () => {
    const m = mountGroup({ value: 'a' })
    mounts.push(m)
    await nextTick()
    const group = m.root.querySelector('[role="radiogroup"]')
    expect(group).toBeTruthy()
    const radios = m.root.querySelectorAll('input[type="radio"]')
    expect(radios).toHaveLength(4)
    expect((radios[0] as HTMLInputElement).checked).toBe(true)
  })

  it('点击未禁用项切换值', async () => {
    const m = mountGroup({ value: 'a' })
    mounts.push(m)
    await nextTick()
    const radios = m.root.querySelectorAll('input[type="radio"]')
    ;(radios[1] as HTMLInputElement).checked = true
    radios[1]!.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(m.onUpdate).toHaveBeenCalledWith('b')
  })

  it('组 disabled 时全部不可点', async () => {
    const m = mountGroup({ value: 'a', disabled: true })
    mounts.push(m)
    await nextTick()
    const radios = [...m.root.querySelectorAll('input[type="radio"]')] as HTMLInputElement[]
    expect(radios.every(r => r.disabled)).toBe(true)
    radios[1]!.checked = true
    radios[1]!.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(m.onUpdate).not.toHaveBeenCalled()
  })

  it('方向键切换并同步 focus 到新选中项', async () => {
    const m = mountGroup({ value: 'a' })
    mounts.push(m)
    await nextTick()
    const radios = [...m.root.querySelectorAll('input[type="radio"]')] as HTMLInputElement[]
    radios[0]!.focus()
    radios[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    )
    await nextTick()
    expect(m.onUpdate).toHaveBeenCalledWith('b')
    await nextTick()
    expect(document.activeElement).toBe(radios[1])
  })
})
