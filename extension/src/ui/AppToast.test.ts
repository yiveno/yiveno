/**
 * AppToast：胶囊几何；error=alert；关闭仅错误/决策；Host 单条+进出场。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import AppToast from '@/ui/AppToast.vue'
import {
  APP_TOAST_ENTER_MS,
  APP_TOAST_EXIT_MS,
  APP_TOAST_HEIGHT_PX,
  APP_TOAST_ICON_PX,
  APP_TOAST_SLIDE_PX,
  type AppToastTone
} from '@/ui/use-app-toast'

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

function mountToast(
  tone: AppToastTone,
  opts?: { dismissible?: boolean; action?: { label: string; icon?: 'undo'; onClick: () => void } }
): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(AppToast, {
        id: 1,
        tone,
        message: 'Toast message',
        dismissible: opts?.dismissible ?? tone === 'error',
        ...(opts?.action ? { action: opts.action } : {})
      })
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppToast 胶囊几何契约', () => {
  it('高 36 / icon 16 / 文案 meta / 全圆角 / 轻阴影', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppToast.vue'), 'utf8')
    expect(APP_TOAST_HEIGHT_PX).toBe(36)
    expect(APP_TOAST_ICON_PX).toBe(16)
    expect(source).toContain('APP_TOAST_HEIGHT_PX')
    expect(source).toContain('APP_TOAST_ICON_PX')
    expect(source).toMatch(/height:\s*36px/)
    expect(source).toMatch(/border-radius:\s*var\(--radius-full\)/)
    expect(source).toMatch(/box-shadow:\s*var\(--shadow-popover-sm\)/)
    expect(source).toMatch(/font-size:\s*var\(--text-meta\)/)
    expect(source).toMatch(/\.app-toast__dismiss\s*\{[\s\S]*?width:\s*28px/)
    expect(source).toMatch(/\.app-toast__dismiss\s*\{[\s\S]*?height:\s*28px/)
  })

  it('Host：单条 Transition + 进场滑入 8px/180ms + 退场淡出 120ms + RM/动画关直达', () => {
    const host = readFileSync(resolve(import.meta.dirname, 'AppToastHost.vue'), 'utf8')
    expect(APP_TOAST_ENTER_MS).toBe(180)
    expect(APP_TOAST_EXIT_MS).toBe(120)
    expect(APP_TOAST_SLIDE_PX).toBe(8)
    expect(host).toContain('Transition name="app-toast"')
    expect(host).toContain('current')
    expect(host).toContain('APP_TOAST_ENTER_MS')
    expect(host).toContain('APP_TOAST_EXIT_MS')
    expect(host).toContain('APP_TOAST_SLIDE_PX')
    expect(host).toMatch(/--app-toast-enter-ms:\s*180ms/)
    expect(host).toMatch(/--app-toast-exit-ms:\s*120ms/)
    expect(host).toMatch(/--app-toast-slide-px:\s*-8px/)
    expect(host).toContain('interfaceAnimationEnabled')
    expect(host).toContain('app-toast-host--instant')
    expect(host).toContain('prefers-reduced-motion: reduce')
    expect(host).not.toContain('aria-live')
    expect(host).toContain('popover="manual"')
    expect(host).toContain('showPopover')
  })

  it('单条绑定 pointerenter/focusin 停表与 leave/focusout 续计', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppToast.vue'), 'utf8')
    expect(source).toContain('@pointerenter="handlePause"')
    expect(source).toContain('@pointerleave="handleResume"')
    expect(source).toContain('@focusin="handlePause"')
    expect(source).toContain('@focusout="handleFocusOut"')
  })
})

describe('AppToast 关闭分工与无障碍', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('tone=error 时 role=alert、有关闭钮', async () => {
    const m = mountToast('error', { dismissible: true })
    mounts.push(m)
    await nextTick()

    const toast = m.root.querySelector('.app-toast')
    expect(toast?.getAttribute('role')).toBe('alert')
    expect(toast?.hasAttribute('aria-live')).toBe(false)
    expect(m.root.querySelector('.app-toast__dismiss')).toBeTruthy()
  })

  it('progress / success 无关闭钮；progress aria-busy', async () => {
    for (const tone of ['progress', 'success'] as const) {
      const m = mountToast(tone, { dismissible: false })
      mounts.push(m)
      await nextTick()
      const toast = m.root.querySelector('.app-toast')
      expect(toast?.getAttribute('role')).toBe('status')
      expect(m.root.querySelector('.app-toast__dismiss')).toBeNull()
      if (tone === 'progress') {
        expect(toast?.getAttribute('aria-busy')).toBe('true')
      }
    }
  })

  it('需决策（dismissible + action）渲染关闭钮与动作', async () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render() {
        return h(AppToast, {
          id: 2,
          tone: 'success',
          message: 'Removed',
          dismissible: true,
          action: { label: 'Undo', icon: 'undo', onClick: vi.fn() }
        })
      }
    })
    app.mount(root)
    mounts.push({ app, root })
    await nextTick()

    expect(root.querySelector('.app-toast__dismiss')).toBeTruthy()
    const actionBtn = root.querySelector('.app-toast__action')
    expect(actionBtn).toBeTruthy()
    expect(actionBtn?.querySelector('svg')).toBeTruthy()
    expect(actionBtn?.textContent?.trim()).toBe('Undo')
    expect(actionBtn?.getAttribute('aria-label')).toBe('Undo')
  })
})
