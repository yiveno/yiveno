/**
 * AppCheckbox：渲染、切换、禁用；样式契约。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppCheckbox from '@/infrastructure/ui/AppCheckbox.vue'

const source = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'AppCheckbox.vue'),
  'utf8'
)

type MountResult = {
  app: App
  root: HTMLElement
  model: ReturnType<typeof ref<boolean>>
  onUpdate: ReturnType<typeof vi.fn>
}

function mountCheckbox(options: {
  value?: boolean
  disabled?: boolean
  ariaLabel?: string
  label?: string
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const model = ref(options.value ?? false)
  const onUpdate = vi.fn((value: boolean) => {
    model.value = value
  })
  const app = createApp({
    setup() {
      return () =>
        h(
          AppCheckbox,
          {
            modelValue: model.value,
            disabled: options.disabled ?? false,
            ...(options.ariaLabel !== undefined ? { ariaLabel: options.ariaLabel } : {}),
            'onUpdate:modelValue': onUpdate
          },
          options.label !== undefined ? { default: () => options.label } : undefined
        )
    }
  })
  app.mount(root)
  return { app, root, model, onUpdate }
}

describe('AppCheckbox 样式契约', () => {
  it('框 18px、边 1.5px --border-control、圆角 token、热区 min-height 36', () => {
    expect(source).toMatch(/\.app-checkbox\s*\{[\s\S]*?min-height:\s*36px/)
    expect(source).toMatch(/\.app-checkbox__box\s*\{[\s\S]*?width:\s*18px/)
    expect(source).toMatch(/\.app-checkbox__box\s*\{[\s\S]*?height:\s*18px/)
    expect(source).toMatch(
      /\.app-checkbox__box\s*\{[\s\S]*?border:\s*1\.5px solid var\(--border-control\)/
    )
    expect(source).toMatch(/\.app-checkbox__box\s*\{[\s\S]*?border-radius:\s*var\(--radius-xs\)/)
  })
})

describe('AppCheckbox 行为', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('渲染原生 checkbox 与可见 label', async () => {
    const m = mountCheckbox({ value: false, label: 'Include behavior' })
    mounts.push(m)
    await nextTick()
    const input = m.root.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.checked).toBe(false)
    expect(m.root.textContent).toContain('Include behavior')
  })

  it('点击切换 emit update:modelValue', async () => {
    const m = mountCheckbox({ value: false, label: 'Opt in' })
    mounts.push(m)
    await nextTick()
    const input = m.root.querySelector('input[type="checkbox"]') as HTMLInputElement
    input.checked = true
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(m.onUpdate).toHaveBeenCalledWith(true)
  })

  it('disabled 时不切换', async () => {
    const m = mountCheckbox({ value: false, disabled: true, label: 'Locked' })
    mounts.push(m)
    await nextTick()
    const input = m.root.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(input.disabled).toBe(true)
    input.checked = true
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(m.onUpdate).not.toHaveBeenCalled()
  })
})
