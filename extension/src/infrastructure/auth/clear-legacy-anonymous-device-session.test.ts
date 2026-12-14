import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getDeviceSessionMock,
  clearDeviceSessionMock,
  getAccountBindingMock,
  clearAccountBindingMock,
  getOrCreateLocalProfileMock,
  remapAccountVaultToLocalProfileMock,
  revokeOwnDeviceTokenMock,
  removeChromeStorageLocalMock,
  probeDeviceSessionAliveMock
} = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn(),
  clearDeviceSessionMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  clearAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  remapAccountVaultToLocalProfileMock: vi.fn(),
  revokeOwnDeviceTokenMock: vi.fn(),
  removeChromeStorageLocalMock: vi.fn(),
  probeDeviceSessionAliveMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: clearDeviceSessionMock
}))
vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  clearAccountBinding: clearAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))
vi.mock('@/application/identity/clear-account-vault-on-sign-out', () => ({
  remapAccountVaultToLocalProfile: remapAccountVaultToLocalProfileMock
}))
vi.mock('@/infrastructure/auth/device-register-api-client', () => ({
  revokeOwnDeviceToken: revokeOwnDeviceTokenMock
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: vi.fn(async () => undefined)
}))
const { resetSyncPrefsToDefaultMock } = vi.hoisted(() => ({
  resetSyncPrefsToDefaultMock: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  resetSyncPrefsToDefault: resetSyncPrefsToDefaultMock
}))
vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: vi.fn(async () => undefined)
}))
vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  clearAuthValidationTimestamp: vi.fn(async () => undefined)
}))
vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  removeChromeStorageLocal: removeChromeStorageLocalMock
}))
vi.mock('@/infrastructure/auth/device-session-revalidate', () => ({
  probeDeviceSessionAlive: probeDeviceSessionAliveMock
}))

import {
  clearLegacyAnonymousDeviceSessionIfNeeded,
  clearLegacyAnonymousStorageKeys
} from '@/infrastructure/auth/clear-legacy-anonymous-device-session'

describe('clearLegacyAnonymousDeviceSessionIfNeeded', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId: 'local-1',
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    remapAccountVaultToLocalProfileMock.mockResolvedValue({
      clearedCount: 0,
      remappedBookmarks: 0,
      remappedExcerpts: 2
    })
    revokeOwnDeviceTokenMock.mockResolvedValue(true)
    removeChromeStorageLocalMock.mockResolvedValue(undefined)
    clearDeviceSessionMock.mockResolvedValue(undefined)
    clearAccountBindingMock.mockResolvedValue(undefined)
  })

  it('无 device → 不清会话，仍清旧键', async () => {
    getDeviceSessionMock.mockResolvedValue(null)
    const result = await clearLegacyAnonymousDeviceSessionIfNeeded()
    expect(result).toEqual({ cleared: false, remapped: false })
    expect(clearDeviceSessionMock).not.toHaveBeenCalled()
    expect(removeChromeStorageLocalMock).toHaveBeenCalled()
  })

  it('正式 device（probe alive）→ 不清', async () => {
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_x',
      deviceId: 'd1',
      userId: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    probeDeviceSessionAliveMock.mockResolvedValue({ kind: 'alive', reason: 'ok' })
    const result = await clearLegacyAnonymousDeviceSessionIfNeeded()
    expect(result.cleared).toBe(false)
    expect(remapAccountVaultToLocalProfileMock).not.toHaveBeenCalled()
  })

  it('残留匿名（probe 403 anonymous_not_allowed）+ binding → remap 并清会话', async () => {
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_anon',
      deviceId: 'd-anon',
      userId: 'anon-user',
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    probeDeviceSessionAliveMock.mockResolvedValue({
      kind: 'invalid',
      reason: 'anonymous_not_allowed'
    })
    getAccountBindingMock.mockResolvedValue({
      accountId: 'anon-user',
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    const result = await clearLegacyAnonymousDeviceSessionIfNeeded()
    expect(result).toEqual({ cleared: true, remapped: true })
    expect(remapAccountVaultToLocalProfileMock).toHaveBeenCalledWith('anon-user')
    expect(clearDeviceSessionMock).toHaveBeenCalled()
    expect(clearAccountBindingMock).toHaveBeenCalled()
    expect(revokeOwnDeviceTokenMock).toHaveBeenCalledWith('ydt_anon')
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
  })
})

describe('clearLegacyAnonymousStorageKeys', () => {
  it('删除三类旧键', async () => {
    await clearLegacyAnonymousStorageKeys()
    expect(removeChromeStorageLocalMock.mock.calls.length).toBeGreaterThanOrEqual(3)
  })
})
