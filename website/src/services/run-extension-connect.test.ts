import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getSessionMock, mintAndHandoffMock, primeMock, clearPendingMock, probeMock } = vi.hoisted(
  () => ({
    getSessionMock: vi.fn(),
    mintAndHandoffMock: vi.fn(),
    primeMock: vi.fn(),
    clearPendingMock: vi.fn(),
    probeMock: vi.fn()
  })
)

vi.mock('./auth', () => ({
  getSession: getSessionMock
}))

vi.mock('./extension-auth-handoff', () => ({
  clearExtensionConnectParams: clearPendingMock,
  extractProfileFromUserMetadata: () => ({}),
  registerAndHandoffDeviceToExtension: mintAndHandoffMock,
  primeExtensionConnectPending: primeMock,
  probeExtensionAuthStatus: probeMock
}))

import {
  resetExtensionConnectInFlightForTests,
  runExtensionConnectFromWebsite
} from './run-extension-connect'

const USER_ID = '11111111-1111-4111-8111-111111111111'

function stubSession(userId = USER_ID): void {
  getSessionMock.mockResolvedValue({
    access_token: 'at',
    user: { id: userId, email: 'a@b.com' }
  })
}

/** ifAvailable 互斥 stub：持锁中第二路立刻 null；可另开等待队列模拟后到 Tab 等锁。 */
function stubLocksIfAvailableWithWaiters(): {
  request: ReturnType<typeof vi.fn>
  releaseFirst: () => void
  firstGate: Promise<void>
} {
  let held = false
  const waiters: Array<() => void> = []
  let releaseFirst!: () => void
  const firstGate = new Promise<void>(resolve => {
    releaseFirst = resolve
  })
  const request = vi.fn(
    async (
      _name: string,
      options: { ifAvailable?: boolean } | undefined,
      callback: (lock: { name: string } | null) => Promise<unknown>
    ) => {
      const ifAvailable = Boolean(options && options.ifAvailable)
      if (ifAvailable && held) {
        return callback(null)
      }
      if (!ifAvailable && held) {
        await new Promise<void>(resolve => {
          waiters.push(resolve)
        })
      }
      held = true
      try {
        return await callback({ name: 'yiveno-extension-connect' })
      } finally {
        held = false
        const next = waiters.shift()
        if (next) next()
      }
    }
  )
  vi.stubGlobal('navigator', { locks: { request } })
  return { request, releaseFirst, firstGate }
}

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
    stubSession()
    mintAndHandoffMock.mockResolvedValue({ status: 'ok' })
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('ok')
    expect(primeMock).toHaveBeenCalledWith('ext-id-1')
    expect(mintAndHandoffMock).toHaveBeenCalledWith(
      expect.objectContaining({
        websiteAccessToken: 'at',
        userId: USER_ID,
        connectNonce: expect.any(String)
      })
    )
  })

  it('扩展已是其它账号 → account_mismatch（不清官网会话）', async () => {
    stubSession()
    mintAndHandoffMock.mockResolvedValue({ status: 'account_mismatch' })
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('account_mismatch')
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('device_token_rejected → 透传专属状态', async () => {
    stubSession()
    mintAndHandoffMock.mockResolvedValue({
      status: 'failed',
      error: 'device_token_rejected'
    })
    const status = await runExtensionConnectFromWebsite('ext-id-1')
    expect(status).toBe('device_token_rejected')
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('多 Tab：同账号已连接（锁 busy 后 STATUS_PROBE）→ ok，不误报失败', async () => {
    const { releaseFirst, firstGate } = stubLocksIfAvailableWithWaiters()
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })
    probeMock.mockResolvedValue({ kind: 'same_account', userId: USER_ID })

    const first = runExtensionConnectFromWebsite('ext-a')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const secondPromise = runExtensionConnectFromWebsite('ext-b')
    // 后到 Tab 等先到放锁；放锁后 probe 同账号 → ok
    releaseFirst()
    expect(await first).toBe('ok')
    expect(await secondPromise).toBe('ok')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
    expect(probeMock).toHaveBeenCalledWith('ext-b', USER_ID)
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('多 Tab：busy 后 probe 异账号 → account_mismatch（不得合成成功）', async () => {
    const { releaseFirst, firstGate } = stubLocksIfAvailableWithWaiters()
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })
    probeMock.mockResolvedValue({ kind: 'other_account', userId: 'other-user' })

    const first = runExtensionConnectFromWebsite('ext-a')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const secondPromise = runExtensionConnectFromWebsite('ext-b')
    releaseFirst()
    expect(await first).toBe('ok')
    expect(await secondPromise).toBe('account_mismatch')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
  })

  it('多 Tab：busy 后真失败（unreachable）→ failed，不得吞错', async () => {
    const { releaseFirst, firstGate } = stubLocksIfAvailableWithWaiters()
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'failed', error: 'handoff_failed' }
    })
    probeMock.mockResolvedValue({ kind: 'unreachable' })

    const first = runExtensionConnectFromWebsite('ext-a')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const secondPromise = runExtensionConnectFromWebsite('ext-b')
    releaseFirst()
    expect(await first).toBe('failed')
    expect(await secondPromise).toBe('failed')
  })

  it('多 Tab：旧 probe 无 userId（signed_out）→ failed，不误判成功', async () => {
    const { releaseFirst, firstGate } = stubLocksIfAvailableWithWaiters()
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })
    // 旧扩展 / 无账号字段：probe 解析为 signed_out
    probeMock.mockResolvedValue({ kind: 'signed_out' })

    const first = runExtensionConnectFromWebsite('ext-a')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const secondPromise = runExtensionConnectFromWebsite('ext-b')
    releaseFirst()
    expect(await first).toBe('ok')
    expect(await secondPromise).toBe('failed')
  })

  it('P0-20：无 locks 时并发第二路等先到结束后 probe；device-register 只调一次', async () => {
    let releaseFirst!: () => void
    const firstGate = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })
    probeMock.mockResolvedValue({ kind: 'same_account', userId: USER_ID })

    const first = runExtensionConnectFromWebsite('ext-id-1')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const secondPromise = runExtensionConnectFromWebsite('ext-id-2')
    releaseFirst()
    expect(await first).toBe('ok')
    expect(await secondPromise).toBe('ok')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
    expect(probeMock).toHaveBeenCalled()
  })

  it('P0-20：navigator.locks ifAvailable 互斥，第二路不二次 register', async () => {
    const { request, releaseFirst, firstGate } = stubLocksIfAvailableWithWaiters()
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await firstGate
      return { status: 'ok' }
    })
    probeMock.mockResolvedValue({ kind: 'same_account', userId: USER_ID })

    const first = runExtensionConnectFromWebsite('ext-a')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const secondPromise = runExtensionConnectFromWebsite('ext-b')
    releaseFirst()
    expect(await first).toBe('ok')
    expect(await secondPromise).toBe('ok')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalled()
  })

  it('P0：异常 → failed 且清 pending 不冒泡', async () => {
    getSessionMock.mockRejectedValue(new Error('session_boom'))
    await expect(runExtensionConnectFromWebsite('ext-id-1')).resolves.toBe('failed')
    expect(clearPendingMock).toHaveBeenCalled()
  })

  it('P0：AuthCallback / LoginForm 两入口经锁互斥且后到可同账号成功', async () => {
    const { releaseFirst: releaseAuthCallback, firstGate: authCallbackGate } =
      stubLocksIfAvailableWithWaiters()
    stubSession()
    mintAndHandoffMock.mockImplementation(async () => {
      await authCallbackGate
      return { status: 'ok' }
    })
    probeMock.mockResolvedValue({ kind: 'same_account', userId: USER_ID })

    const fromAuthCallback = runExtensionConnectFromWebsite('ext-from-auth-callback')
    await vi.waitFor(() => expect(mintAndHandoffMock).toHaveBeenCalledTimes(1))
    const fromLoginFormPromise = runExtensionConnectFromWebsite('ext-from-login-form')
    releaseAuthCallback()
    expect(await fromAuthCallback).toBe('ok')
    expect(await fromLoginFormPromise).toBe('ok')
    expect(mintAndHandoffMock).toHaveBeenCalledTimes(1)
  })
})
