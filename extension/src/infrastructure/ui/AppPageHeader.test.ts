/**
 * AppPageHeader：titleHeading 标题层级契约。
 */

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/messaging/background-client', () => ({
  authSignIn: vi.fn(),
  fetchAuthState: vi.fn(async () => ({ ok: true, signedIn: false })),
  fetchSubscriptionStatus: vi.fn(async () => ({ ok: true, snapshot: { isPro: false } })),
  refreshAuthProfile: vi.fn()
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => undefined
}))

vi.mock('@/infrastructure/browser/extension-pages', () => ({
  openExtensionLibraryPage: vi.fn(),
  openExtensionOptionsPage: vi.fn()
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  openWebsiteAccountPage: vi.fn()
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

beforeAll(() => {
  vi.stubGlobal('chrome', {
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`
    },
    storage: {
      onChanged: {
        addListener: vi.fn(),
        removeListener: vi.fn()
      }
    },
    i18n: {
      getMessage: (key: string) => key,
      getUILanguage: () => 'en'
    }
  })
})

import AppPageHeader from '@/infrastructure/ui/AppPageHeader.vue'

type MountResult = {
  app: App
  root: HTMLElement
}

function mountHeader(props: Record<string, unknown>): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(AppPageHeader, props)
    }
  })
  app.mount(root)
  return { app, root }
}

describe('AppPageHeader titleHeading', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('默认无 h1', async () => {
    const m = mountHeader({ showBrand: true, showNav: false })
    mounts.push(m)
    await nextTick()
    expect(m.root.querySelectorAll('h1')).toHaveLength(0)
    expect(m.root.querySelector('.app-page-header__brand')?.tagName).toBe('P')
  })

  it('titleHeading + 品牌时恰好一个 h1', async () => {
    const m = mountHeader({ showBrand: true, showNav: false, titleHeading: true })
    mounts.push(m)
    await nextTick()
    expect(m.root.querySelectorAll('h1')).toHaveLength(1)
    expect(m.root.querySelector('h1.app-page-header__brand')).toBeTruthy()
  })

  it('titleHeading + 会话标题时恰好一个 h1，无 role=status', async () => {
    const m = mountHeader({
      showBrand: false,
      showNav: false,
      titleHeading: true,
      sessionTitle: 'Find something',
      sessionTitleAria: 'This find: Find something'
    })
    mounts.push(m)
    await nextTick()
    const headings = m.root.querySelectorAll('h1')
    expect(headings).toHaveLength(1)
    expect(headings[0]!.classList.contains('app-page-header__session-heading')).toBe(true)
    expect(headings[0]!.hasAttribute('role')).toBe(false)
    expect(headings[0]!.getAttribute('aria-label')).toBe('This find: Find something')
    expect(m.root.querySelector('.app-page-header__session-title')?.getAttribute('title')).toBe(
      'Find something'
    )
  })

  it('titleHeading + 无品牌无会话标题时恰好一个 visually-hidden h1（app_name）', async () => {
    const m = mountHeader({
      showBrand: false,
      showNav: false,
      titleHeading: true
    })
    mounts.push(m)
    await nextTick()
    const headings = m.root.querySelectorAll('h1')
    expect(headings).toHaveLength(1)
    expect(headings[0]!.classList.contains('app-page-header__visually-hidden')).toBe(true)
    expect(headings[0]!.textContent).toBe('app_name')
  })
})
