/**
 * finishSignOutSession：cacheClear.failed 时仍先关同步闹钟再抛错。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  clearDeviceSessionMock,
  getDeviceSessionMock,
  clearAccountBindingMock,
  clearAllAccountScopedCachesMock,
  ensureMemoryCloudSyncAlarmMock,
  clearLegacyAuthSessionIfNeededMock,
  clearExtensionUninstallRevokeMock,
  revokeOwnDeviceTokenMock,
  bumpSessionEpochMock
} = vi.hoisted(() => ({
  clearDeviceSessionMock: vi.fn(async () => undefined),
  getDeviceSessionMock: vi.fn(),
  clearAccountBindingMock: vi.fn(async () => undefined),
  clearAllAccountScopedCachesMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(async () => undefined),
  clearLegacyAuthSessionIfNeededMock: vi.fn(async () => ({ cleared: false })),
  clearExtensionUninstallRevokeMock: vi.fn(async () => true),
  revokeOwnDeviceTokenMock: vi.fn(async () => true),
  bumpSessionEpochMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: clearDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: clearAccountBindingMock
}))

vi.mock('@/application/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: clearAllAccountScopedCachesMock
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: clearLegacyAuthSessionIfNeededMock
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: clearExtensionUninstallRevokeMock
}))

vi.mock('@/infrastructure/auth/device-register-api-client', () => ({
  revokeOwnDeviceToken: revokeOwnDeviceTokenMock
}))

vi.mock('@/core/identity/session-epoch', () => ({
  bumpSessionEpoch: bumpSessionEpochMock,
  onSessionEpochBump: vi.fn(),
  getSessionEpoch: vi.fn(() => 0),
  resetSessionEpochForTests: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() }
}))

import { finishSignOutSession } from '@/background/handlers/account-sync-shared'

describe('finishSignOutSession cacheClear.failed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getDeviceSessionMock.mockResolvedValue(null)
    clearAllAccountScopedCachesMock.mockResolvedValue({
      cleared: ['subscriptionSnapshot'],
      failed: ['embedQuotaBreaker']
    })
  })

  it('先关同步闹钟再抛 account_scoped_cache_clear_failed', async () => {
    const callOrder: string[] = []
    ensureMemoryCloudSyncAlarmMock.mockImplementation(async () => {
      callOrder.push('alarm')
    })
    clearAllAccountScopedCachesMock.mockImplementation(async () => {
      callOrder.push('cache')
      return { cleared: ['subscriptionSnapshot'], failed: ['embedQuotaBreaker'] }
    })

    await expect(finishSignOutSession()).rejects.toThrow(
      /account_scoped_cache_clear_failed:embedQuotaBreaker/
    )
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
    expect(callOrder).toEqual(['cache', 'alarm'])
  })
})
