/**
 * AppButton busy 契约：禁用、aria-busy、busyLabel、href+busy 不渲染链接。
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import AppButton from '@/infrastructure/ui/AppButton.vue'

const buttonSource = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'AppButton.vue'),
  'utf8'
)

type MountResult = {
  app: App
  root: HTMLElement
}

function mountButton(props: {
  busy?: boolean
  busyLabel?: string
  disabled?: boolean
  href?: string
  label?: string
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(
        AppButton,
        {
          busy: props.busy ?? false,
          disabled: props.disabled ?? false,
          variant: 'outlined',
          ...(props.busyLabel !== undefined ? { busyLabel: props.busyLabel } : {}),
          ...(props.href !== undefined ? { href: props.href } : {})
        },
        () => props.label ?? 'Action'
      )
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppButton busy 契约', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('busy 时 disabled、aria-busy=true，并渲染 busyLabel', async () => {
    const m = mountButton({
      busy: true,
      busyLabel: 'Working…',
      label: 'Save'
    })
    mounts.push(m)
    await nextTick()

    const button = m.root.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.disabled).toBe(true)
    expect(button!.getAttribute('aria-busy')).toBe('true')
    expect(button!.classList.contains('app-button--busy')).toBe(true)
    expect(button!.textContent?.trim()).toBe('Working…')
    expect(m.root.querySelector('a')).toBeNull()
  })

  it('busy 且无 busyLabel 时仍渲染默认 slot', async () => {
    const m = mountButton({ busy: true, label: 'Save' })
    mounts.push(m)
    await nextTick()

    const button = m.root.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.disabled).toBe(true)
    expect(button!.textContent?.trim()).toBe('Save')
  })

  it('href+busy 时渲染禁用 button，不渲染 a', async () => {
    const m = mountButton({
      href: 'https://example.com',
      busy: true,
      busyLabel: 'Opening…',
      label: 'Open'
    })
    mounts.push(m)
    await nextTick()

    expect(m.root.querySelector('a')).toBeNull()
    const button = m.root.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.disabled).toBe(true)
    expect(button!.textContent?.trim()).toBe('Opening…')
  })

  it('href 且未禁用时渲染 a', async () => {
    const m = mountButton({
      href: 'https://example.com',
      label: 'Open'
    })
    mounts.push(m)
    await nextTick()

    const link = m.root.querySelector('a')
    expect(link).toBeTruthy()
    expect(link!.getAttribute('href')).toBe('https://example.com')
    expect(m.root.querySelector('button')).toBeNull()
  })

  it('disabled 样式契约为蒙版滤镜（保留色相；批 V5.1）', () => {
    expect(buttonSource).toMatch(
      /\.app-button:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s
    )
    expect(buttonSource).not.toMatch(
      /\.app-button:disabled\s*\{[^}]*color:\s*var\(--on-surface-muted\)/s
    )
    expect(buttonSource).not.toMatch(
      /\.app-button:disabled\s*\{[^}]*background:\s*var\(--surface-chrome\)/s
    )
    // disabled 块须在 danger 变体之后，避免被盖过
    const disabledIdx = buttonSource.lastIndexOf('.app-button:disabled')
    const dangerIdx = buttonSource.indexOf('.app-button--filled.app-button--danger')
    expect(disabledIdx).toBeGreaterThan(dangerIdx)
  })

  it('常规按钮圆角为 --radius；outlined 字色为 on-surface', () => {
    expect(buttonSource).toMatch(/\.app-button\s*\{[\s\S]*?border-radius:\s*var\(--radius\)/)
    expect(buttonSource).not.toMatch(
      /\.app-button\s*\{[\s\S]*?border-radius:\s*var\(--radius-full\)/
    )
    expect(buttonSource).toMatch(/\.app-button--outlined\s*\{[\s\S]*?color:\s*var\(--on-surface\)/)
  })
})
