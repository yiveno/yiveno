/**
 * AppToast：error 用 role=alert；其余 status + aria-live=polite；关闭钮触达 40px。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import AppToast from '@/ui/AppToast.vue'
import type { AppToastTone } from '@/ui/use-app-toast'

vi.mock('@/ui/use-app-toast', async importOriginal => {
  const actual = await importOriginal<typeof import('@/ui/use-app-toast')>()
  return {
    ...actual,
    dismissToast: vi.fn()
  }
})

beforeAll(() => {
  vi.stubGlobal('chrome', {
    i18n: {
      getMessage: (key: string) => key,
      getUILanguage: () => 'en'
    }
  })
})

type MountResult = {
  app: App
  root: HTMLElement
}

function mountToast(tone: AppToastTone): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(AppToast, {
        id: 1,
        tone,
        message: 'Toast message'
      })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppToast 样式契约（F3）', () => {
  it('关闭钮触达 40x40', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppToast.vue'), 'utf8')
    expect(source).toMatch(/\.app-toast__dismiss\s*\{[\s\S]*?width:\s*40px/)
    expect(source).toMatch(/\.app-toast__dismiss\s*\{[\s\S]*?height:\s*40px/)
  })

  it('单条绑定 pointerenter/focusin 停表与 leave/focusout 续计', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppToast.vue'), 'utf8')
    expect(source).toContain('@pointerenter="handlePause"')
    expect(source).toContain('@pointerleave="handleResume"')
    expect(source).toContain('@focusin="handlePause"')
    expect(source).toContain('@focusout="handleFocusOut"')
    const host = readFileSync(resolve(import.meta.dirname, 'AppToastHost.vue'), 'utf8')
    expect(host).not.toContain('aria-live')
    expect(host).toContain('popover="manual"')
    expect(host).toContain('showPopover')
  })
})

describe('AppToast 无障碍角色', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('tone=error 时 role=alert 且无 aria-live', async () => {
    const m = mountToast('error')
    mounts.push(m)
    await nextTick()

    const toast = m.root.querySelector('.app-toast')
    expect(toast?.getAttribute('role')).toBe('alert')
    expect(toast?.hasAttribute('aria-live')).toBe(false)
  })

  it('其余 tone 为 role=status + aria-live=polite', async () => {
    for (const tone of ['info', 'success', 'warning'] as const) {
      const m = mountToast(tone)
      mounts.push(m)
      await nextTick()
      const toast = m.root.querySelector('.app-toast')
      expect(toast?.getAttribute('role')).toBe('status')
      expect(toast?.getAttribute('aria-live')).toBe('polite')
    }
  })

  it('带 icon 的 action 同时渲染图标与可见文案（2-13）', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render() {
        return h(AppToast, {
          id: 2,
          tone: 'info',
          message: 'Removed',
          action: { label: 'Undo', icon: 'undo', onClick: vi.fn() }
        })
      }
    })
    app.mount(root)
    mounts.push({ app, root })
    await nextTick()

    const actionBtn = root.querySelector('.app-toast__action')
    expect(actionBtn).toBeTruthy()
    expect(actionBtn?.querySelector('svg')).toBeTruthy()
    expect(actionBtn?.textContent?.trim()).toBe('Undo')
    expect(actionBtn?.getAttribute('aria-label')).toBe('Undo')
  })
})
