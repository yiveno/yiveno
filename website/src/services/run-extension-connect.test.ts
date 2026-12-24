import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getSessionMock, mintAndHandoffMock, primeMock, clearPendingMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  mintAndHandoffMock: vi.fn(),
  primeMock: vi.fn(),
  clearPendingMock: vi.fn()
}))

vi.mock('./auth', () => ({
  getSession: getSessionMock
}))

vi.mock('./extension-auth-handoff', () => ({
  clearExtensionConnectParams: clearPendingMock,
  extractProfileFromUserMetadata: () => ({}),
  registerAndHandoffDeviceToExtension: mintAndHandoffMock,
  primeExtensionConnectPending: primeMock
}))

import {
  resetExtensionConnectInFlightForTests,
  runExtensionConnectFromWebsite
} from './run-extension-connect'

describe('runExtensionConnectFromWebsite', () => {
  beforeEach(() => {
    resetExtensionConnectInFlightForTests()
    // 无 locks：走单 Tab connectInFlight 回退
    vi.stubGlobal('navigator', {})
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    resetExtensionConnectInFlightForTests()
  })

  it('无 session → no_session + 清 pending', async () => {
    getSessionMock.mockResolvedValue(null)
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('no_session')
    expect(clearPendingMock).toHaveBeenCalled()
    expect(mintAndHandoffMock).not.toHaveBeenCalled()
  })

  it('device handoff ok → ok；透传 connectNonce', async () => {
    getSessionMock.mockResolvedValue({
      access_token: 'at',
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'a@b.com' }
    })
    mintAndHandoffMock.mockResolvedValue({ status: 'ok' })
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('ok')
    expect(primeMock).toHaveBeenCalledWith('ext-id-1')
    expect(mintAndHandoffMock).toHaveBeenCalledWith(
      expect.objectContaining({
        websiteAccessToken: 'at',
        userId: '11111111-1111-4111-8111-111111111111',
        connectNonce: expect.any(String)
      })
    )
  })

  it('扩展已是其它账号 → account_mismatch（不清官网会话）', async () => {
    getSessionMock.mockResolvedValue({
      access_token: 'at',
      user: { id: '11111111-1111-4111-8111-111111111111' }
    })
    mintAndHandoffMock.mockResolvedValue({ status: 'account_mismatch' })
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('account_mismatch')
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('device_token_rejected → 透传专属状态', async () => {
    getSessionMock.mockResolvedValue({
      access_token: 'at',
      user: { id: '11111111-1111-4111-8111-111111111111' }
    })
    mintAndHandoffMock.mockResolvedValue({
      status: 'failed',
      error: 'device_token_rejected'
    })
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('device_token_rejected')
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('P0-20：无 locks 时并发第二路 busy，device-register 只调一次', async () => {
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    getSessionMock.mockResolvedValue({
      access_token: 'at',
      user: { id: '11111111-1111-4111-8111-111111111111' }
    })
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })

    const first = runExtensionConnectFromWebsite('ext-id-1')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const second = await runExtensionConnectFromWebsite('ext-id-2')
    expect(second).toBe('busy')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)

    releaseFirst()
    expect(await first).toBe('ok')
  })

  it('P0-20：navigator.locks ifAvailable 互斥，第二路 busy', async () => {
    let held = false
    const request = vi.fn(
      async (
        _name: string,
        options: { ifAvailable?: boolean },
        callback: (lock: { name: string } | null) => Promise<unknown>
      ) => {
        if (options.ifAvailable && held) {
          return callback(null)
        }
        held = true
        try {
          return await callback({ name: 'yiveno-extension-connect' })
        } finally {
          held = false
        }
      }
    )
    vi.stubGlobal('navigator', { locks: { request } })

    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    getSessionMock.mockResolvedValue({
      access_token: 'at',
      user: { id: '11111111-1111-4111-8111-111111111111' }
    })
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })

    const first = runExtensionConnectFromWebsite('ext-a')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const second = await runExtensionConnectFromWebsite('ext-b')
    expect(second).toBe('busy')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
    releaseFirst()
    expect(await first).toBe('ok')
    expect(request).toHaveBeenCalled()
  })

  it('P0：异常 → failed 且清 pending 不冒泡', async () => {
    getSessionMock.mockRejectedValue(new Error('session_boom'))
    await expect(runExtensionConnectFromWebsite('ext-id-1')).resolves.toBe('failed')
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('P0：AuthCallback / LoginForm 两入口经锁互斥', async () => {
    let held = false
    const request = vi.fn(
      async (
        _name: string,
        options: { ifAvailable?: boolean },
        callback: (lock: { name: string } | null) => Promise<unknown>
      ) => {
        if (options.ifAvailable && held) {
          return callback(null)
        }
        held = true
        try {
          return await callback({ name: 'yiveno-extension-connect' })
        } finally {
          held = false
        }
      }
    )
    vi.stubGlobal('navigator', { locks: { request } })

    let releaseAuthCallback!: () => void
    const authCallbackGate = new Promise<void>(resolve => {
      releaseAuthCallback = resolve
    })
    getSessionMock.mockResolvedValue({
      access_token: 'at',
      user: { id: '11111111-1111-4111-8111-111111111111' }
    })
    mintAndHandoffMock.mockImplementation(async () => {
      await authCallbackGate
      return { status: 'ok' }
    })

    // 模拟 AuthCallback 与 LoginForm 同刻接通
    const fromAuthCallback = runExtensionConnectFromWebsite('ext-from-auth-callback')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const fromLoginForm = await runExtensionConnectFromWebsite('ext-from-login-form')
    expect(fromLoginForm).toBe('busy')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
    releaseAuthCallback()
    expect(await fromAuthCallback).toBe('ok')
  })
})
