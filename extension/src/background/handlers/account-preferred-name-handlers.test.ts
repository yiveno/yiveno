import { beforeEach, describe, expect, it, vi } from 'vitest'

const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const setDeviceSessionMock = vi.hoisted(() => vi.fn())
const getWorkerApiAccessTokenMock = vi.hoisted(() => vi.fn())
const fetchAccountPreferredNameMock = vi.hoisted(() => vi.fn())
const updateAccountPreferredNameMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  setDeviceSession: setDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/identity/account-profile-api-client', () => ({
  fetchAccountPreferredName: fetchAccountPreferredNameMock,
  updateAccountPreferredName: updateAccountPreferredNameMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  handleGetPreferredName,
  handleUpdatePreferredName
} from '@/background/handlers/account-preferred-name-handlers'

const device = {
  deviceToken: 'ydt_' + 'x'.repeat(40),
  deviceId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-12-01T00:00:00.000Z'
}

describe('account-preferred-name-handlers', () => {
  beforeEach(() => {
    resetSessionEpochForTests()
    getDeviceSessionMock.mockReset()
    setDeviceSessionMock.mockReset()
    getWorkerApiAccessTokenMock.mockReset()
    fetchAccountPreferredNameMock.mockReset()
    updateAccountPreferredNameMock.mockReset()
    getAccountBindingMock.mockReset()
    setDeviceSessionMock.mockResolvedValue(undefined)
    getAccountBindingMock.mockResolvedValue({
      accountId: device.userId,
      boundAt: '2026-12-01T00:00:00.000Z'
    })
  })

  it('未登录 → PREFERRED_NAME_NOT_SIGNED_IN', async () => {
    getDeviceSessionMock.mockResolvedValue(null)
    await expect(handleGetPreferredName()).resolves.toEqual({
      ok: false,
      errorCode: 'PREFERRED_NAME_NOT_SIGNED_IN'
    })
  })

  it('GET 远端往返并写缓存', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    fetchAccountPreferredNameMock.mockResolvedValue('Qiwen')

    await expect(handleGetPreferredName()).resolves.toEqual({
      ok: true,
      preferredName: 'Qiwen'
    })
    expect(setDeviceSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({ preferredName: 'Qiwen' })
    )
  })

  it('UPDATE 失败不写缓存；成功写回', async () => {
    getDeviceSessionMock.mockResolvedValue({ ...device, preferredName: 'Old' })
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    updateAccountPreferredNameMock.mockRejectedValueOnce(new Error('network'))

    await expect(handleUpdatePreferredName({ preferredName: 'New' })).resolves.toEqual({
      ok: false,
      errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
      error: 'network'
    })
    expect(setDeviceSessionMock).not.toHaveBeenCalled()

    updateAccountPreferredNameMock.mockResolvedValueOnce('New')
    await expect(handleUpdatePreferredName({ preferredName: 'New' })).resolves.toEqual({
      ok: true,
      preferredName: 'New'
    })
    expect(setDeviceSessionMock).toHaveBeenCalled()
  })

  it('空白清空称呼', async () => {
    getDeviceSessionMock.mockResolvedValue({ ...device, preferredName: 'Old' })
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    updateAccountPreferredNameMock.mockResolvedValue('')

    await expect(handleUpdatePreferredName({ preferredName: '   ' })).resolves.toEqual({
      ok: true,
      preferredName: ''
    })
    expect(setDeviceSessionMock).toHaveBeenCalledWith(
      expect.not.objectContaining({ preferredName: expect.anything() })
    )
  })

  it('在途换号后丢弃 preferredName 写回', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    let resolveRemote!: (name: string) => void
    fetchAccountPreferredNameMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRemote = resolve
        })
    )

    const pending = handleGetPreferredName()
    await vi.waitFor(() => {
      expect(typeof resolveRemote).toBe('function')
    })
    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({
      accountId: '33333333-3333-4333-8333-333333333333',
      boundAt: '2026-12-15T00:00:00.000Z'
    })
    resolveRemote('StaleName')
    await expect(pending).resolves.toEqual({ ok: true, preferredName: 'StaleName' })
    expect(setDeviceSessionMock).not.toHaveBeenCalled()
  })
})
