/**
 * AppPageHeader × 真 useResource：删除信封零 IPC（不整模块 mock useResource）。
 * @vitest-environment happy-dom
 */
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchSubscriptionStatusMock = vi.hoisted(() =>
  vi.fn(
    async (): Promise<{
      ok: true
      snapshot: {
        isPro: boolean
        tier: 'free' | 'pro'
        status: string
        currentPeriodEnd: string | null
        cancelAtPeriodEnd: boolean
        fetchedAt: string
        planId?: 'pro_monthly' | 'pro_annual' | 'founding_monthly' | 'founding_annual' | null
      }
      upgradeUrl: null
      manageUrl: null
    }> => ({
      ok: true,
      snapshot: {
        isPro: false,
        tier: 'free',
        status: 'inactive',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        fetchedAt: new Date().toISOString()
      },
      upgradeUrl: null,
      manageUrl: null
    })
  )
)

vi.mock('@/infrastructure/messaging/background-client', () => ({
  authSignIn: vi.fn(),
  fetchSubscriptionStatus: fetchSubscriptionStatusMock,
  fetchAiHostedQuota: vi.fn()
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

vi.mock('@/infrastructure/data-service/api-env', () => ({
  getDataServiceApiEnv: () => 'http://localhost:8787'
}))

import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import AppPageHeader from '@/infrastructure/ui/AppPageHeader.vue'

const ACCOUNT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CONTEXT_KEY = 'yiveno.data.account.context'

const localStorageBag = new Map<string, unknown>()
const storageListeners = new Set<
  (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
>()

function emitStorageChange(changes: Record<string, chrome.storage.StorageChange>): void {
  for (const listener of storageListeners) {
    listener(changes, 'local')
  }
}

type MountResult = { app: App; root: HTMLElement }

function mountHeader(): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(AppPageHeader, { showBrand: true, showNav: true, showIdentityChip: true })
    }
  })
  app.mount(root)
  return { app, root }
}

async function flush(): Promise<void> {
  await nextTick()
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('AppPageHeader × useResource 删除事件', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    localStorageBag.clear()
    storageListeners.clear()
    fetchSubscriptionStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true as const,
      snapshot: {
        isPro: true,
        tier: 'pro' as const,
        status: 'active' as const,
        currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
        cancelAtPeriodEnd: false,
        fetchedAt: new Date().toISOString(),
        planId: 'pro_monthly' as const
      },
      upgradeUrl: null,
      manageUrl: null
    })

    localStorageBag.set('yiveno:device_session', {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      userId: ACCOUNT_ID,
      createdAt: '2026-01-01T00:00:00.000Z',
      displayName: 'Tester'
    })
    localStorageBag.set(
      CONTEXT_KEY,
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: ACCOUNT_ID,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: {
          identity: { valid: true, userId: ACCOUNT_ID },
          subscription: {
            isPro: true,
            tier: 'pro',
            status: 'active',
            currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
            cancelAtPeriodEnd: false,
            planId: 'pro_monthly'
          },
          subscriptionError: null,
          preferredName: 'Tester',
          preferredNameError: null
        }
      })
    )

    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test/${path}`
      },
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys]
            const out: Record<string, unknown> = {}
            for (const key of list) {
              if (localStorageBag.has(key)) {
                out[key] = localStorageBag.get(key)
              }
            }
            return out
          })
        },
        onChanged: {
          addListener: vi.fn(
            (listener: (c: Record<string, chrome.storage.StorageChange>, a: string) => void) => {
              storageListeners.add(listener)
            }
          ),
          removeListener: vi.fn(
            (listener: (c: Record<string, chrome.storage.StorageChange>, a: string) => void) => {
              storageListeners.delete(listener)
            }
          )
        }
      },
      i18n: {
        getMessage: (key: string) => key,
        getUILanguage: () => 'en'
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('真组合路径：删除 context 信封零 IPC、档位不猜 Free', async () => {
    const m = mountHeader()
    mounts.push(m)
    await flush()
    await vi.waitFor(() => {
      expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe(
        'settings_subscription_tier_pro'
      )
    })
    fetchSubscriptionStatusMock.mockClear()

    const old = localStorageBag.get(CONTEXT_KEY)
    localStorageBag.delete(CONTEXT_KEY)
    emitStorageChange({
      [CONTEXT_KEY]: { oldValue: old, newValue: undefined }
    })
    await flush()

    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()
    expect(m.root.querySelector('.app-account-identity-chip')?.textContent?.trim()).toBe('')
    expect(
      m.root
        .querySelector('.app-account-identity-chip')
        ?.textContent?.includes('settings_subscription_tier_free')
    ).toBe(false)
  })
})
