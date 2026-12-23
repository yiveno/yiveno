import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  applyUiBridgeEnvelopeForTests,
  getUiBridgePortCountForTests,
  registerUiBridgeListener,
  resetUiBridgeListenerForTests
} from '@/background/listeners/ui-bridge'
import { wrapUiBridgeMessage } from '@/core/identity/ui-bridge-messages'

type StorageMap = Record<string, unknown>

function createChromeMock() {
  const sessionStore: StorageMap = {}
  const localStore: StorageMap = {}
  const onConnectExternal = { addListener: vi.fn() }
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
      onChanged: { addListener: vi.fn() }
    },
    runtime: {
      onConnectExternal
    }
  }
}

function createBridgePort(postMessage = vi.fn()) {
  let onDisconnect: (() => void) | undefined
  const port = {
    name: 'yiveno-ui-bridge',
    sender: { url: 'http://localhost:3001/auth/turnstile' },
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

describe('ui bridge listener（Turnstile 子集）', () => {
  beforeEach(() => {
    resetUiBridgeListenerForTests()
    vi.stubGlobal('chrome', createChromeMock())
  })

  it('register 幂等挂上 onConnectExternal', () => {
    registerUiBridgeListener()
    registerUiBridgeListener()
    expect(chrome.runtime.onConnectExternal.addListener).toHaveBeenCalledTimes(1)
    expect(getUiBridgePortCountForTests()).toBe(0)
  })

  it('Port 连接后只发 bridge_hello，不广播登录态', async () => {
    registerUiBridgeListener()
    const postMessage = vi.fn()
    const { port } = createBridgePort(postMessage)
    await Promise.resolve(getConnectHandler()?.(port))
    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(postMessage.mock.calls[0]?.[0]).toMatchObject({
      msg: { type: 'bridge_hello', payload: { role: 'extension' } }
    })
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
})
