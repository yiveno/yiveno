/**
 * AppTextarea：与 AppInput 对齐后的边框/圆角/焦点/禁用契约。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppTextarea from '@/ui/AppTextarea.vue'

const textareaSource = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'AppTextarea.vue'),
  'utf8'
)

describe('AppTextarea 样式契约（对齐 AppInput）', () => {
  it('空闲边 --border-control，圆角 --radius（非 radius-sm）', () => {
    expect(textareaSource).toMatch(
      /\.app-textarea-field\s*\{[\s\S]*?border:\s*var\(--app-textarea-border,\s*1px solid var\(--border-control\)\)/
    )
    expect(textareaSource).toMatch(
      /\.app-textarea-field\s*\{[\s\S]*?border-radius:\s*var\(--app-textarea-radius,\s*var\(--radius\)\)/
    )
    expect(textareaSource).not.toMatch(/border-radius:\s*var\(--radius-sm\)/)
  })

  it('焦点：单层边框变色 + 内阴影，禁外圈 outline', () => {
    expect(textareaSource).toMatch(
      /\.app-textarea-field:focus-within:not\(\.app-textarea-field--invalid\)\s*\{[\s\S]*?border-color:\s*var\(--app-textarea-focus-border,\s*var\(--focus-ring\)\)/
    )
    expect(textareaSource).toMatch(
      /\.app-textarea-field:focus-within:not\(\.app-textarea-field--invalid\)\s*\{[\s\S]*?outline:\s*none/
    )
    expect(textareaSource).toMatch(
      /\.app-textarea-field:focus-within:not\(\.app-textarea-field--invalid\)\s*\{[\s\S]*?inset 0 0 0 1px var\(--focus-ring\)/
    )
    expect(textareaSource).not.toMatch(
      /\.app-textarea-field:focus-within:not\(\.app-textarea-field--invalid\)\s*\{[\s\S]*?outline:\s*var\(--app-textarea-focus-outline/
    )
  })

  it('错误态用 --danger / --danger-ring 内阴影；禁用走蒙版滤镜', () => {
    expect(textareaSource).toContain('border-color: var(--danger)')
    expect(textareaSource).toMatch(
      /\.app-textarea-field--invalid:focus-within\s*\{[\s\S]*?inset 0 0 0 1px var\(--danger-ring\)/
    )
    expect(textareaSource).toMatch(
      /\.app-textarea-field--invalid:focus-within\s*\{[\s\S]*?outline:\s*none/
    )
    expect(textareaSource).not.toContain('outline: 2px solid var(--danger-ring)')
    expect(textareaSource).toMatch(
      /\.app-textarea-field--disabled\s*\{[\s\S]*?filter:\s*var\(--disabled-filter\)/
    )
    expect(textareaSource).not.toMatch(
      /\.app-textarea-field--disabled\s*\{[\s\S]*?background:\s*var\(--surface-chrome\)/
    )
  })
})

type MountResult = {
  app: App
  root: HTMLElement
}

function mountTextarea(options: {
  value?: string
  invalid?: boolean
  error?: string
  disabled?: boolean
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const model = ref(options.value ?? '')
  const app = createApp({
    setup() {
      return () =>
        h(AppTextarea, {
          modelValue: model.value,
          invalid: options.invalid ?? false,
          disabled: options.disabled ?? false,
          ...(options.error !== undefined ? { error: options.error } : {}),
          'onUpdate:modelValue': (value: string) => {
            model.value = value
          }
        })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppTextarea 行为', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('渲染 textarea 并支持 v-model 更新', async () => {
    const m = mountTextarea({ value: 'note' })
    mounts.push(m)
    await nextTick()

    const el = m.root.querySelector('textarea')!
    expect(el.value).toBe('note')
    el.value = 'updated'
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(el.value).toBe('updated')
  })

  it('错误态 aria-invalid 与错误行关联', async () => {
    const m = mountTextarea({ invalid: true, error: 'Too long' })
    mounts.push(m)
    await nextTick()

    const el = m.root.querySelector('textarea')!
    const error = m.root.querySelector('.app-textarea__error')
    expect(el.getAttribute('aria-invalid')).toBe('true')
    expect(error?.textContent?.trim()).toBe('Too long')
    expect(el.getAttribute('aria-describedby')).toBe(error!.id)
  })
})
