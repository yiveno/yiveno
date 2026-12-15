import { beforeEach, describe, expect, it, vi } from 'vitest'

const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const getWorkerApiAccessTokenMock = vi.hoisted(() => vi.fn())
const updateAccountPreferredNameMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const resolveAccountContextMock = vi.hoisted(() => vi.fn())
const getPreferredNameSnapshotMock = vi.hoisted(() => vi.fn())
const setPreferredNameSnapshotMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/identity/account-profile-api-client', () => ({
  fetchAccountPreferredName: vi.fn(),
  updateAccountPreferredName: updateAccountPreferredNameMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  resolveAccountContext: (...args: unknown[]) => resolveAccountContextMock(...args),
  getPreferredNameSnapshot: (...args: unknown[]) => getPreferredNameSnapshotMock(...args),
  setPreferredNameSnapshot: (...args: unknown[]) => setPreferredNameSnapshotMock(...args)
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
    getWorkerApiAccessTokenMock.mockReset()
    updateAccountPreferredNameMock.mockReset()
    getAccountBindingMock.mockReset()
    resolveAccountContextMock.mockReset()
    getPreferredNameSnapshotMock.mockReset()
    setPreferredNameSnapshotMock.mockReset()
    setPreferredNameSnapshotMock.mockResolvedValue(undefined)
    getPreferredNameSnapshotMock.mockResolvedValue('')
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

  it('GET 经 context 协调核返回称呼', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: device.userId },
        subscription: null,
        subscriptionError: null,
        preferredName: 'Qiwen',
        preferredNameError: null
      },
      networked: true,
      envelope: { fetchedAtMs: Date.now() }
    })

    await expect(handleGetPreferredName()).resolves.toEqual({
      ok: true,
      preferredName: 'Qiwen'
    })
    expect(resolveAccountContextMock).toHaveBeenCalled()
  })

  it('UPDATE 失败不写缓存；成功写回信封', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    updateAccountPreferredNameMock.mockRejectedValueOnce(new Error('network'))

    await expect(handleUpdatePreferredName({ preferredName: 'New' })).resolves.toEqual({
      ok: false,
      errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
      error: 'network'
    })
    expect(setPreferredNameSnapshotMock).not.toHaveBeenCalled()

    updateAccountPreferredNameMock.mockResolvedValueOnce('New')
    await expect(handleUpdatePreferredName({ preferredName: 'New' })).resolves.toEqual({
      ok: true,
      preferredName: 'New'
    })
    expect(setPreferredNameSnapshotMock).toHaveBeenCalledWith('New')
  })

  it('空白清空称呼', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    updateAccountPreferredNameMock.mockResolvedValue('')

    await expect(handleUpdatePreferredName({ preferredName: '   ' })).resolves.toEqual({
      ok: true,
      preferredName: ''
    })
    expect(setPreferredNameSnapshotMock).toHaveBeenCalledWith('')
  })

  it('在途换号后代际失效 → 回落本机信封、不抛给 UI', async () => {
    getDeviceSessionMock.mockResolvedValue(device)
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_token')
    let rejectRemote!: (error: Error) => void
    resolveAccountContextMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectRemote = reject
        })
    )
    getPreferredNameSnapshotMock.mockResolvedValue('CachedName')

    const pending = handleGetPreferredName({ refresh: true })
    await vi.waitFor(() => {
      expect(typeof rejectRemote).toBe('function')
    })
    bumpSessionEpoch('account_switch')
    rejectRemote(new Error('session_generation_invalidated'))
    // 与订阅路径对齐：代际失效 → ok false
    await expect(pending).resolves.toEqual({
      ok: false,
      errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
      error: 'session_generation_invalidated'
    })
    expect(setPreferredNameSnapshotMock).not.toHaveBeenCalled()
  })
})
