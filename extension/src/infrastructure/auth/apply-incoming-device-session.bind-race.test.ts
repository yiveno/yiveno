/**
 * Batch 0B.1：绑定清缓存期间并发订阅读 — 新 binding 落盘后不得存活 Free/旧快照。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  setDeviceSessionMock,
  getDeviceSessionMock,
  clearLegacyAuthSessionMock,
  getAccountBindingMock,
  markAuthValidatedNowMock,
  recordResidualProvenanceMock,
  bumpSessionEpochMock,
  writeChromeStorageLocalEntriesMock,
  clearSubscriptionSnapshotMock,
  clearAuthValidationTimestampMock,
  resetSyncPrefsToDefaultMock,
  clearHostedQuotaBackoffMock,
  clearLlmParseCacheMock,
  clearEmbedQuotaBreakerMock,
  clearEmbedTransientBreakerMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  clearPortraitClusterCacheMock,
  clearPortraitNarrativeCacheMock
} = vi.hoisted(() => ({
  setDeviceSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearLegacyAuthSessionMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  markAuthValidatedNowMock: vi.fn(),
  recordResidualProvenanceMock: vi.fn(),
  bumpSessionEpochMock: vi.fn(),
  writeChromeStorageLocalEntriesMock: vi.fn(),
  clearSubscriptionSnapshotMock: vi.fn(),
  clearAuthValidationTimestampMock: vi.fn(),
  resetSyncPrefsToDefaultMock: vi.fn(),
  clearHostedQuotaBackoffMock: vi.fn(),
  clearLlmParseCacheMock: vi.fn(),
  clearEmbedQuotaBreakerMock: vi.fn(),
  clearEmbedTransientBreakerMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  clearPortraitClusterCacheMock: vi.fn(),
  clearPortraitNarrativeCacheMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  setDeviceSession: setDeviceSessionMock,
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: clearLegacyAuthSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  recordResidualProvenance: recordResidualProvenanceMock
}))

vi.mock('@/core/identity/session-epoch', () => ({
  bumpSessionEpoch: bumpSessionEpochMock
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: markAuthValidatedNowMock,
  clearAuthValidationTimestamp: clearAuthValidationTimestampMock
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  writeChromeStorageLocalEntries: writeChromeStorageLocalEntriesMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: clearSubscriptionSnapshotMock
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  resetSyncPrefsToDefault: resetSyncPrefsToDefaultMock
}))

vi.mock('@/infrastructure/ai/hosted-quota-api-client', () => ({
  clearHostedQuotaBackoff: clearHostedQuotaBackoffMock
}))

vi.mock('@/core/recall/understand/llm-parse-cache', () => ({
  clearLlmParseCache: clearLlmParseCacheMock
}))

vi.mock('@/infrastructure/ai/embed-quota-circuit-breaker', () => ({
  clearEmbedQuotaBreaker: clearEmbedQuotaBreakerMock
}))

vi.mock('@/infrastructure/ai/embed-transient-circuit-breaker', () => ({
  clearEmbedTransientBreaker: clearEmbedTransientBreakerMock
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache-state', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/portrait-cluster-cache-storage', () => ({
  clearPortraitClusterCache: clearPortraitClusterCacheMock
}))

vi.mock('@/infrastructure/storage/portrait-narrative-cache-storage', () => ({
  clearPortraitNarrativeCache: clearPortraitNarrativeCacheMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: vi.fn(async () => undefined)
}))

import { applyIncomingDeviceSession } from './apply-incoming-device-session'
import { clearAllAccountScopedCaches } from '@/application/auth/account-scoped-cache-registry'

const session = {
  deviceToken: `ydt_${'b'.repeat(64)}`,
  deviceId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
  email: 'pro@example.com',
  createdAt: '2026-11-22T08:00:00.000Z'
}

describe('applyIncomingDeviceSession bind race', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setDeviceSessionMock.mockResolvedValue(undefined)
    getDeviceSessionMock.mockResolvedValue(null)
    clearLegacyAuthSessionMock.mockResolvedValue(undefined)
    getAccountBindingMock.mockResolvedValue(null)
    markAuthValidatedNowMock.mockResolvedValue(undefined)
    recordResidualProvenanceMock.mockResolvedValue(undefined)
    writeChromeStorageLocalEntriesMock.mockResolvedValue(undefined)
    bumpSessionEpochMock.mockReturnValue(1)
    clearSubscriptionSnapshotMock.mockResolvedValue(undefined)
    clearAuthValidationTimestampMock.mockResolvedValue(undefined)
    resetSyncPrefsToDefaultMock.mockResolvedValue({ enabled: false })
    clearHostedQuotaBackoffMock.mockResolvedValue(undefined)
    clearEmbedQuotaBreakerMock.mockResolvedValue(undefined)
    clearEmbedTransientBreakerMock.mockResolvedValue(undefined)
    clearPortraitClusterCacheMock.mockResolvedValue(undefined)
    clearPortraitNarrativeCacheMock.mockResolvedValue(undefined)
  })

  it('清缓存 deferred 期间：会话两键已落盘；完成后 post_clear bump 作废过渡期读', async () => {
    const order: string[] = []
    let resolveClear!: () => void
    const clearDeferred = new Promise<void>(resolve => {
      resolveClear = resolve
    })

    bumpSessionEpochMock.mockImplementation((reason: string) => {
      order.push(`bump:${reason}`)
      return order.filter(x => x.startsWith('bump')).length
    })
    writeChromeStorageLocalEntriesMock.mockImplementation(async entries => {
      order.push('writeSessionPair')
      // 同批写入后，binding 已可见——并发订阅读应看到已登录，不得写成 Free
      expect(entries['yiveno:account_binding']).toEqual(
        expect.objectContaining({ accountId: session.userId })
      )
      expect(entries['yiveno:device_session']).toEqual(
        expect.objectContaining({ userId: session.userId })
      )
    })
    clearSubscriptionSnapshotMock.mockImplementation(async () => {
      order.push('clearSubscription')
      await clearDeferred
    })

    // 使用真实注册表路径：不 mock clearAllAccountScopedCaches
    const pending = applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId,
      clearAccountScopedCaches: clearAllAccountScopedCaches
    })

    await vi.waitFor(() => {
      expect(order).toContain('clearSubscription')
    })
    // 清缓存尚未完成时，会话两键已写入
    expect(order.indexOf('writeSessionPair')).toBeLessThan(order.indexOf('clearSubscription'))
    expect(order).not.toContain('bump:account_bind_post_clear')

    resolveClear()
    await pending

    expect(order[0]).toBe('bump:account_bind')
    expect(order).toContain('writeSessionPair')
    expect(order).toContain('clearSubscription')
    expect(order.at(-1)).toBe('bump:account_bind_post_clear')
    expect(order.indexOf('writeSessionPair')).toBeLessThan(order.indexOf('clearSubscription'))
    expect(order.indexOf('clearSubscription')).toBeLessThan(
      order.indexOf('bump:account_bind_post_clear')
    )
    expect(markAuthValidatedNowMock).toHaveBeenCalled()
    // post_clear bump 使过渡期启动的 GET_SUBSCRIPTION_STATUS 必然失效
    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_bind_post_clear')
  })

  it('注册表 clear embed breaker 失败进入 failed 汇总', async () => {
    clearEmbedQuotaBreakerMock.mockRejectedValue(new Error('remove_failed'))
    const result = await clearAllAccountScopedCaches('account_bind')
    expect(result.failed).toContain('embedQuotaBreaker')
    expect(result.cleared).not.toContain('embedQuotaBreaker')
    expect(clearSubscriptionSnapshotMock).toHaveBeenCalled()
  })
})
