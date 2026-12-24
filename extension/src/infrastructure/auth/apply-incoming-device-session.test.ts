import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  setDeviceSessionMock,
  getDeviceSessionMock,
  clearLegacyAuthSessionMock,
  getAccountBindingMock,
  markAuthValidatedNowMock,
  recordResidualProvenanceMock,
  clearAllAccountScopedCachesMock,
  bumpSessionEpochMock,
  writeChromeStorageLocalEntriesMock,
  ensureMemoryCloudSyncAlarmMock
} = vi.hoisted(() => ({
  setDeviceSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearLegacyAuthSessionMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  markAuthValidatedNowMock: vi.fn(),
  recordResidualProvenanceMock: vi.fn(),
  clearAllAccountScopedCachesMock: vi.fn(),
  bumpSessionEpochMock: vi.fn(),
  writeChromeStorageLocalEntriesMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn()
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

vi.mock('@/application/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: clearAllAccountScopedCachesMock
}))

vi.mock('@/core/identity/session-epoch', () => ({
  bumpSessionEpoch: bumpSessionEpochMock
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: markAuthValidatedNowMock,
  clearAuthValidationTimestamp: vi.fn()
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  writeChromeStorageLocalEntries: writeChromeStorageLocalEntriesMock
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

import { applyIncomingDeviceSession } from './apply-incoming-device-session'

const session = {
  deviceToken: `ydt_${'b'.repeat(64)}`,
  deviceId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
  email: 'u@example.com',
  createdAt: '2026-11-22T08:00:00.000Z'
}

const prevAccountId = '22222222-2222-4222-8222-222222222222'

describe('applyIncomingDeviceSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setDeviceSessionMock.mockResolvedValue(undefined)
    getDeviceSessionMock.mockResolvedValue(null)
    clearLegacyAuthSessionMock.mockResolvedValue(undefined)
    getAccountBindingMock.mockResolvedValue(null)
    markAuthValidatedNowMock.mockResolvedValue(undefined)
    recordResidualProvenanceMock.mockResolvedValue(undefined)
    clearAllAccountScopedCachesMock.mockResolvedValue({ cleared: [], failed: [] })
    writeChromeStorageLocalEntriesMock.mockResolvedValue(undefined)
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    bumpSessionEpochMock.mockReturnValue(1)
  })

  it('首次绑定：bump → 同批写会话两键 → clearAuth → clearCaches → 关闹钟 → markValidated → post_clear bump', async () => {
    const order: string[] = []
    bumpSessionEpochMock.mockImplementation((reason: string) => {
      order.push(`bump:${reason}`)
      return order.filter(x => x.startsWith('bump')).length
    })
    writeChromeStorageLocalEntriesMock.mockImplementation(async () => {
      order.push('writeSessionPair')
    })
    clearLegacyAuthSessionMock.mockImplementation(async () => {
      order.push('clearAuth')
    })
    clearAllAccountScopedCachesMock.mockImplementation(async () => {
      order.push('clearCaches')
      return { cleared: [], failed: [] }
    })
    ensureMemoryCloudSyncAlarmMock.mockImplementation(async () => {
      order.push('clearAlarm')
    })
    markAuthValidatedNowMock.mockImplementation(async () => {
      order.push('markValidated')
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId,
      clearAccountScopedCaches: clearAllAccountScopedCachesMock
    })

    expect(order).toEqual([
      'bump:account_bind',
      'writeSessionPair',
      'clearAuth',
      'clearCaches',
      'clearAlarm',
      'markValidated',
      'bump:account_bind_post_clear'
    ])
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
    expect(writeChromeStorageLocalEntriesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        'yiveno:device_session': expect.objectContaining({ userId: session.userId }),
        'yiveno:account_binding': expect.objectContaining({ accountId: session.userId })
      })
    )
    expect(setDeviceSessionMock).not.toHaveBeenCalled()
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })

  it('换账号且有旧 binding：bump(account_switch) + provenance + 关闹钟 + post_clear', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId: prevAccountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      ...session,
      userId: prevAccountId
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId,
      clearAccountScopedCaches: clearAllAccountScopedCachesMock
    })

    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_switch')
    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_switch_post_clear')
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('account_switch')
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
    expect(recordResidualProvenanceMock).toHaveBeenCalledWith(prevAccountId, 'account')
  })

  it('同账号传入 bindAccountId：仍 bump + 清注册表（重绑）', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId: session.userId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId,
      clearAccountScopedCaches: clearAllAccountScopedCachesMock
    })

    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_bind')
    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_bind_post_clear')
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('account_bind')
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })

  it('同账号省略 bindAccountId（token 刷新）：不 bump、不清注册表、不关闹钟', async () => {
    await applyIncomingDeviceSession({ deviceSession: session })
    expect(setDeviceSessionMock).toHaveBeenCalledWith(session)
    expect(clearLegacyAuthSessionMock).toHaveBeenCalled()
    expect(writeChromeStorageLocalEntriesMock).not.toHaveBeenCalled()
    expect(markAuthValidatedNowMock).toHaveBeenCalled()
    expect(bumpSessionEpochMock).not.toHaveBeenCalled()
    expect(clearAllAccountScopedCachesMock).not.toHaveBeenCalled()
    expect(ensureMemoryCloudSyncAlarmMock).not.toHaveBeenCalled()
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })
})
