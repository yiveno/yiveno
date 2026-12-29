/**
 * AppInput：渲染透传、错误态 aria 关联、禁用态。
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppInput from '@/ui/AppInput.vue'

const inputSource = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'AppInput.vue'),
  'utf8'
)

type MountResult = {
  app: App
  root: HTMLElement
  model: ReturnType<typeof ref<string>>
  onUpdate: ReturnType<typeof vi.fn>
}

function mountInput(options: {
  value?: string
  type?: 'text' | 'email' | 'password' | 'search'
  disabled?: boolean
  invalid?: boolean
  error?: string
  placeholder?: string
  id?: string
  ariaLabel?: string
  autocomplete?: string
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const model = ref(options.value ?? '')
  const onUpdate = vi.fn((value: string) => {
    model.value = value
  })
  const app = createApp({
    setup() {
      return () =>
        h(AppInput, {
          modelValue: model.value,
          type: options.type ?? 'text',
          disabled: options.disabled ?? false,
          invalid: options.invalid ?? false,
          ...(options.error !== undefined ? { error: options.error } : {}),
          ...(options.placeholder !== undefined ? { placeholder: options.placeholder } : {}),
          ...(options.id !== undefined ? { id: options.id } : {}),
          ...(options.ariaLabel !== undefined ? { ariaLabel: options.ariaLabel } : {}),
          ...(options.autocomplete !== undefined ? { autocomplete: options.autocomplete } : {}),
          'onUpdate:modelValue': onUpdate
        })
    }
  })
  app.mount(root)
  return { app, root, model, onUpdate }
}

describe('AppInput 样式契约', () => {
  it('空闲边用 --border-control，圆角 --radius，高 36px（可经 CSS 变量覆写）', () => {
    expect(inputSource).toMatch(
      /\.app-input\s*\{[\s\S]*?height:\s*var\(--app-input-height,\s*36px\)/
    )
    expect(inputSource).toMatch(
      /\.app-input\s*\{[\s\S]*?border:\s*var\(--app-input-border,\s*1px solid var\(--border-control\)\)/
    )
    expect(inputSource).toMatch(
      /\.app-input\s*\{[\s\S]*?border-radius:\s*var\(--app-input-radius,\s*var\(--radius\)\)/
    )
  })

  it('search 隐藏原生清除钮', () => {
    expect(inputSource).toContain('::-webkit-search-cancel-button')
    expect(inputSource).toContain('appearance: none')
  })

  it('焦点：单层边框变色 + 内阴影，禁外圈 outline', () => {
    expect(inputSource).toMatch(
      /\.app-input:focus-within:not\(\.app-input--invalid\)\s*\{[\s\S]*?border-color:\s*var\(--app-input-focus-border,\s*var\(--focus-ring\)\)/
    )
    expect(inputSource).toMatch(
      /\.app-input:focus-within:not\(\.app-input--invalid\)\s*\{[\s\S]*?outline:\s*none/
    )
    expect(inputSource).toMatch(
      /\.app-input:focus-within:not\(\.app-input--invalid\)\s*\{[\s\S]*?inset 0 0 0 1px var\(--focus-ring\)/
    )
    expect(inputSource).not.toMatch(
      /\.app-input:focus-within:not\(\.app-input--invalid\)\s*\{[\s\S]*?outline:\s*var\(--app-input-focus-outline/
    )
    expect(inputSource).toMatch(
      /\.app-input--invalid:focus-within\s*\{[\s\S]*?inset 0 0 0 1px var\(--danger-ring\)/
    )
    expect(inputSource).toMatch(/\.app-input--invalid:focus-within\s*\{[\s\S]*?outline:\s*none/)
  })

  it('chrome=borderless 变体钉死 border/outline/box-shadow；padding 走 --app-input-padding', () => {
    expect(inputSource).toMatch(/chrome\?:\s*'default'\s*\|\s*'borderless'/)
    expect(inputSource).toContain("'app-input--borderless': chrome === 'borderless'")
    expect(inputSource).toMatch(
      /\.app-input--borderless[\s\S]*?\.app-input--borderless:focus-within:not\(\.app-input--invalid\)[\s\S]*?border:\s*none/
    )
    expect(inputSource).toMatch(/\.app-input--borderless[\s\S]*?outline:\s*none/)
    expect(inputSource).toMatch(/\.app-input--borderless[\s\S]*?box-shadow:\s*none/)
    expect(inputSource).toMatch(
      /\.app-input--borderless[\s\S]*?padding:\s*var\(--app-input-padding,\s*0\)/
    )
  })
})

describe('AppInput borderless 行为', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('挂载 chrome=borderless 时外壳带 app-input--borderless', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const model = ref('')
    const app = createApp({
      setup() {
        return () =>
          h(AppInput, {
            modelValue: model.value,
            chrome: 'borderless',
            'onUpdate:modelValue': (value: string) => {
              model.value = value
            }
          })
      }
    })
    app.mount(root)
    mounts.push({ app, root, model, onUpdate: vi.fn() })
    await nextTick()

    const shell = root.querySelector('.app-input')
    expect(shell?.classList.contains('app-input--borderless')).toBe(true)
  })
})

describe('AppInput 行为', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('渲染 input 并透传 type / id / placeholder / autocomplete / aria-label', async () => {
    const m = mountInput({
      value: 'hi',
      type: 'email',
      id: 'email-field',
      placeholder: 'you@example.com',
      autocomplete: 'email',
      ariaLabel: 'Email'
    })
    mounts.push(m)
    await nextTick()

    const input = m.root.querySelector('input')
    expect(input).toBeTruthy()
    expect(input!.type).toBe('email')
    expect(input!.id).toBe('email-field')
    expect(input!.placeholder).toBe('you@example.com')
    expect(input!.autocomplete).toBe('email')
    expect(input!.getAttribute('aria-label')).toBe('Email')
    expect(input!.value).toBe('hi')
  })

  it('输入时 emit update:modelValue', async () => {
    const m = mountInput({ value: '' })
    mounts.push(m)
    await nextTick()

    const input = m.root.querySelector('input')!
    input.value = 'next'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    expect(m.onUpdate).toHaveBeenCalledWith('next')
  })

  it('错误态挂 aria-invalid 与 aria-describedby，并渲染错误行', async () => {
    const m = mountInput({
      invalid: true,
      error: 'Required'
    })
    mounts.push(m)
    await nextTick()

    const input = m.root.querySelector('input')!
    const error = m.root.querySelector('.app-input__error')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(error).toBeTruthy()
    expect(error!.textContent?.trim()).toBe('Required')
    expect(error!.id).toBeTruthy()
    expect(input.getAttribute('aria-describedby')).toBe(error!.id)
  })

  it('禁用态 disabled + 外壳禁用 class', async () => {
    const m = mountInput({ disabled: true })
    mounts.push(m)
    await nextTick()

    const shell = m.root.querySelector('.app-input')
    const input = m.root.querySelector('input')!
    expect(shell?.classList.contains('app-input--disabled')).toBe(true)
    expect(input.disabled).toBe(true)
  })
})
