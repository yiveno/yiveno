import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getDeviceSessionMock, getTrialTokenSessionMock } = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn(),
  getTrialTokenSessionMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/trial-token-session-service', () => ({
  getTrialTokenSession: getTrialTokenSessionMock
}))

import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'

describe('getWorkerApiAccessToken', () => {
  beforeEach(() => {
    getDeviceSessionMock.mockReset()
    getTrialTokenSessionMock.mockReset()
  })

  it('优先 device token', async () => {
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_device',
      deviceId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      createdAt: '2026-12-01T00:00:00.000Z'
    })
    await expect(getWorkerApiAccessToken()).resolves.toBe('ydt_device')
    expect(getTrialTokenSessionMock).not.toHaveBeenCalled()
  })

  it('无 device 时回退试用令牌', async () => {
    getDeviceSessionMock.mockResolvedValue(null)
    getTrialTokenSessionMock.mockResolvedValue({
      trialToken: 'ytt_trial',
      installId: 'install-1',
      createdAt: '2026-12-01T00:00:00.000Z'
    })
    await expect(getWorkerApiAccessToken()).resolves.toBe('ytt_trial')
  })

  it('皆无 → null', async () => {
    getDeviceSessionMock.mockResolvedValue(null)
    getTrialTokenSessionMock.mockResolvedValue(null)
    await expect(getWorkerApiAccessToken()).resolves.toBeNull()
  })
})
