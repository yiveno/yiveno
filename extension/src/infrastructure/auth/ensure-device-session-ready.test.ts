import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getDeviceSessionMock,
  migrateAuthSessionToDeviceIfNeededMock,
  ensureAnonymousDeviceSessionMock
} = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn(),
  migrateAuthSessionToDeviceIfNeededMock: vi.fn(),
  ensureAnonymousDeviceSessionMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/auth/migrate-auth-to-device-session', () => ({
  migrateAuthSessionToDeviceIfNeeded: migrateAuthSessionToDeviceIfNeededMock
}))

vi.mock('@/infrastructure/auth/ensure-anonymous-device-session', () => ({
  ensureAnonymousDeviceSession: ensureAnonymousDeviceSessionMock
}))

import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'

const device = {
  deviceToken: 'ydt_' + 'a'.repeat(64),
  deviceId: '33333333-3333-4333-8333-333333333333',
  userId: '22222222-2222-4222-8222-222222222222',
  isAnonymous: true,
  createdAt: '2026-11-20T08:00:00.000Z'
}

describe('ensureDeviceSessionReady', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getDeviceSessionMock.mockResolvedValue(null)
    migrateAuthSessionToDeviceIfNeededMock.mockResolvedValue({ status: 'no_legacy' })
    ensureAnonymousDeviceSessionMock.mockResolvedValue({
      status: 'created',
      session: device
    })
  })

  it('passive 无凭证时不调 ensureAnonymous，返回 device:null', async () => {
    const result = await ensureDeviceSessionReady({ createAnonymous: false })
    expect(result).toEqual({ device: null, note: 'no_anonymous_passive' })
    expect(ensureAnonymousDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('passive 有 legacy 时走 migrate', async () => {
    migrateAuthSessionToDeviceIfNeededMock.mockResolvedValue({
      status: 'migrated',
      session: { ...device, isAnonymous: false }
    })
    const result = await ensureDeviceSessionReady({ createAnonymous: false })
    expect(result.note).toBe('migrated')
    expect(result.device).toEqual({ ...device, isAnonymous: false })
    expect(ensureAnonymousDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('active 无凭证时调 ensureAnonymous', async () => {
    const result = await ensureDeviceSessionReady({ createAnonymous: true })
    expect(ensureAnonymousDeviceSessionMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ device, note: 'created' })
  })

  it('已有 device 时直接返回，不 migrate / 不 anonymous', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    const result = await ensureDeviceSessionReady({ createAnonymous: true })
    expect(result).toEqual({ device, note: 'already_device' })
    expect(migrateAuthSessionToDeviceIfNeededMock).not.toHaveBeenCalled()
    expect(ensureAnonymousDeviceSessionMock).not.toHaveBeenCalled()
  })
})
