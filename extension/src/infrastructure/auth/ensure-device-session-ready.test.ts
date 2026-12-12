import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getDeviceSessionMock } = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock
}))

import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'

describe('ensureDeviceSessionReady', () => {
  beforeEach(() => {
    getDeviceSessionMock.mockReset()
  })

  it('已有 device → already_device', async () => {
    const device = {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      createdAt: '2026-12-01T00:00:00.000Z'
    }
    getDeviceSessionMock.mockResolvedValue(device)
    const result = await ensureDeviceSessionReady()
    expect(result).toEqual({ device, note: 'already_device' })
  })

  it('无 device → no_device', async () => {
    getDeviceSessionMock.mockResolvedValue(null)
    const result = await ensureDeviceSessionReady()
    expect(result).toEqual({ device: null, note: 'no_device' })
  })
})
