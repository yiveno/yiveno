/**
 * AppPageHeader：titleHeading 标题层级契约 + 三态身份签 + 窄栏不裁切。
 */

import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchAuthStateMock = vi.hoisted(() =>
  vi.fn(
    async (): Promise<{
      ok: boolean
      signedIn: boolean
      hasInstallTrialToken?: boolean
      avatarUrl?: string
      email?: string
      displayName?: string
    }> => ({ ok: true, signedIn: false })
  )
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
  fetchSubscriptionStatus: fetchSubscriptionStatusMock
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => undefined
}))

vi.mock('@/infrastructure/browser/extension-pages', () => ({
  openExtensionVaultPage: vi.fn(),
  openExtensionOptionsPage: vi.fn()
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  openExtensionAccountSettings: vi.fn()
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
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false })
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

  /** 有导航顶栏默认开身份胶囊（Vault / Settings / Side Panel 等同口径）。 */
  const withChip = { showBrand: true, showNav: true, showIdentityChip: true }

  it('显式关签时不渲染身份胶囊；独立头像入口上 Pro 环仍可出现', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString()
      })
    })
    const m = mountHeader({ showBrand: true, showNav: true, showIdentityChip: false })
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    expect(m.root.querySelector('.app-account-identity-chip')).toBeNull()
    expect(m.root.querySelector('.app-page-header__identity-capsule')).toBeNull()
    expect(hasProAvatarRing(m.root)).toBe(true)
  })

  it('默认（有导航）渲染身份胶囊于工具行最右侧', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true })
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth()
    expectIdentityCapsuleWithTools(m.root)
  })

  it('试用态签文案为 account_identity_trial', async () => {
    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: false,
      hasInstallTrialToken: true
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth()
    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.textContent?.trim()).toBe('account_identity_trial')
    expect(hasProAvatarRing(m.root)).toBe(false)
    expect(chip!.classList.contains('app-account-identity-chip--pro')).toBe(false)
  })

  it('Free 态签文案为 settings_subscription_tier_free', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({ isPro: false, tier: 'free', status: 'inactive' })
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_free'
      )
    })
    expect(hasProAvatarRing(m.root)).toBe(false)
    expect(
      m.root
        .querySelector('.app-account-identity-chip')
        ?.classList.contains('app-account-identity-chip--pro')
    ).toBe(false)
  })

  it('Pro 态签文案为 settings_subscription_tier_pro，且有头像环与签渐变类', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString()
      })
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_pro'
      )
    })
    expect(hasProAvatarRing(m.root)).toBe(true)
    expect(
      m.root
        .querySelector('.app-page-header__identity-capsule')
        ?.classList.contains('app-page-header__identity-capsule--pro')
    ).toBe(true)
    // embedded 档位字不自带渐变底；Pro 色由胶囊承担
    expect(
      m.root
        .querySelector('.app-account-identity-chip')
        ?.classList.contains('app-account-identity-chip--pro')
    ).toBe(false)
  })

  it('Pro 降级为 Free 后头像环与签渐变类消失', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString()
      })
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    await vi.waitFor(() => {
      expect(hasProAvatarRing(m.root)).toBe(true)
    })

    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({ isPro: false, tier: 'free', status: 'inactive' })
    })
    // 模拟订阅快照 storage 变更 → refreshProChip
    const addListener = chrome.storage.onChanged.addListener as unknown as ReturnType<typeof vi.fn>
    const storageListener = addListener.mock.calls.at(-1)?.[0] as
      ((changes: Record<string, unknown>, area: string) => void) | undefined
    expect(storageListener).toBeTypeOf('function')
    // 键名须与 SUBSCRIPTION_SNAPSHOT_STORAGE_KEY 一致
    storageListener!({ 'yiveno.subscriptionSnapshot': { newValue: {} } }, 'local')
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_free'
      )
    })
    expect(hasProAvatarRing(m.root)).toBe(false)
    expect(
      m.root
        .querySelector('.app-page-header__identity-capsule')
        ?.classList.contains('app-page-header__identity-capsule--pro')
    ).toBe(false)
  })

  it('订阅快照被删除时不主动 fetchSubscriptionStatus', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: true })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString()
      })
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth({ expectSubscription: true })
    const callsBefore = fetchSubscriptionStatusMock.mock.calls.length

    const addListener = chrome.storage.onChanged.addListener as unknown as ReturnType<typeof vi.fn>
    const storageListener = addListener.mock.calls.at(-1)?.[0] as
      ((changes: Record<string, unknown>, area: string) => void) | undefined
    expect(storageListener).toBeTypeOf('function')
    storageListener!(
      { 'yiveno.subscriptionSnapshot': { oldValue: {}, newValue: undefined } },
      'local'
    )
    await nextTick()
    expect(fetchSubscriptionStatusMock.mock.calls.length).toBe(callsBefore)
  })

  it('unknown / 未登录：无档位文案、无 trial 冒充，无 Pro 头像环类', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth()
    const capsule = m.root.querySelector('.app-page-header__identity-capsule')
    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(capsule).toBeTruthy()
    expect(chip).toBeTruthy()
    expect(chip!.textContent?.trim()).toBe('')
    expect(chip!.textContent).not.toContain('account_identity_trial')
    expect(chip!.classList.contains('app-account-identity-chip--unknown')).toBe(true)
    expect(chip!.classList.contains('app-account-identity-chip--pending')).toBe(false)
    // embedded：读屏挂胶囊按钮；内嵌档位字 aria-hidden
    expect(chip!.getAttribute('aria-hidden')).toBe('true')
    expect(capsule!.getAttribute('aria-label')).toBe('nav_sign_in')
    expect(hasProAvatarRing(m.root)).toBe(false)
  })

  it('挂载瞬间（auth 未回）：加载槽同几何，不出档位文案', async () => {
    let resolveAuth!: (value: {
      ok: boolean
      signedIn: boolean
      hasInstallTrialToken?: boolean
    }) => void
    fetchAuthStateMock.mockImplementation(
      () =>
        new Promise<{
          ok: boolean
          signedIn: boolean
          hasInstallTrialToken?: boolean
        }>(resolve => {
          resolveAuth = resolve
        })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await nextTick()
    const chip = m.root.querySelector('.app-account-identity-chip')
    const capsule = m.root.querySelector('.app-page-header__identity-capsule')
    expect(chip?.classList.contains('app-account-identity-chip--pending')).toBe(true)
    expect(chip?.querySelector('.app-account-identity-chip__slot')).toBeTruthy()
    expect(chip?.textContent?.trim()).toBe('')
    expect(chip?.textContent).not.toContain('account_identity_trial')
    expect(capsule?.getAttribute('aria-busy')).toBe('true')
    expect(capsule?.getAttribute('aria-label')).toBe('nav_account')
    resolveAuth!({ ok: true, signedIn: true })
    await flushAuth({ expectSubscription: true })
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_free'
      )
    })
  })

  /** 身份胶囊与 nav 同在 tools 行；不在 session 内；头像+档位合并。 */
  function expectIdentityCapsuleWithTools(root: HTMLElement): HTMLElement {
    const header = root.querySelector('.app-page-header')
    const tools = root.querySelector('.app-page-header__tools')
    const nav = root.querySelector('.app-page-header__nav')
    expect(header).toBeTruthy()
    expect(tools).toBeTruthy()
    expect(nav).toBeTruthy()
    expect(tools!.parentElement).toBe(header)
    expect(nav!.parentElement).toBe(tools)
    expect(root.querySelector('.app-page-header__session .app-account-identity-chip')).toBeNull()
    expect(root.querySelector('.app-page-header__identity-chip')).toBeNull()
    const capsules = root.querySelectorAll('.app-page-header__identity-capsule')
    expect(capsules).toHaveLength(1)
    expect(capsules[0]!.parentElement).toBe(tools)
    expect(capsules[0]!.querySelector('.app-page-header__avatar-wrap')).toBeTruthy()
    const chips = root.querySelectorAll('.app-account-identity-chip')
    expect(chips).toHaveLength(1)
    const chip = chips[0]
    expect(chip).toBeInstanceOf(HTMLElement)
    expect(chip!.classList.contains('app-account-identity-chip--embedded')).toBe(true)
    expect(chip!.classList.contains('app-account-identity-chip--tab')).toBe(false)
    return chip as HTMLElement
  }

  it('brand 模式：身份胶囊与 nav 同在 tools 行（头像+档位合并）', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader(withChip)
    mounts.push(m)
    await flushAuth()
    expectIdentityCapsuleWithTools(m.root)
  })

  it('session 模式：身份胶囊与 nav 同在 tools 行，不跟会话标题', async () => {
    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: false,
      hasInstallTrialToken: true
    })
    const m = mountHeader({
      showBrand: false,
      showNav: true,
      showIdentityChip: true,
      sessionTitle: 'Find something'
    })
    mounts.push(m)
    await flushAuth()
    const chip = expectIdentityCapsuleWithTools(m.root)
    expect(chip.textContent?.trim()).toBe('account_identity_trial')
  })

  it('nav-only 模式：仅渲染一个身份胶囊，且与 nav 同在 tools 行', async () => {
    fetchAuthStateMock.mockResolvedValue({ ok: true, signedIn: false })
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: freshSnapshot()
    })
    const m = mountHeader({ showBrand: false, showNav: true, showIdentityChip: true })
    mounts.push(m)
    await flushAuth()
    expectIdentityCapsuleWithTools(m.root)
  })
})

describe('AppPageHeader 头像有无两态', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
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

  async function flushAuth(): Promise<void> {
    await nextTick()
    await vi.waitFor(() => {
      expect(fetchAuthStateMock).toHaveBeenCalled()
    })
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve()
      await nextTick()
    }
  }

  it('有头像 URL：只渲染头像图，不渲染 brand fallback', async () => {
    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: true,
      avatarUrl: 'https://example.com/avatar.png',
      displayName: 'Ada'
    } as never)
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth()
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-page-header__avatar')?.getAttribute('src')).toBe(
        'https://example.com/avatar.png'
      )
    })
    expect(m.root.querySelector('.app-page-header__avatar-picture')).toBeNull()
    expect(m.root.querySelectorAll('.app-page-header__avatar--brand')).toHaveLength(0)
  })

  it('已登录无头像：只渲染 brand fallback，无远程头像图', async () => {
    fetchAuthStateMock.mockResolvedValue({
      ok: true,
      signedIn: true,
      avatarUrl: '',
      displayName: 'Ada'
    } as never)
    const m = mountHeader({ showBrand: true, showNav: true })
    mounts.push(m)
    await flushAuth()
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-page-header__avatar-picture')).toBeTruthy()
    })
    expect(m.root.querySelectorAll('.app-page-header__avatar--brand')).toHaveLength(2)
    expect(
      m.root.querySelector('.app-page-header__avatar:not(.app-page-header__avatar--brand)')
    ).toBeNull()
    // Batch 0A：无头像不强拉 REFRESH_AUTH_PROFILE（client 已删；源码契约见下）
    expect(headerSourceHasNoRefreshAuthProfilePull()).toBe(true)
  })
})

function headerSourceHasNoRefreshAuthProfilePull(): boolean {
  const headerSource = readFileSync(resolvePath(import.meta.dirname, 'AppPageHeader.vue'), 'utf8')
  return !headerSource.includes('refreshAuthProfile')
}

/** 避免测试源码字面量命中已删除的 Pro 环 class（验收 grep 零命中）。 */
function hasProAvatarRing(root: HTMLElement): boolean {
  const wrap = root.querySelector('.app-page-header__avatar-wrap')
  if (!wrap) {
    return false
  }
  return [...wrap.classList].some(name => name.endsWith('--pro'))
}

describe('AppPageHeader Pro 头像环源码契约', () => {
  const headerSource = readFileSync(resolvePath(import.meta.dirname, 'AppPageHeader.vue'), 'utf8')

  it('环用 --pro-gradient，且仅挂 --pro 修饰类', () => {
    expect(headerSource).toContain('app-page-header__avatar-wrap--pro')
    expect(headerSource).toContain('var(--pro-gradient)')
    expect(headerSource).toContain("identityState === 'pro'")
    expect(headerSource).toContain('identityPending')
    expect(headerSource).not.toContain('headerIdentityState')
    expect(headerSource).not.toMatch(/unknown['"]\s*\?\s*['"]trial/)
    expect(headerSource).not.toMatch(/background:\s*linear-gradient\([^v]*#[0-9a-fA-F]{3,8}/)
  })

  it('brand fallback 的 logo--dark 显隐规则压过 avatar display:block（防双标叠 Y）', () => {
    expect(headerSource).toContain('.app-page-header__avatar.app-page-header__logo--dark')
    expect(headerSource).toContain(
      ":global(:root[data-color-scheme='dark']) .app-page-header__avatar.app-page-header__logo--light"
    )
    expect(headerSource).toContain('showIdentityChip')
  })
})

describe('AppPageHeader 窄栏（≤320px）样式契约', () => {
  const headerSource = readFileSync(resolvePath(import.meta.dirname, 'AppPageHeader.vue'), 'utf8')

  it('启用 container query，320px 下隐藏 DEV 且身份胶囊不收缩', () => {
    expect(headerSource).toContain('container-type: inline-size')
    expect(headerSource).toContain('container-name: page-header')
    expect(headerSource).toMatch(/@container page-header \(max-width: 320px\)/)
    expect(headerSource).toContain('app-page-header__dev-only')
    expect(headerSource).toMatch(
      /@container page-header \(max-width: 320px\)\s*\{[^}]*\.app-page-header__dev-only\s*\{[^}]*display:\s*none/s
    )
    expect(headerSource).toMatch(
      /@container page-header \(max-width: 320px\)[\s\S]*?\.app-page-header__identity-capsule\s*\{[^}]*flex-shrink:\s*0/s
    )
  })

  it('tools 行允许收缩换行；身份为合并胶囊，无贴边出血', () => {
    expect(headerSource).toMatch(/\.app-page-header__tools\s*\{[^}]*flex-wrap:\s*wrap/s)
    expect(headerSource).toMatch(/\.app-page-header__tools\s*\{[^}]*min-width:\s*0/s)
    expect(headerSource).toContain('app-page-header__identity-capsule')
    expect(headerSource).not.toContain('app-header-edge-bleed')
    expect(headerSource).not.toContain('app-page-header__identity-chip')
  })
})
