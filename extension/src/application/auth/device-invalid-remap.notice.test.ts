/**
 * P1-14：device_invalid 回迁失败不发假提示。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  enqueueAccountSessionMutationMock,
  remapAccountVaultToLocalProfileMock,
  writeSignOutRemapNoticeMock,
  flushAccountExcerptsToCloudMock,
  clearExtensionUninstallRevokeMock,
  clearDeviceSessionMock,
  clearAccountBindingMock,
  clearAllAccountScopedCachesMock,
  ensureMemoryCloudSyncAlarmMock,
  getDeviceSessionMock,
  getAccountBindingMock,
  bumpSessionEpochMock
} = vi.hoisted(() => ({
  enqueueAccountSessionMutationMock: vi.fn(),
  remapAccountVaultToLocalProfileMock: vi.fn(),
  writeSignOutRemapNoticeMock: vi.fn(),
  flushAccountExcerptsToCloudMock: vi.fn(),
  clearExtensionUninstallRevokeMock: vi.fn(),
  clearDeviceSessionMock: vi.fn(),
  clearAccountBindingMock: vi.fn(),
  clearAllAccountScopedCachesMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  bumpSessionEpochMock: vi.fn()
}))

vi.mock('@/infrastructure/auth/account-session-mutation-queue', () => ({
  enqueueAccountSessionMutation: (fn: () => Promise<unknown>) =>
    enqueueAccountSessionMutationMock(fn)
}))

vi.mock('@/application/identity/clear-account-vault-on-sign-out', () => ({
  remapAccountVaultToLocalProfile: (...args: unknown[]) =>
    remapAccountVaultToLocalProfileMock(...args)
}))

vi.mock('@/infrastructure/storage/sign-out-remap-notice-storage', () => ({
  writeSignOutRemapNotice: (...args: unknown[]) => writeSignOutRemapNoticeMock(...args)
}))

vi.mock('@/application/auth/flush-account-excerpts-to-cloud', () => ({
  flushAccountExcerptsToCloud: (...args: unknown[]) => flushAccountExcerptsToCloudMock(...args)
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: (...args: unknown[]) => clearExtensionUninstallRevokeMock(...args)
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: () => getDeviceSessionMock(),
  clearDeviceSession: () => clearDeviceSessionMock()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: () => getAccountBindingMock(),
  clearAccountBinding: () => clearAccountBindingMock()
}))

vi.mock('@/application/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: (...args: unknown[]) => clearAllAccountScopedCachesMock(...args)
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: (...args: unknown[]) => ensureMemoryCloudSyncAlarmMock(...args)
}))

vi.mock('@/core/identity/session-epoch', () => ({
  bumpSessionEpoch: (...args: unknown[]) => bumpSessionEpochMock(...args)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { enqueueDeviceInvalidRemap } from '@/application/auth/device-invalid-remap'
import type { DeviceSession } from '@/core/identity/device-session'

const device: DeviceSession = {
  deviceToken: 'ydt_' + 'a'.repeat(64),
  deviceId: '44444444-4444-4444-8444-444444444444',
  userId: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-12-01T00:00:00.000Z'
}

describe('enqueueDeviceInvalidRemap · P1-14 假提示', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    enqueueAccountSessionMutationMock.mockImplementation(async (fn: () => Promise<unknown>) => fn())
    getDeviceSessionMock.mockResolvedValue(device)
    getAccountBindingMock.mockResolvedValue({
      accountId: '22222222-2222-4222-8222-222222222222'
    })
    flushAccountExcerptsToCloudMock.mockResolvedValue(1)
    clearExtensionUninstallRevokeMock.mockResolvedValue(true)
    clearDeviceSessionMock.mockResolvedValue(undefined)
    clearAccountBindingMock.mockResolvedValue(undefined)
    clearAllAccountScopedCachesMock.mockResolvedValue(undefined)
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    writeSignOutRemapNoticeMock.mockResolvedValue(undefined)
  })

  it('回迁成功 → 写 notice（flushOk 透传）', async () => {
    remapAccountVaultToLocalProfileMock.mockResolvedValue({
      clearedCount: 0,
      remappedBookmarks: 1,
      remappedExcerpts: 0
    })
    await enqueueDeviceInvalidRemap({
      deviceSession: device,
      accountId: '22222222-2222-4222-8222-222222222222',
      reason: 'device_token_unauthorized'
    })
    expect(writeSignOutRemapNoticeMock).toHaveBeenCalledWith(true)
  })

  it('回迁失败 → 不写 notice（禁假提示）', async () => {
    remapAccountVaultToLocalProfileMock.mockRejectedValue(new Error('idb_boom'))
    await enqueueDeviceInvalidRemap({
      deviceSession: device,
      accountId: '22222222-2222-4222-8222-222222222222',
      reason: 'device_token_unauthorized'
    })
    expect(writeSignOutRemapNoticeMock).not.toHaveBeenCalled()
    expect(clearDeviceSessionMock).toHaveBeenCalled()
  })
})
