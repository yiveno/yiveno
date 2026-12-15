/**
 * 正式会话 401 → device_invalid 入队；非 401 / 无会话不入队。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const enqueueDeviceInvalidRemapMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/auth/device-invalid-remap', () => ({
  enqueueDeviceInvalidRemap: (...args: unknown[]) => enqueueDeviceInvalidRemapMock(...args)
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: () => getDeviceSessionMock()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: () => getAccountBindingMock()
}))

import { maybeEnqueueFormalSession401Remap } from '@/infrastructure/auth/formal-session-401-remap'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'

describe('maybeEnqueueFormalSession401Remap', () => {
  beforeEach(() => {
    enqueueDeviceInvalidRemapMock.mockReset()
    getDeviceSessionMock.mockReset()
    getAccountBindingMock.mockReset()
    enqueueDeviceInvalidRemapMock.mockResolvedValue({
      aborted: false,
      flushOk: true,
      detail: 'ok'
    })
  })

  it('HTTP 401 + 正式会话 → 入队 remap', async () => {
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_x',
      deviceId: 'd1',
      userId: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    getAccountBindingMock.mockResolvedValue({
      accountId: 'u1',
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    const err = new FetchFailureError({
      failureKind: 'http',
      url: 'http://localhost/x',
      message: 'invalid_token',
      status: 401
    })
    await expect(maybeEnqueueFormalSession401Remap(err)).resolves.toBe(true)
    expect(enqueueDeviceInvalidRemapMock).toHaveBeenCalledWith({
      deviceSession: expect.objectContaining({ deviceToken: 'ydt_x' }),
      accountId: 'u1',
      reason: 'invalid_token'
    })
  })

  it('网络错误 → 不入队', async () => {
    const err = new FetchFailureError({
      failureKind: 'network',
      url: 'http://localhost/x',
      message: 'fetch failed'
    })
    await expect(maybeEnqueueFormalSession401Remap(err)).resolves.toBe(false)
    expect(enqueueDeviceInvalidRemapMock).not.toHaveBeenCalled()
  })

  it('403 → 不入队（权益校准不踢登录）', async () => {
    const err = new FetchFailureError({
      failureKind: 'http',
      url: 'http://localhost/x',
      message: 'forbidden',
      status: 403
    })
    await expect(maybeEnqueueFormalSession401Remap(err)).resolves.toBe(false)
    expect(enqueueDeviceInvalidRemapMock).not.toHaveBeenCalled()
  })
})
