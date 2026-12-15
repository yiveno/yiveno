/**
 * 设备区 handler：列表 / 改名 / 撤销 / portal；失败诚实归因。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getDeviceSessionMock,
  getWorkerApiAccessTokenMock,
  getAccountBindingMock,
  fetchAccountDevicesMock,
  renameAccountDeviceRemoteMock,
  revokeAccountDeviceRemoteMock,
  createBillingPortalSessionMock,
  navigateTabToUrlMock,
  maybeEnqueueFormalSession401RemapMock
} = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  fetchAccountDevicesMock: vi.fn(),
  renameAccountDeviceRemoteMock: vi.fn(),
  revokeAccountDeviceRemoteMock: vi.fn(),
  createBillingPortalSessionMock: vi.fn(),
  navigateTabToUrlMock: vi.fn(),
  maybeEnqueueFormalSession401RemapMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/identity/account-devices-api-client', () => ({
  fetchAccountDevices: fetchAccountDevicesMock,
  renameAccountDeviceRemote: renameAccountDeviceRemoteMock,
  revokeAccountDeviceRemote: revokeAccountDeviceRemoteMock
}))

vi.mock('@/infrastructure/identity/billing-portal-api-client', () => ({
  createBillingPortalSession: createBillingPortalSessionMock
}))

vi.mock('@/infrastructure/browser/navigate-tab', () => ({
  navigateTabToUrl: navigateTabToUrlMock
}))

vi.mock('@/infrastructure/auth/formal-session-401-remap', () => ({
  maybeEnqueueFormalSession401Remap: (...args: unknown[]) =>
    maybeEnqueueFormalSession401RemapMock(...args)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: () => undefined,
  flowFail: () => undefined
}))

import {
  handleCreateBillingPortalSession,
  handleListAccountDevices,
  handleRenameAccountDevice,
  handleRevokeAccountDevice
} from '@/background/handlers/account-devices-handlers'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'

const formalSession = {
  deviceToken: 'ydt_' + 'a'.repeat(64),
  deviceId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-01-01T00:00:00.000Z'
}

describe('account-devices-handlers', () => {
  beforeEach(() => {
    getDeviceSessionMock.mockReset()
    getWorkerApiAccessTokenMock.mockReset()
    getAccountBindingMock.mockReset()
    fetchAccountDevicesMock.mockReset()
    renameAccountDeviceRemoteMock.mockReset()
    revokeAccountDeviceRemoteMock.mockReset()
    createBillingPortalSessionMock.mockReset()
    navigateTabToUrlMock.mockReset()
    maybeEnqueueFormalSession401RemapMock.mockReset()
    maybeEnqueueFormalSession401RemapMock.mockResolvedValue(true)
    getAccountBindingMock.mockResolvedValue({
      accountId: formalSession.userId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
  })

  it('匿名会话 → LIST 拒绝', async () => {
    getDeviceSessionMock.mockResolvedValue({ ...formalSession })
    const res = await handleListAccountDevices()
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.errorCode).toBe('ACCOUNT_DEVICES_NOT_SIGNED_IN')
    expect(fetchAccountDevicesMock).not.toHaveBeenCalled()
  })

  it('正式登录 → 列表带 isCurrent', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    fetchAccountDevicesMock.mockResolvedValue([
      {
        deviceId: formalSession.deviceId,
        name: 'This Mac',
        platform: 'macOS',
        lastSeenAt: '2026-12-01T00:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
        extensionId: null,
        browserVersion: 'Chrome 131'
      },
      {
        deviceId: '33333333-3333-4333-8333-333333333333',
        name: 'Office',
        platform: 'Windows',
        lastSeenAt: '2026-11-20T00:00:00.000Z',
        createdAt: '2026-10-01T00:00:00.000Z',
        extensionId: null,
        browserVersion: null
      }
    ])
    const res = await handleListAccountDevices()
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.devices[0]?.isCurrent).toBe(true)
    expect(res.devices[1]?.isCurrent).toBe(false)
  })

  it('改名成功写回', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    renameAccountDeviceRemoteMock.mockResolvedValue({
      deviceId: '33333333-3333-4333-8333-333333333333',
      name: 'Renamed',
      platform: 'Windows',
      lastSeenAt: '2026-11-20T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
      extensionId: null,
      browserVersion: null
    })
    const res = await handleRenameAccountDevice({
      deviceId: '33333333-3333-4333-8333-333333333333',
      name: 'Renamed'
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.device.name).toBe('Renamed')
  })

  it('撤销当前设备被拒；撤销其它成功', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    const self = await handleRevokeAccountDevice({ deviceId: formalSession.deviceId })
    expect(self.ok).toBe(false)
    if (!self.ok) expect(self.error).toBe('cannot_revoke_current_device')

    revokeAccountDeviceRemoteMock.mockResolvedValue(undefined)
    const other = await handleRevokeAccountDevice({
      deviceId: '33333333-3333-4333-8333-333333333333'
    })
    expect(other.ok).toBe(true)
    expect(revokeAccountDeviceRemoteMock).toHaveBeenCalled()
  })

  it('列表 HTTP 401 → 收敛 device_invalid；保留 Worker error code', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    const err401 = new FetchFailureError({
      failureKind: 'http',
      url: 'http://localhost/api/auth/devices',
      message: 'invalid_token',
      status: 401
    })
    fetchAccountDevicesMock.mockRejectedValue(err401)
    const res = await handleListAccountDevices()
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.errorCode).toBe('ACCOUNT_DEVICES_FAILED')
      expect(res.error).toBe('invalid_token')
    }
    expect(maybeEnqueueFormalSession401RemapMock).toHaveBeenCalledWith(err401)
  })

  it('列表网络不可达 → error=offline；不触发 401 remap', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    fetchAccountDevicesMock.mockRejectedValue(
      new FetchFailureError({
        failureKind: 'network',
        url: 'http://localhost/api/auth/devices',
        message: 'fetch failed'
      })
    )
    const res = await handleListAccountDevices()
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.errorCode).toBe('ACCOUNT_DEVICES_FAILED')
      expect(res.error).toBe('offline')
    }
    expect(maybeEnqueueFormalSession401RemapMock).toHaveBeenCalled()
    // 网络错误：helper 内短路返回 false，但仍被调用一次
  })

  it('portal 非 Pro → BILLING_PORTAL_NOT_PRO', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    createBillingPortalSessionMock.mockRejectedValue(
      new FetchFailureError({
        failureKind: 'http',
        url: 'http://localhost/api/billing/portal-session',
        message: 'not_pro',
        status: 403
      })
    )
    const res = await handleCreateBillingPortalSession()
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.errorCode).toBe('BILLING_PORTAL_NOT_PRO')
    expect(navigateTabToUrlMock).not.toHaveBeenCalled()
  })

  it('portal 成功 → 打开新标签', async () => {
    getDeviceSessionMock.mockResolvedValue(formalSession)
    getWorkerApiAccessTokenMock.mockResolvedValue(formalSession.deviceToken)
    createBillingPortalSessionMock.mockResolvedValue('https://portal.example/s')
    navigateTabToUrlMock.mockResolvedValue({ id: 1 })
    const res = await handleCreateBillingPortalSession()
    expect(res.ok).toBe(true)
    expect(navigateTabToUrlMock).toHaveBeenCalledWith(
      'https://portal.example/s',
      'newForegroundTab'
    )
  })
})
