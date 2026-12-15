import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  setDeviceSessionMock,
  getDeviceSessionMock,
  clearLegacyAuthSessionMock,
  setAccountBindingMock,
  getAccountBindingMock,
  markAuthValidatedNowMock,
  recordResidualProvenanceMock,
  clearAllAccountScopedCachesMock,
  bumpSessionEpochMock
} = vi.hoisted(() => ({
  setDeviceSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearLegacyAuthSessionMock: vi.fn(),
  setAccountBindingMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  markAuthValidatedNowMock: vi.fn(),
  recordResidualProvenanceMock: vi.fn(),
  clearAllAccountScopedCachesMock: vi.fn(),
  bumpSessionEpochMock: vi.fn()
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

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  recordResidualProvenance: recordResidualProvenanceMock
}))

vi.mock('@/infrastructure/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: clearAllAccountScopedCachesMock
}))

vi.mock('@/core/identity/session-epoch', () => ({
  bumpSessionEpoch: bumpSessionEpochMock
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
    clearAllAccountScopedCachesMock.mockResolvedValue({ cleared: [], failed: [] })
    bumpSessionEpochMock.mockReturnValue(1)
  })

  it('首次绑定：bump → clearCaches → setDevice → clearAuth → setBinding → markValidated', async () => {
    const order: string[] = []
    bumpSessionEpochMock.mockImplementation(() => {
      order.push('bump')
      return 1
    })
    clearAllAccountScopedCachesMock.mockImplementation(async () => {
      order.push('clearCaches')
      return { cleared: [], failed: [] }
    })
    setDeviceSessionMock.mockImplementation(async () => {
      order.push('setDevice')
    })
    clearLegacyAuthSessionMock.mockImplementation(async () => {
      order.push('clearAuth')
    })
    setAccountBindingMock.mockImplementation(async () => {
      order.push('setBinding')
    })
    markAuthValidatedNowMock.mockImplementation(async () => {
      order.push('markValidated')
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId
    })

    expect(order).toEqual([
      'bump',
      'clearCaches',
      'setDevice',
      'clearAuth',
      'setBinding',
      'markValidated'
    ])
    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_bind')
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('account_bind')
    expect(setAccountBindingMock).toHaveBeenCalledWith({
      accountId: session.userId,
      boundAt: expect.any(String)
    })
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })

  it('换账号且有旧 binding：bump(account_switch) + provenance', async () => {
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

    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_switch')
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('account_switch')
    expect(recordResidualProvenanceMock).toHaveBeenCalledWith(prevAccountId, 'account')
  })

  it('同账号传入 bindAccountId：仍 bump + 清注册表（重绑）', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId: session.userId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId
    })

    expect(bumpSessionEpochMock).toHaveBeenCalledWith('account_bind')
    expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('account_bind')
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
    expect(setAccountBindingMock).toHaveBeenCalledOnce()
  })

  it('同账号省略 bindAccountId（token 刷新）：不 bump、不清注册表', async () => {
    await applyIncomingDeviceSession({ deviceSession: session })
    expect(setDeviceSessionMock).toHaveBeenCalledWith(session)
    expect(clearLegacyAuthSessionMock).toHaveBeenCalled()
    expect(setAccountBindingMock).not.toHaveBeenCalled()
    expect(markAuthValidatedNowMock).toHaveBeenCalled()
    expect(bumpSessionEpochMock).not.toHaveBeenCalled()
    expect(clearAllAccountScopedCachesMock).not.toHaveBeenCalled()
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })
})
