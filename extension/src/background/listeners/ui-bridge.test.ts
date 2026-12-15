import { beforeEach, describe, expect, it, vi } from 'vitest'

const getAccountBindingMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: vi.fn(async () => null),
  setDeviceSession: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

import {
  applyUiBridgeEnvelopeForTests,
  getUiBridgePortCountForTests,
  registerUiBridgeListener,
  resetUiBridgeListenerForTests
} from '@/background/listeners/ui-bridge'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import {
  WEBSITE_AUTH_UI_SESSION_KEY,
  wrapUiBridgeMessage
} from '@/core/identity/ui-bridge-messages'
import { resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  getDeviceSession,
  setDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { readWebsiteAuthUiState } from '@/infrastructure/auth/website-auth-ui-storage'

type StorageMap = Record<string, unknown>

function createChromeMock(initialSession: StorageMap = {}) {
  const sessionStore: StorageMap = { ...initialSession }
  const localStore: StorageMap = {}
  const onConnectExternal = { addListener: vi.fn() }
  const onChanged = { addListener: vi.fn() }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys]
          return Object.fromEntries(list.map(k => [k, localStore[k]]))
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(localStore, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete localStore[key]
          }
        })
      },
      session: {
        get: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys]
          return Object.fromEntries(list.map(k => [k, sessionStore[k]]))
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(sessionStore, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete sessionStore[key]
          }
        })
      },
      onChanged
    },
    runtime: {
      onConnectExternal
    },
    sessionStore
  }
}

const USER_ID = '11111111-1111-4111-8111-111111111111'

function createBridgePort(postMessage = vi.fn()) {
  let onDisconnect: (() => void) | undefined
  const port = {
    name: 'yiveno-ui-bridge',
    sender: { url: 'http://localhost:3001/account' },
    onMessage: {
      addListener: vi.fn()
    },
    onDisconnect: {
      addListener: (fn: () => void) => {
        onDisconnect = fn
      }
    },
    postMessage
  }
  return {
    port: port as unknown as chrome.runtime.Port,
    getOnDisconnect: () => onDisconnect
  }
}

function getConnectHandler() {
  const chromeMock = chrome as unknown as {
    runtime: { onConnectExternal: { addListener: ReturnType<typeof vi.fn> } }
  }
  return chromeMock.runtime.onConnectExternal.addListener.mock.calls[0]?.[0] as
    ((port: chrome.runtime.Port) => void | Promise<void>) | undefined
}

function getStorageChangedHandler() {
  const chromeMock = chrome as unknown as {
    storage: { onChanged: { addListener: ReturnType<typeof vi.fn> } }
  }
  return chromeMock.storage.onChanged.addListener.mock.calls[0]?.[0] as
    ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
}

function findAuthChangedPayload(postMessage: ReturnType<typeof vi.fn>) {
  const call = postMessage.mock.calls
    .map(args => args[0] as { msg?: { type?: string; payload?: unknown } })
    .find(envelope => envelope?.msg?.type === 'extension_auth_changed')
  return call?.msg?.payload as
    { signedIn: boolean; userId?: string; displayName?: string; avatarUrl?: string } | undefined
}

describe('ui bridge listener', () => {
  beforeEach(() => {
    resetUiBridgeListenerForTests()
    resetSessionEpochForTests()
    getAccountBindingMock.mockReset()
    getAccountBindingMock.mockResolvedValue(null)
    vi.mocked(getDeviceSession).mockReset()
    vi.mocked(setDeviceSession).mockReset()
    vi.mocked(getDeviceSession).mockResolvedValue(null)
    vi.stubGlobal('chrome', createChromeMock())
  })

  it('register 幂等挂上 onConnectExternal', () => {
    registerUiBridgeListener()
    registerUiBridgeListener()
    expect(chrome.runtime.onConnectExternal.addListener).toHaveBeenCalledTimes(1)
    expect(getUiBridgePortCountForTests()).toBe(0)
  })

  it('Port disconnect 时读取 lastError，避免 Unchecked runtime.lastError', async () => {
    let lastError: { message: string } | undefined = {
      message:
        'The page keeping the extension port is moved into back/forward cache, so the message channel is closed.'
    }
    const chromeMock = createChromeMock()
    Object.defineProperty(chromeMock.runtime, 'lastError', {
      configurable: true,
      get: () => lastError
    })
    vi.stubGlobal('chrome', chromeMock)

    registerUiBridgeListener()
    const connectHandler = getConnectHandler()
    expect(connectHandler).toBeTypeOf('function')

    const { port, getOnDisconnect } = createBridgePort()
    await Promise.resolve(connectHandler?.(port))
    expect(getUiBridgePortCountForTests()).toBe(1)
    getOnDisconnect()?.()
    lastError = undefined
    expect(getUiBridgePortCountForTests()).toBe(0)
  })

  it('device session 非匿名 → Port 初始广播 signedIn:true 带 userId', async () => {
    vi.mocked(getDeviceSession).mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(32),
      deviceId: '22222222-2222-4222-8222-222222222222',
      userId: USER_ID,
      displayName: 'Ada',
      avatarUrl: 'https://example.com/a.png',
      createdAt: '2026-03-01T00:00:00.000Z'
    })
    registerUiBridgeListener()
    const postMessage = vi.fn()
    const { port } = createBridgePort(postMessage)
    await Promise.resolve(getConnectHandler()?.(port))
    await vi.waitFor(() => {
      expect(findAuthChangedPayload(postMessage)).toEqual({
        signedIn: true,
        userId: USER_ID,
        displayName: 'Ada',
        avatarUrl: 'https://example.com/a.png'
      })
    })
  })

  it('有 device session（无展示字段）→ Port 广播 signedIn:true + userId', async () => {
    vi.mocked(getDeviceSession).mockResolvedValue({
      deviceToken: 'ydt_' + 'b'.repeat(32),
      deviceId: '22222222-2222-4222-8222-222222222222',
      userId: USER_ID,
      createdAt: '2026-03-01T00:00:00.000Z'
    })
    registerUiBridgeListener()
    const postMessage = vi.fn()
    const { port } = createBridgePort(postMessage)
    await Promise.resolve(getConnectHandler()?.(port))
    await vi.waitFor(() => {
      expect(findAuthChangedPayload(postMessage)).toEqual({
        signedIn: true,
        userId: USER_ID
      })
    })
  })

  it('无 device session → signedOut（不回退 auth_session）', async () => {
    vi.mocked(getDeviceSession).mockResolvedValue(null)
    registerUiBridgeListener()
    const postMessage = vi.fn()
    const { port } = createBridgePort(postMessage)
    await Promise.resolve(getConnectHandler()?.(port))
    await vi.waitFor(() => {
      expect(findAuthChangedPayload(postMessage)).toEqual({ signedIn: false })
    })
  })

  it('device_session 键变化触发广播', async () => {
    vi.mocked(getDeviceSession).mockResolvedValue(null)
    registerUiBridgeListener()
    const postMessage = vi.fn()
    const { port } = createBridgePort(postMessage)
    await Promise.resolve(getConnectHandler()?.(port))
    await vi.waitFor(() => {
      expect(findAuthChangedPayload(postMessage)).toEqual({ signedIn: false })
    })

    postMessage.mockClear()
    vi.mocked(getDeviceSession).mockResolvedValue({
      deviceToken: 'ydt_' + 'c'.repeat(32),
      deviceId: '22222222-2222-4222-8222-222222222222',
      userId: USER_ID,
      createdAt: '2026-03-01T00:00:00.000Z'
    })
    getStorageChangedHandler()?.(
      {
        [DEVICE_SESSION_STORAGE_KEY]: {
          newValue: { userId: USER_ID },
          oldValue: undefined
        }
      },
      'local'
    )
    await vi.waitFor(() => {
      expect(findAuthChangedPayload(postMessage)).toEqual({
        signedIn: true,
        userId: USER_ID
      })
    })
  })

  it('website_auth_changed signedIn=true 写入 session', async () => {
    await applyUiBridgeEnvelopeForTests(
      wrapUiBridgeMessage({
        type: 'website_auth_changed',
        payload: {
          signedIn: true,
          userId: '11111111-1111-4111-8111-111111111111'
        }
      })
    )
    const row = await readWebsiteAuthUiState()
    expect(row?.signedIn).toBe(true)
    expect(row?.userId).toBe('11111111-1111-4111-8111-111111111111')
    expect(chrome.storage.session.set).toHaveBeenCalled()
  })

  it('website_auth_changed signedIn=false 写入否态行（避免删键回落 probe）', async () => {
    await chrome.storage.session.set({
      [WEBSITE_AUTH_UI_SESSION_KEY]: {
        signedIn: true,
        userId: '11111111-1111-4111-8111-111111111111',
        at: 1
      }
    })
    await applyUiBridgeEnvelopeForTests(
      wrapUiBridgeMessage({
        type: 'website_auth_changed',
        payload: { signedIn: false }
      })
    )
    const row = await readWebsiteAuthUiState()
    expect(row?.signedIn).toBe(false)
    expect(row?.userId).toBeUndefined()
    expect(chrome.storage.session.set).toHaveBeenCalled()
  })

  it('website_turnstile_token 可解析且不写 storage', async () => {
    await applyUiBridgeEnvelopeForTests(
      wrapUiBridgeMessage({
        type: 'website_turnstile_token',
        payload: { token: 'cf-turnstile-test-token' }
      })
    )
    expect(chrome.storage.session.set).not.toHaveBeenCalled()
    expect(chrome.storage.local.set).not.toHaveBeenCalled()
  })

  it('website_profile_changed 仅同 userId 才写 device session', async () => {
    const session = {
      deviceToken: 'ydt_' + 'd'.repeat(32),
      deviceId: '22222222-2222-4222-8222-222222222222',
      userId: '11111111-1111-4111-8111-111111111111',
      displayName: 'Old',
      avatarUrl: 'https://example.com/old.png',
      createdAt: '2026-03-01T00:00:00.000Z'
    }
    getAccountBindingMock.mockResolvedValue({
      accountId: session.userId,
      boundAt: '2026-03-01T00:00:00.000Z'
    })
    vi.mocked(getDeviceSession).mockResolvedValue(session)
    await applyUiBridgeEnvelopeForTests(
      wrapUiBridgeMessage({
        type: 'website_profile_changed',
        payload: {
          userId: '11111111-1111-4111-8111-111111111111',
          displayName: 'New Name',
          avatarUrl: 'https://example.com/new.png'
        }
      })
    )
    expect(setDeviceSession).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: 'New Name',
        avatarUrl: 'https://example.com/new.png'
      })
    )

    vi.mocked(setDeviceSession).mockClear()
    await applyUiBridgeEnvelopeForTests(
      wrapUiBridgeMessage({
        type: 'website_profile_changed',
        payload: {
          userId: '22222222-2222-4222-8222-222222222222',
          displayName: 'Other'
        }
      })
    )
    expect(setDeviceSession).not.toHaveBeenCalled()
  })
})
