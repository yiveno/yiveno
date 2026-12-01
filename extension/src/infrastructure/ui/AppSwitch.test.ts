/**
 * AppSwitch：transform 位移契约 + busy 守卫。
 */
import { createApp, h, nextTick, ref, type App } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AppSwitch from '@/infrastructure/ui/AppSwitch.vue'

describe('AppSwitch 样式契约', () => {
  it('thumb 位移用 transform，避免 left 触发布局', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSwitch.vue'), 'utf8')
    expect(source).toContain('transform: translateX(0)')
    expect(source).toContain('transform: translateX(20px)')
    expect(source).not.toMatch(/transition:\s*left\b/)
    expect(source).not.toMatch(/left:\s*24px/)
  })

  it('busy 样式含 prefers-reduced-motion 关闭动画', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSwitch.vue'), 'utf8')
    expect(source).toContain('app-switch--busy')
    expect(source).toContain('prefers-reduced-motion: reduce')
  })

  it('按钮触达 min-height 40px；track 仍为 52x32', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppSwitch.vue'), 'utf8')
    expect(source).toMatch(/\.app-switch\s*\{[\s\S]*?min-height:\s*40px/)
    expect(source).toMatch(/\.app-switch__track\s*\{[\s\S]*?width:\s*52px/)
    expect(source).toMatch(/\.app-switch__track\s*\{[\s\S]*?height:\s*32px/)
  })
})

type MountResult = {
  app: App
  root: HTMLElement
  model: ReturnType<typeof ref<boolean>>
  onUpdate: ReturnType<typeof vi.fn>
}

function mountSwitch(options: {
  busy?: boolean
  disabled?: boolean
  value?: boolean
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
        h(AppSwitch, {
          modelValue: model.value,
          busy: options.busy ?? false,
          disabled: options.disabled ?? false,
          'onUpdate:modelValue': onUpdate
        })
    }
  })
  app.mount(root)
  return { app, root, model, onUpdate }
}

describe('AppSwitch busy 守卫', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('busy 时加 aria-busy 与 class，点击不 emit', async () => {
    const m = mountSwitch({ busy: true, value: false })
    mounts.push(m)
    await nextTick()

    const button = m.root.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.getAttribute('aria-busy')).toBe('true')
    expect(button!.classList.contains('app-switch--busy')).toBe(true)

    button!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onUpdate).not.toHaveBeenCalled()
    expect(m.model.value).toBe(false)
  })

  it('非 busy 时点击 emit 取反', async () => {
    const m = mountSwitch({ busy: false, value: false })
    mounts.push(m)
    await nextTick()

    const button = m.root.querySelector('button')
    button!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(m.onUpdate).toHaveBeenCalledTimes(1)
    expect(m.onUpdate).toHaveBeenCalledWith(true)
  })
})
