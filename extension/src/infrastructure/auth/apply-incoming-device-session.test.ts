import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  setDeviceSessionMock,
  getDeviceSessionMock,
  clearLegacyAuthSessionMock,
  setAccountBindingMock,
  getAccountBindingMock,
  markAuthValidatedNowMock,
  recordResidualProvenanceMock
} = vi.hoisted(() => ({
  setDeviceSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearLegacyAuthSessionMock: vi.fn(),
  setAccountBindingMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  markAuthValidatedNowMock: vi.fn(),
  recordResidualProvenanceMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  setDeviceSession: setDeviceSessionMock,
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: clearLegacyAuthSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  setAccountBinding: setAccountBindingMock,
  getAccountBinding: getAccountBindingMock
}))

const { resetSyncPrefsToDefaultMock, clearSubscriptionSnapshotMock } = vi.hoisted(() => ({
  resetSyncPrefsToDefaultMock: vi.fn(),
  clearSubscriptionSnapshotMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  recordResidualProvenance: recordResidualProvenanceMock
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  resetSyncPrefsToDefault: resetSyncPrefsToDefaultMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: clearSubscriptionSnapshotMock
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: markAuthValidatedNowMock,
  clearAuthValidationTimestamp: vi.fn()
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
    setAccountBindingMock.mockResolvedValue(undefined)
    getAccountBindingMock.mockResolvedValue(null)
    markAuthValidatedNowMock.mockResolvedValue(undefined)
    recordResidualProvenanceMock.mockResolvedValue(undefined)
    resetSyncPrefsToDefaultMock.mockResolvedValue({ enabled: false })
    clearSubscriptionSnapshotMock.mockResolvedValue(undefined)
  })

  it('换账号：按序 setDevice → clearAuth → setBinding → clearSub → resetSync → markValidated', async () => {
    const order: string[] = []
    setDeviceSessionMock.mockImplementation(async () => {
      order.push('setDevice')
    })
    clearLegacyAuthSessionMock.mockImplementation(async () => {
      order.push('clearAuth')
    })
    setAccountBindingMock.mockImplementation(async () => {
      order.push('setBinding')
    })
    clearSubscriptionSnapshotMock.mockImplementation(async () => {
      order.push('clearSub')
    })
    resetSyncPrefsToDefaultMock.mockImplementation(async () => {
      order.push('resetSync')
      return { enabled: false }
    })
    markAuthValidatedNowMock.mockImplementation(async () => {
      order.push('markValidated')
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId
    })

    expect(order).toEqual([
      'setDevice',
      'clearAuth',
      'setBinding',
      'clearSub',
      'resetSync',
      'markValidated'
    ])
    expect(setAccountBindingMock).toHaveBeenCalledWith({
      accountId: session.userId,
      boundAt: expect.any(String)
    })
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
    // 首次绑定（prevBinding=null）亦重置水位 + 清订阅快照
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(clearSubscriptionSnapshotMock).toHaveBeenCalledOnce()
  })

  it('换账号且有旧 binding：写入 provenance 并重置 sync 水位', async () => {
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
      bindAccountId: session.userId
    })

    expect(recordResidualProvenanceMock).toHaveBeenCalledWith(prevAccountId, 'account')
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(clearSubscriptionSnapshotMock).toHaveBeenCalledOnce()
  })

  it('同账号传入 bindAccountId：仍重置水位并清订阅快照', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId: session.userId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId
    })

    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
    expect(setAccountBindingMock).toHaveBeenCalledOnce()
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(clearSubscriptionSnapshotMock).toHaveBeenCalledOnce()
  })

  it('同账号省略 bindAccountId（token 刷新）：保留水位与订阅快照', async () => {
    await applyIncomingDeviceSession({ deviceSession: session })
    expect(setDeviceSessionMock).toHaveBeenCalledWith(session)
    expect(clearLegacyAuthSessionMock).toHaveBeenCalled()
    expect(setAccountBindingMock).not.toHaveBeenCalled()
    expect(markAuthValidatedNowMock).toHaveBeenCalled()
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
    expect(resetSyncPrefsToDefaultMock).not.toHaveBeenCalled()
    expect(clearSubscriptionSnapshotMock).not.toHaveBeenCalled()
  })
})
