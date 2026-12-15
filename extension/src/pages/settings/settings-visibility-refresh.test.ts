import { describe, expect, it } from 'vitest'

import {
  isSoftFreshWindowExpired,
  shouldRefreshExtensionCommandsOnVisibility,
  shouldRefreshSyncContextOnVisibility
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
})
