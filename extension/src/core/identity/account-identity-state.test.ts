import { describe, expect, it } from 'vitest'

import { resolveAccountIdentityState } from '@/core/identity/account-identity-state'
import {
  SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'

const NOW_MS = Date.parse('2026-12-03T12:00:00.000Z')

function makeSnapshot(overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot {
  return {
    isPro: false,
    tier: 'free',
    status: 'inactive',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    fetchedAt: new Date(NOW_MS).toISOString(),
    ...overrides
  }
}

describe('resolveAccountIdentityState', () => {
  it('signedIn null → unknown', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: null,
        isAnonymous: false,
        snapshot: makeSnapshot(),
        nowMs: NOW_MS
      })
    ).toBe('unknown')
  })

  it('signedIn false → unknown', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: false,
        isAnonymous: false,
        snapshot: makeSnapshot(),
        nowMs: NOW_MS
      })
    ).toBe('unknown')
  })

  it('未登录但有安装级试用令牌 → trial', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: false,
        isAnonymous: false,
        snapshot: null,
        hasInstallTrialToken: true,
        nowMs: NOW_MS
      })
    ).toBe('trial')
  })

  it('signedIn null 即使有试用令牌 → unknown（auth 未就绪不猜）', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: null,
        isAnonymous: null,
        snapshot: null,
        hasInstallTrialToken: true,
        nowMs: NOW_MS
      })
    ).toBe('unknown')
  })

  it('isAnonymous null → unknown', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: null,
        snapshot: makeSnapshot(),
        nowMs: NOW_MS
      })
    ).toBe('unknown')
  })

  it('匿名无快照 → trial', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: true,
        snapshot: null,
        nowMs: NOW_MS
      })
    ).toBe('trial')
  })

  it('匿名带 Pro 快照 → trial', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: true,
        snapshot: makeSnapshot({
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: new Date(NOW_MS + 86_400_000).toISOString()
        }),
        nowMs: NOW_MS
      })
    ).toBe('trial')
  })

  it('非匿名无快照 → unknown', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: null,
        nowMs: NOW_MS
      })
    ).toBe('unknown')
  })

  it('Free 快照 → free', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: makeSnapshot({
          isPro: false,
          tier: 'free',
          status: 'inactive'
        }),
        nowMs: NOW_MS
      })
    ).toBe('free')
  })

  it('Pro 有效 → pro', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: makeSnapshot({
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: new Date(NOW_MS + 86_400_000).toISOString()
        }),
        nowMs: NOW_MS
      })
    ).toBe('pro')
  })

  it('Pro 但 status cancelled → free', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: makeSnapshot({
          isPro: true,
          tier: 'pro',
          status: 'cancelled',
          currentPeriodEnd: new Date(NOW_MS + 86_400_000).toISOString()
        }),
        nowMs: NOW_MS
      })
    ).toBe('free')
  })

  it('Pro 但 currentPeriodEnd 已过 → free', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: makeSnapshot({
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: new Date(NOW_MS - 1_000).toISOString()
        }),
        nowMs: NOW_MS
      })
    ).toBe('free')
  })

  it('Pro 但快照过期 → unknown', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: makeSnapshot({
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: new Date(NOW_MS + 86_400_000).toISOString(),
          fetchedAt: new Date(NOW_MS - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 1).toISOString()
        }),
        nowMs: NOW_MS
      })
    ).toBe('unknown')
  })

  it('tier free → free', () => {
    expect(
      resolveAccountIdentityState({
        signedIn: true,
        isAnonymous: false,
        snapshot: makeSnapshot({
          isPro: false,
          tier: 'free',
          status: 'active'
        }),
        nowMs: NOW_MS
      })
    ).toBe('free')
  })
})
