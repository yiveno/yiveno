import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  consumeFromExtensionSignInArrival,
  probeExtensionAuthStatus,
  registerAndHandoffDeviceToExtension,
  rememberFromExtensionSignInArrival
} from './extension-auth-handoff'
import * as registerDevice from './register-device-from-website'

/** Map stub：website vitest 默认 node 无 sessionStorage */
function createStubStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    key() {
      return null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    }
  }
}

describe('from-extension sign-in arrival mark', () => {
  it('round-trip：remember → consume 一次有效，再 consume 为 null', () => {
    const storage = createStubStorage()
    rememberFromExtensionSignInArrival('Yiveno', storage)
    const now = Date.now()
    expect(consumeFromExtensionSignInArrival(now, storage)).toBe('Yiveno')
    expect(consumeFromExtensionSignInArrival(now, storage)).toBeNull()
  })

  it('过期：超过 10 秒 → null', () => {
    const storage = createStubStorage()
    rememberFromExtensionSignInArrival('Yiveno', storage)
    expect(consumeFromExtensionSignInArrival(Date.now() + 11_000, storage)).toBeNull()
  })

  it('损坏：非 JSON → null 且标记已删', () => {
    const storage = createStubStorage()
    storage.setItem('yiveno_from_extension_signed_in', 'not-json')
    expect(consumeFromExtensionSignInArrival(Date.now(), storage)).toBeNull()
    expect(storage.getItem('yiveno_from_extension_signed_in')).toBeNull()
  })

  it('缺失：空 storage → null', () => {
    const storage = createStubStorage()
    expect(consumeFromExtensionSignInArrival(Date.now(), storage)).toBeNull()
  })
})

describe('AN5：probeExtensionAuthStatus 匿名豁免', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubSendMessage(response: unknown): void {
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (
          _extensionId: string,
          _message: unknown,
          responseCallback?: (response: unknown) => void
        ) => {
          responseCallback?.(response)
        }
      }
    })
    vi.stubGlobal('window', {
      setTimeout: (_fn: () => void) => {
        // 探测路径不依赖超时回调；返回假 timer id
        return 1 as unknown as ReturnType<typeof setTimeout>
      },
      clearTimeout: () => undefined
    })
  }

  it('扩展匿名占位 → anonymous_placeholder', async () => {
    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'A',
      isAnonymous: true
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'anonymous_placeholder',
      userId: 'A'
    })
  })

  it('扩展真实其它账号（含缺 isAnonymous）→ other_account', async () => {
    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'A',
      isAnonymous: false
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'other_account',
      userId: 'A'
    })

    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'A'
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'other_account',
      userId: 'A'
    })
  })

  it('同账号 → same_account', async () => {
    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'same',
      isAnonymous: false
    })
    await expect(probeExtensionAuthStatus('ext-id', 'same')).resolves.toEqual({
      kind: 'same_account',
      userId: 'same'
    })
  })

  it('有会话分支带回合法 deviceId；signed_out 不带；非法长度丢弃', async () => {
    const deviceId = '33333333-3333-4333-8333-333333333333'
    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'same',
      isAnonymous: false,
      deviceId
    })
    await expect(probeExtensionAuthStatus('ext-id', 'same')).resolves.toEqual({
      kind: 'same_account',
      userId: 'same',
      deviceId
    })

    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'A',
      isAnonymous: true,
      deviceId: `  ${deviceId}  `
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'anonymous_placeholder',
      userId: 'A',
      deviceId
    })

    stubSendMessage({
      ok: true,
      signedIn: true,
      userId: 'A',
      isAnonymous: false,
      deviceId: 'x'.repeat(65)
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'other_account',
      userId: 'A'
    })

    stubSendMessage({
      ok: true,
      signedIn: false,
      deviceId
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'signed_out'
    })
  })

  it('解析合法 apiBaseUrl / installId；拒绝非法基址', async () => {
    stubSendMessage({
      ok: true,
      signedIn: false,
      apiBaseUrl: 'http://localhost:8787/',
      installId: '11111111-1111-4111-8111-111111111111'
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'signed_out',
      apiBaseUrl: 'http://localhost:8787',
      installId: '11111111-1111-4111-8111-111111111111'
    })

    stubSendMessage({
      ok: true,
      signedIn: false,
      apiBaseUrl: 'http://evil.example/api',
      installId: ''
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'signed_out'
    })

    stubSendMessage({
      ok: true,
      signedIn: false,
      apiBaseUrl: 'not a url',
      installId: 'x'.repeat(65)
    })
    await expect(probeExtensionAuthStatus('ext-id', 'B')).resolves.toEqual({
      kind: 'signed_out'
    })
  })
})

describe('registerAndHandoffDeviceToExtension：按扩展基址注册 + token 拒绝', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function stubChromeResponses(responses: unknown[]): void {
    let call = 0
    const session = createStubStorage()
    const local = createStubStorage()
    session.setItem('yiveno_connect_extension', '1')
    session.setItem('yiveno_connect_extension_id', 'ext-id')
    vi.stubGlobal('sessionStorage', session)
    vi.stubGlobal('localStorage', local)
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (
          _extensionId: string,
          _message: unknown,
          responseCallback?: (response: unknown) => void
        ) => {
          const next = responses[Math.min(call, responses.length - 1)]
          call += 1
          responseCallback?.(next)
        }
      }
    })
    vi.stubGlobal('window', {
      // 仅立刻跑 handoff 400ms 重试；勿触发 sendMessage 的 8s 超时回调
      setTimeout: (fn: () => void, ms?: number) => {
        if (ms === 400) {
          fn()
        }
        return 1 as unknown as ReturnType<typeof setTimeout>
      },
      clearTimeout: () => undefined
    })
  }

  it('用 probed 基址发 register 且 body 带 installId；handoff device_token_rejected 时回滚', async () => {
    const probeResponse = {
      ok: true,
      signedIn: true,
      userId: 'anon',
      isAnonymous: true,
      apiBaseUrl: 'http://127.0.0.1:8787',
      installId: '11111111-1111-4111-8111-111111111111'
    }
    stubChromeResponses([
      probeResponse,
      // wake probe
      probeResponse,
      // handoff
      { ok: false, error: 'device_token_rejected' }
    ])

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            deviceToken: 'ydt_' + 'a'.repeat(64),
            deviceId: '33333333-3333-4333-8333-333333333333',
            userId: '22222222-2222-4222-8222-222222222222',
            email: null,
            displayName: null,
            avatarUrl: null,
            isAnonymous: false,
            uninstallRevokeToken: null
          }
        }),
        { status: 200 }
      )
    )
    vi.stubGlobal('fetch', fetchMock)
    const rollbackSpy = vi
      .spyOn(registerDevice, 'rollbackIssuedDeviceToken')
      .mockResolvedValue(true)

    const result = await registerAndHandoffDeviceToExtension({
      websiteAccessToken: 'website-at',
      userId: '22222222-2222-4222-8222-222222222222'
    })

    expect(result).toEqual({ status: 'failed', error: 'device_token_rejected' })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8787/api/auth/device-register',
      expect.objectContaining({ method: 'POST' })
    )
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))
    expect(body.installId).toBe('11111111-1111-4111-8111-111111111111')
    expect(rollbackSpy).toHaveBeenCalledWith('ydt_' + 'a'.repeat(64), 'http://127.0.0.1:8787')
  })

  it('两次 unreachable → registerDeviceFromWebsite 零调用且返回 failed', async () => {
    stubChromeResponses([null, null])
    const registerSpy = vi.spyOn(registerDevice, 'registerDeviceFromWebsite')
    const result = await registerAndHandoffDeviceToExtension({
      websiteAccessToken: 'website-at',
      userId: '22222222-2222-4222-8222-222222222222'
    })
    expect(result).toEqual({ status: 'failed', error: 'extension_unreachable' })
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('首次 unreachable、二次 signed_out 带 installId → 正常注册并透传', async () => {
    stubChromeResponses([
      null,
      {
        ok: true,
        signedIn: false,
        apiBaseUrl: 'http://127.0.0.1:8787',
        installId: '11111111-1111-4111-8111-111111111111'
      },
      // wake probe for handoff
      {
        ok: true,
        signedIn: false,
        apiBaseUrl: 'http://127.0.0.1:8787',
        installId: '11111111-1111-4111-8111-111111111111'
      },
      // handoff ok
      { ok: true }
    ])

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            deviceToken: 'ydt_' + 'a'.repeat(64),
            deviceId: '33333333-3333-4333-8333-333333333333',
            userId: '22222222-2222-4222-8222-222222222222',
            email: null,
            displayName: null,
            avatarUrl: null,
            isAnonymous: false,
            uninstallRevokeToken: null
          }
        }),
        { status: 200 }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await registerAndHandoffDeviceToExtension({
      websiteAccessToken: 'website-at',
      userId: '22222222-2222-4222-8222-222222222222'
    })
    expect(result).toEqual({ status: 'ok' })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8787/api/auth/device-register',
      expect.objectContaining({ method: 'POST' })
    )
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))
    expect(body.installId).toBe('11111111-1111-4111-8111-111111111111')
  })
})
