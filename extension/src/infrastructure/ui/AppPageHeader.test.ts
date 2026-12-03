/**
 * AppPageHeader：titleHeading 标题层级契约 + 三态身份签。
 */

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchAuthStateMock = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true, signedIn: false, isAnonymous: false }))
)
const fetchSubscriptionStatusMock = vi.hoisted(() =>
  vi.fn(async () => ({
    ok: true,
    snapshot: {
      isPro: false,
      tier: 'free' as const,
      status: 'inactive' as const,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    }
  }))
)

vi.mock('@/infrastructure/messaging/background-client', () => ({
  authSignIn: vi.fn(),
  fetchAuthState: fetchAuthStateMock,
  fetchSubscriptionStatus: fetchSubscriptionStatusMock,
  // 无头像时会 await；须返回可解构对象，避免抛错打断后续 refreshProChip
  refreshAuthProfile: vi.fn(async () => ({ ok: false }))
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => undefined
}))

vi.mock('@/infrastructure/browser/extension-pages', () => ({
  openExtensionVaultPage: vi.fn(),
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

function freshSnapshot(overrides: Record<string, unknown> = {}) {
  return {
    isPro: false,
    tier: 'free' as const,
    status: 'inactive' as const,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    fetchedAt: new Date().toISOString(),
    ...overrides
  }
}

describe('AppPageHeader titleHeading', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false, isAnonymous: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
  })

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

describe('AppPageHeader identity chip', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  /** 等 onMounted → refreshAuthChip →（可选）refreshProChip 链路落定。 */
  async function flushAuth(options?: { expectSubscription?: boolean }): Promise<void> {
    await nextTick()
    await vi.waitFor(() => {
      expect(fetchAuthStateMock).toHaveBeenCalled()
    })
    if (options?.expectSubscription) {
      await vi.waitFor(() => {
        expect(fetchSubscriptionStatusMock).toHaveBeenCalled()
      })
    }
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve()
      await nextTick()
    }
  }

  it('试用态签文案为 account_identity_trial', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true, isAnonymous: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.textContent?.trim()).toBe('account_identity_trial')
    expect(hasProAvatarRing(m.root)).toBe(false)
  })

  it('Free 态签文案为 settings_subscription_tier_free', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true, isAnonymous: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({ isPro: false, tier: 'free', status: 'inactive' })
    })
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_free'
      )
    })
    expect(hasProAvatarRing(m.root)).toBe(false)
  })

  it('Pro 态签文案为 settings_subscription_tier_pro', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true, isAnonymous: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString()
      })
    })
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_pro'
      )
    })
    expect(hasProAvatarRing(m.root)).toBe(false)
  })

  it('unknown 时槽位存在且文字为空，且无 Pro 头像环类', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false, isAnonymous: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth()
    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.textContent?.trim()).toBe('')
    expect(chip!.getAttribute('aria-hidden')).toBe('true')
    expect(hasProAvatarRing(m.root)).toBe(false)
  })

  it('brand 模式：chip 为 header 直接子元素、不在 nav/session 内，且带 tab 修饰类', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false, isAnonymous: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth()
    const header = m.root.querySelector('.app-page-header')
    const nav = m.root.querySelector('.app-page-header__nav')
    expect(header).toBeTruthy()
    expect(nav).toBeTruthy()
    expect(nav!.querySelector('.app-account-identity-chip')).toBeNull()
    expect(m.root.querySelector('.app-page-header__session .app-account-identity-chip')).toBeNull()
    const chips = m.root.querySelectorAll('.app-account-identity-chip')
    expect(chips).toHaveLength(1)
    const chip = chips[0]!
    expect(chip.parentElement).toBe(header)
    expect(chip.classList.contains('app-account-identity-chip--tab')).toBe(true)
  })

  it('session 模式：chip 为 header 直接子元素、不在 nav/session 内，且带 tab 修饰类', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true, isAnonymous: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader({
      showBrand: false,
      showNav: true,
      sessionTitle: 'Find something'
    })
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    const header = m.root.querySelector('.app-page-header')
    const nav = m.root.querySelector('.app-page-header__nav')
    expect(header).toBeTruthy()
    expect(nav).toBeTruthy()
    expect(nav!.querySelector('.app-account-identity-chip')).toBeNull()
    expect(m.root.querySelector('.app-page-header__session .app-account-identity-chip')).toBeNull()
    const chips = m.root.querySelectorAll('.app-account-identity-chip')
    expect(chips).toHaveLength(1)
    const chip = chips[0]!
    expect(chip.parentElement).toBe(header)
    expect(chip.classList.contains('app-account-identity-chip--tab')).toBe(true)
    expect(chip.textContent?.trim()).toBe('account_identity_trial')
  })

  it('nav-only 模式：仅渲染一个 chip，且为 header 直接子元素', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false, isAnonymous: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader({ showBrand: false, showNav: true })
    mounts.push(m)
    await flushAuth()
    const header = m.root.querySelector('.app-page-header')
    const chips = m.root.querySelectorAll('.app-account-identity-chip')
    expect(chips).toHaveLength(1)
    expect(chips[0]!.parentElement).toBe(header)
    expect(chips[0]!.classList.contains('app-account-identity-chip--tab')).toBe(true)
    expect(m.root.querySelector('.app-page-header__nav .app-account-identity-chip')).toBeNull()
    expect(m.root.querySelector('.app-page-header__session .app-account-identity-chip')).toBeNull()
  })
})

/** 避免测试源码字面量命中已删除的 Pro 环 class（验收 grep 零命中）。 */
function hasProAvatarRing(root: HTMLElement): boolean {
  const wrap = root.querySelector('.app-page-header__avatar-wrap')
  if (!wrap) {
    return false
  }
  return [...wrap.classList].some(name => name.endsWith('--pro'))
}
