import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  setDeviceSessionMock,
  getDeviceSessionMock,
  clearAuthSessionMock,
  setAccountBindingMock,
  getAccountBindingMock,
  markAuthValidatedNowMock,
  recordResidualProvenanceMock
} = vi.hoisted(() => ({
  setDeviceSessionMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearAuthSessionMock: vi.fn(),
  setAccountBindingMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  markAuthValidatedNowMock: vi.fn(),
  recordResidualProvenanceMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  setDeviceSession: setDeviceSessionMock,
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  clearAuthSession: clearAuthSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  setAccountBinding: setAccountBindingMock,
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  recordResidualProvenance: recordResidualProvenanceMock
}))

vi.mock('@/infrastructure/auth/auth-session-revalidate', () => ({
  markAuthValidatedNow: markAuthValidatedNowMock
}))

import { applyIncomingDeviceSession } from './apply-incoming-device-session'

const session = {
  deviceToken: `ydt_${'b'.repeat(64)}`,
  deviceId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
  isAnonymous: false,
  email: 'u@example.com',
  createdAt: '2026-11-22T08:00:00.000Z'
}

const prevAccountId = '22222222-2222-4222-8222-222222222222'

describe('applyIncomingDeviceSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setDeviceSessionMock.mockResolvedValue(undefined)
    getDeviceSessionMock.mockResolvedValue(null)
    clearAuthSessionMock.mockResolvedValue(undefined)
    setAccountBindingMock.mockResolvedValue(undefined)
    getAccountBindingMock.mockResolvedValue(null)
    markAuthValidatedNowMock.mockResolvedValue(undefined)
    recordResidualProvenanceMock.mockResolvedValue(undefined)
  })

  it('换账号：按序 setDevice → clearAuth → setBinding → markValidated', async () => {
    const order: string[] = []
    setDeviceSessionMock.mockImplementation(async () => {
      order.push('setDevice')
    })
    clearAuthSessionMock.mockImplementation(async () => {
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

    expect(order).toEqual(['setDevice', 'clearAuth', 'setBinding', 'markValidated'])
    expect(setAccountBindingMock).toHaveBeenCalledWith({
      accountId: session.userId,
      boundAt: expect.any(String)
    })
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })

  it('换账号且有旧 binding：写入 provenance', async () => {
    getAccountBindingMock.mockResolvedValue({
      accountId: prevAccountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      ...session,
      userId: prevAccountId,
      isAnonymous: true
    })

    await applyIncomingDeviceSession({
      deviceSession: session,
      bindAccountId: session.userId
    })

    expect(recordResidualProvenanceMock).toHaveBeenCalledWith(prevAccountId, 'anonymous')
  })

  it('同账号覆盖：不写 binding', async () => {
    await applyIncomingDeviceSession({ deviceSession: session })
    expect(setDeviceSessionMock).toHaveBeenCalledWith(session)
    expect(clearAuthSessionMock).toHaveBeenCalled()
    expect(setAccountBindingMock).not.toHaveBeenCalled()
    expect(markAuthValidatedNowMock).toHaveBeenCalled()
    expect(recordResidualProvenanceMock).not.toHaveBeenCalled()
  })
})
