import { describe, expect, it } from 'vitest'

import {
  VISIBILITY_SYNC_RETRY_COOLDOWN_MS,
  isSoftFreshWindowExpired,
  shouldRefreshExtensionCommandsOnVisibility,
  shouldRefreshSyncContextOnVisibility,
  shouldSkipVisibilitySyncRetry
} from '@/pages/settings/settings-visibility-refresh'

describe('settings-visibility-refresh', () => {
  it('shouldRefreshExtensionCommandsOnVisibility 需可见且等待快捷键页返回', () => {
    expect(
      shouldRefreshExtensionCommandsOnVisibility({
        documentVisible: true,
        awaitingShortcutsReturn: true
      })
    ).toBe(true)
    expect(
      shouldRefreshExtensionCommandsOnVisibility({
        documentVisible: false,
        awaitingShortcutsReturn: true
      })
    ).toBe(false)
    expect(
      shouldRefreshExtensionCommandsOnVisibility({
        documentVisible: true,
        awaitingShortcutsReturn: false
      })
    ).toBe(false)
  })

  it('普通切标签（可见但未过期且无外跳）→ 零刷新', () => {
    expect(
      shouldRefreshSyncContextOnVisibility({
        documentVisible: true,
        awaitingWebsiteReturn: false,
        authOrSubscriptionStale: false
      })
    ).toBe(false)
  })

  it('不可见 → 不刷新', () => {
    expect(
      shouldRefreshSyncContextOnVisibility({
        documentVisible: false,
        awaitingWebsiteReturn: true,
        authOrSubscriptionStale: true
      })
    ).toBe(false)
  })

  it('过期或外跳返回 → 刷新', () => {
    expect(
      shouldRefreshSyncContextOnVisibility({
        documentVisible: true,
        awaitingWebsiteReturn: false,
        authOrSubscriptionStale: true
      })
    ).toBe(true)
    expect(
      shouldRefreshSyncContextOnVisibility({
        documentVisible: true,
        awaitingWebsiteReturn: true,
        authOrSubscriptionStale: false
      })
    ).toBe(true)
  })

  it('isSoftFreshWindowExpired：缺时间戳或超窗 → true', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z')
    expect(isSoftFreshWindowExpired(null, 5 * 60_000, now)).toBe(true)
    expect(isSoftFreshWindowExpired(undefined, 5 * 60_000, now)).toBe(true)
    expect(isSoftFreshWindowExpired(now - 5 * 60_000, 5 * 60_000, now)).toBe(true)
    expect(isSoftFreshWindowExpired(now - 5 * 60_000 + 1, 5 * 60_000, now)).toBe(false)
  })

  it('isSoftFreshWindowExpired：未来超 60s → 过期；60s 内抖动仍新鲜', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z')
    expect(isSoftFreshWindowExpired(now + 60_001, 5 * 60_000, now)).toBe(true)
    expect(isSoftFreshWindowExpired(now + 30_000, 5 * 60_000, now)).toBe(false)
  })

  it('shouldSkipVisibilitySyncRetry：冷却中跳过；外跳返回不受限', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z')
    expect(
      shouldSkipVisibilitySyncRetry({
        awaitingWebsiteReturn: false,
        lastAttemptAtMs: now - 1_000,
        nowMs: now
      })
    ).toBe(true)
    expect(
      shouldSkipVisibilitySyncRetry({
        awaitingWebsiteReturn: true,
        lastAttemptAtMs: now - 1_000,
        nowMs: now
      })
    ).toBe(false)
    expect(
      shouldSkipVisibilitySyncRetry({
        awaitingWebsiteReturn: false,
        lastAttemptAtMs: now - VISIBILITY_SYNC_RETRY_COOLDOWN_MS,
        nowMs: now
      })
    ).toBe(false)
    expect(
      shouldSkipVisibilitySyncRetry({
        awaitingWebsiteReturn: false,
        lastAttemptAtMs: null,
        nowMs: now
      })
    ).toBe(false)
  })
})
