import { beforeEach, describe, expect, it, vi } from 'vitest'

const ensureBackgroundBootstrappedMock = vi.hoisted(() => vi.fn(async () => undefined))
const probeDeviceSessionAliveMock = vi.hoisted(() =>
  vi.fn(async (): Promise<{ kind: 'alive' | 'invalid' | 'uncertain'; reason: string }> => ({
    kind: 'alive',
    reason: 'ok'
  }))
)
const getExtensionApiBaseUrlMock = vi.hoisted(() => vi.fn(() => 'http://localhost:8787'))

vi.mock('@/background/bootstrap-ready', () => ({
  ensureBackgroundBootstrapped: ensureBackgroundBootstrappedMock
}))

vi.mock('@/application/memory/ensure-memory-embedding-maintenance', () => ({
  scheduleSilentMemoryEmbeddingMaintenance: vi.fn()
}))

vi.mock('@/infrastructure/auth/device-session-revalidate', () => ({
  getExtensionApiBaseUrl: getExtensionApiBaseUrlMock,
  probeDeviceSessionAlive: probeDeviceSessionAliveMock,
  revalidateDeviceSession: vi.fn()
}))

import {
  applyExternalAuthDeviceHandoff,
  applyExternalAuthHandoff,
  applyExtensionAuthStatusProbe,
  isExternalAuthHandoffListenerRegistered,
  registerExternalAuthHandoffListener,
  resetExternalAuthHandoffListenerForTests
} from '@/background/listeners/external-auth-handoff'
import { resetAccountSessionMutationQueueForTests } from '@/infrastructure/auth/account-session-mutation-queue'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import { ACCOUNT_BINDING_STORAGE_KEY } from '@/core/identity/local-profile'

type StorageMap = Record<string, unknown>

const USER_A = '22222222-2222-4222-8222-222222222222'
const USER_B = '33333333-3333-4333-8333-333333333333'
const DEVICE_A = '44444444-4444-4444-8444-444444444444'
const DEVICE_B = '55555555-5555-4555-8555-555555555555'

function devicePayload(overrides: Record<string, unknown> = {}) {
  return {
    type: 'YIVENO_AUTH_DEVICE_HANDOFF' as const,
    payload: {
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: DEVICE_A,
      userId: USER_A,
      email: 'u@example.com',
      displayName: 'User',
      ...overrides
    }
  }
}

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  const local = {
    get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
      if (typeof keys === 'string') {
        return { [keys]: store[keys] }
      }
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.map(key => [key, store[key]]))
      }
      return { ...store, ...keys }
    }),
    set: vi.fn(async (items: StorageMap) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        delete store[key]
      }
    })
  }
  const session = {
    get: vi.fn(async () => ({})),
    set: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined)
  }
  return {
    storage: { local, session },
    alarms: {
      clear: vi.fn(async () => true),
      create: vi.fn(async () => undefined),
      get: vi.fn(async () => undefined),
      onAlarm: { addListener: vi.fn() }
    },
    runtime: {
      setUninstallURL: vi.fn((_url: string, cb?: () => void) => {
        cb?.()
      }),
      onMessageExternal: {
        addListener: vi.fn()
      },
      lastError: undefined as { message?: string } | undefined
    },
    store
  }
}

describe('external auth handoff（device）', () => {
  beforeEach(() => {
    resetExternalAuthHandoffListenerForTests()
    resetAccountSessionMutationQueueForTests()
    ensureBackgroundBootstrappedMock.mockClear()
    vi.mocked(scheduleSilentMemoryEmbeddingMaintenance).mockClear()
    probeDeviceSessionAliveMock.mockReset()
    probeDeviceSessionAliveMock.mockResolvedValue({ kind: 'alive', reason: 'ok' })
    getExtensionApiBaseUrlMock.mockReset()
    getExtensionApiBaseUrlMock.mockReturnValue('http://localhost:8787')
    vi.stubGlobal('chrome', createChromeStorageMock())
  })

  it('合法 device handoff 写入 device session 与 AccountBinding，不静默 absorb', async () => {
    const result = await applyExternalAuthDeviceHandoff(devicePayload())
    expect(result).toEqual({ ok: true })

    const setCalls = vi.mocked(chrome.storage.local.set).mock.calls
    const flattened = Object.assign({}, ...setCalls.map(call => call[0] as StorageMap))
    expect(flattened[DEVICE_SESSION_STORAGE_KEY]).toMatchObject({
      userId: USER_A,
      deviceId: DEVICE_A
    })
    expect(flattened[DEVICE_SESSION_STORAGE_KEY]).toHaveProperty('createdAt')
    expect(flattened[ACCOUNT_BINDING_STORAGE_KEY]).toMatchObject({
      accountId: USER_A
    })
    await vi.waitFor(() => {
      expect(ensureBackgroundBootstrappedMock).toHaveBeenCalled()
      expect(scheduleSilentMemoryEmbeddingMaintenance).toHaveBeenCalledWith('auth_handoff', 800)
    })
  })

  it('载荷非法 → 拒绝', async () => {
    const result = await applyExternalAuthDeviceHandoff({
      type: 'YIVENO_AUTH_DEVICE_HANDOFF',
      payload: { deviceToken: 'short', userId: 'not-uuid' }
    })
    expect(result).toEqual({ ok: false, error: 'invalid_handoff_payload' })
    // flowFail 可能写 warn 环；不得写会话核心键
    const setCalls = vi.mocked(chrome.storage.local.set).mock.calls
    const flattened = Object.assign({}, ...setCalls.map(call => call[0] as StorageMap))
    expect(flattened[DEVICE_SESSION_STORAGE_KEY]).toBeUndefined()
    expect(flattened[ACCOUNT_BINDING_STORAGE_KEY]).toBeUndefined()
  })

  it('同账号重复 Connect：覆盖 token，不重写 binding，不调度 embedding', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'b'.repeat(64),
          deviceId: DEVICE_B,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: USER_A,
          boundAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    const result = await applyExternalAuthDeviceHandoff(
      devicePayload({ deviceToken: 'ydt_' + 'c'.repeat(64), deviceId: DEVICE_A })
    )
    expect(result).toEqual({ ok: true })
    const setCalls = vi.mocked(chrome.storage.local.set).mock.calls
    const flattened = Object.assign({}, ...setCalls.map(call => call[0] as StorageMap))
    expect(flattened[DEVICE_SESSION_STORAGE_KEY]).toMatchObject({
      deviceToken: 'ydt_' + 'c'.repeat(64),
      userId: USER_A
    })
    expect(flattened).not.toHaveProperty(ACCOUNT_BINDING_STORAGE_KEY)
    expect(scheduleSilentMemoryEmbeddingMaintenance).not.toHaveBeenCalled()
  })

  it('不同账号 Connect：拒绝覆盖', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'b'.repeat(64),
          deviceId: DEVICE_B,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: USER_A,
          boundAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    const result = await applyExternalAuthDeviceHandoff(devicePayload({ userId: USER_B }))
    expect(result).toEqual({ ok: false, error: 'account_mismatch' })
    expect(scheduleSilentMemoryEmbeddingMaintenance).not.toHaveBeenCalled()
  })

  it('AN5：残留匿名（probe 403）+ 真实账号 handoff → 覆盖成功', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'b'.repeat(64),
          deviceId: DEVICE_B,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: USER_A,
          boundAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    // 先 probe 本机残留 → anonymous_not_allowed；再 probe 入站 token → alive
    probeDeviceSessionAliveMock
      .mockResolvedValueOnce({ kind: 'invalid', reason: 'anonymous_not_allowed' })
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
    const result = await applyExternalAuthDeviceHandoff(devicePayload({ userId: USER_B }))
    expect(result).toEqual({ ok: true })
    const setCalls = vi.mocked(chrome.storage.local.set).mock.calls
    const flattened = Object.assign({}, ...setCalls.map(call => call[0] as StorageMap))
    expect(flattened[DEVICE_SESSION_STORAGE_KEY]).toMatchObject({
      userId: USER_B
    })
    expect(flattened[ACCOUNT_BINDING_STORAGE_KEY]).toMatchObject({
      accountId: USER_B
    })
  })

  it('P0：残留 401 死票 + 换号 handoff → 覆盖成功闭环', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'b'.repeat(64),
          deviceId: DEVICE_B,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: USER_A,
          boundAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    // 本机死票 401 → 视同可覆盖；入站 token 落盘前+后均 alive
    probeDeviceSessionAliveMock
      .mockResolvedValueOnce({ kind: 'invalid', reason: 'device_token_unauthorized' })
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
    const result = await applyExternalAuthDeviceHandoff(devicePayload({ userId: USER_B }))
    expect(result).toEqual({ ok: true })
    const setCalls = vi.mocked(chrome.storage.local.set).mock.calls
    const flattened = Object.assign({}, ...setCalls.map(call => call[0] as StorageMap))
    expect(flattened[DEVICE_SESSION_STORAGE_KEY]).toMatchObject({
      userId: USER_B
    })
    expect(flattened[ACCOUNT_BINDING_STORAGE_KEY]).toMatchObject({
      accountId: USER_B
    })
  })

  it('AN5：真实账号 + 另一真实账号 handoff → 仍硬拒 account_mismatch', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'b'.repeat(64),
          deviceId: DEVICE_B,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: USER_A,
          boundAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    const result = await applyExternalAuthDeviceHandoff(devicePayload({ userId: USER_B }))
    expect(result).toEqual({ ok: false, error: 'account_mismatch' })
  })

  it('AN5：匿名占位 + 匿名 handoff → account_mismatch（豁免仅对真实接通）', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'b'.repeat(64),
          deviceId: DEVICE_B,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: USER_A,
          boundAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    const result = await applyExternalAuthDeviceHandoff(
      devicePayload({ userId: USER_B, email: undefined, displayName: undefined })
    )
    expect(result).toEqual({ ok: false, error: 'account_mismatch' })
  })

  it('device 写入后立即 ok，embedding 在 bootstrap 后调度', async () => {
    let resolveBoot: (() => void) | undefined
    ensureBackgroundBootstrappedMock.mockReturnValue(
      new Promise(resolve => {
        resolveBoot = () => resolve(undefined)
      })
    )

    const result = await applyExternalAuthDeviceHandoff(devicePayload())
    expect(result).toEqual({ ok: true })
    expect(scheduleSilentMemoryEmbeddingMaintenance).not.toHaveBeenCalled()
    resolveBoot?.()
    await vi.waitFor(() => {
      expect(scheduleSilentMemoryEmbeddingMaintenance).toHaveBeenCalledWith('auth_handoff', 800)
    })
  })

  it('扩展登录态探测：未登录 → signedIn false，带回 apiBaseUrl + installId', async () => {
    const result = await applyExtensionAuthStatusProbe({
      type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE',
      payload: { expectedUserId: USER_A }
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.apiBaseUrl).toBe('http://localhost:8787')
    expect(typeof result.installId).toBe('string')
    expect(result.installId?.length).toBeGreaterThan(0)

    const again = await applyExtensionAuthStatusProbe({
      type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE',
      payload: { expectedUserId: USER_A }
    })
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.installId).toBe(result.installId)
  })

  it('扩展登录态探测：已有 device session → 回传 userId + deviceId + apiBaseUrl + installId', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'a'.repeat(64),
          deviceId: DEVICE_A,
          userId: USER_A,
          email: 'u@example.com',
          displayName: 'User',
          createdAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    const result = await applyExtensionAuthStatusProbe({
      type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE'
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result).toMatchObject({
      ok: true,
      signedIn: true,
      userId: USER_A,
      email: 'u@example.com',
      displayName: 'User',
      apiBaseUrl: 'http://localhost:8787',
      deviceId: DEVICE_A
    })
    expect(typeof result.installId).toBe('string')
    expect(result).not.toHaveProperty('isAnonymous')
  })

  it('STATUS_PROBE：Worker 401 device_token_unauthorized → signedIn false', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'a'.repeat(64),
          deviceId: DEVICE_A,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    probeDeviceSessionAliveMock.mockResolvedValueOnce({
      kind: 'invalid',
      reason: 'device_token_unauthorized'
    })
    const result = await applyExtensionAuthStatusProbe({
      type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE'
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result).toMatchObject({
      ok: true,
      signedIn: false,
      apiBaseUrl: 'http://localhost:8787'
    })
    expect(result).not.toHaveProperty('userId')
  })

  it('STATUS_PROBE：Worker 403 anonymous_not_allowed → signedIn false；alive → true', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'a'.repeat(64),
          deviceId: DEVICE_A,
          userId: USER_A,
          createdAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    probeDeviceSessionAliveMock.mockResolvedValueOnce({
      kind: 'invalid',
      reason: 'anonymous_not_allowed'
    })
    const anonProbe = await applyExtensionAuthStatusProbe({
      type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE'
    })
    expect(anonProbe.ok).toBe(true)
    if (!anonProbe.ok) return
    expect(anonProbe).toMatchObject({
      ok: true,
      signedIn: false,
      apiBaseUrl: 'http://localhost:8787'
    })
    expect(anonProbe).not.toHaveProperty('isAnonymous')
    expect(anonProbe).not.toHaveProperty('userId')

    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [DEVICE_SESSION_STORAGE_KEY]: {
          deviceToken: 'ydt_' + 'a'.repeat(64),
          deviceId: DEVICE_A,
          userId: USER_B,
          createdAt: '2026-01-01T00:00:00.000Z'
        }
      })
    )
    probeDeviceSessionAliveMock.mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
    const realProbe = await applyExtensionAuthStatusProbe({
      type: 'YIVENO_EXTENSION_AUTH_STATUS_PROBE'
    })
    expect(realProbe.ok).toBe(true)
    if (!realProbe.ok) return
    expect(realProbe).toMatchObject({
      ok: true,
      signedIn: true,
      userId: USER_B,
      apiBaseUrl: 'http://localhost:8787',
      deviceId: DEVICE_A
    })
    expect(realProbe).not.toHaveProperty('isAnonymous')
  })

  it('probeDeviceSessionAlive invalid → device_token_rejected 且不写 session', async () => {
    const chromeMock = createChromeStorageMock({
      [DEVICE_SESSION_STORAGE_KEY]: {
        deviceToken: 'ydt_' + 'b'.repeat(64),
        deviceId: DEVICE_B,
        userId: USER_A,
        createdAt: '2026-01-01T00:00:00.000Z'
      }
    })
    vi.stubGlobal('chrome', chromeMock)
    probeDeviceSessionAliveMock.mockResolvedValue({
      kind: 'invalid',
      reason: 'device_token_unauthorized'
    })

    const result = await applyExternalAuthDeviceHandoff(devicePayload())
    expect(result).toEqual({ ok: false, error: 'device_token_rejected' })
    expect(chromeMock.store[DEVICE_SESSION_STORAGE_KEY]).toEqual({
      deviceToken: 'ydt_' + 'b'.repeat(64),
      deviceId: DEVICE_B,
      userId: USER_A,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    expect(chromeMock.store[ACCOUNT_BINDING_STORAGE_KEY]).toBeUndefined()
  })

  it('P0-20：落盘后二次 probe invalid（超时回滚竞态）→ 撤回会话', async () => {
    const chromeMock = createChromeStorageMock()
    vi.stubGlobal('chrome', chromeMock)
    probeDeviceSessionAliveMock
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
      .mockResolvedValueOnce({ kind: 'invalid', reason: 'device_token_unauthorized' })

    const result = await applyExternalAuthDeviceHandoff(devicePayload())
    expect(result).toEqual({ ok: false, error: 'device_token_rejected' })
    expect(chromeMock.store[DEVICE_SESSION_STORAGE_KEY]).toBeUndefined()
    expect(chromeMock.store[ACCOUNT_BINDING_STORAGE_KEY]).toBeUndefined()
  })

  it('P0：sameAccount 落盘后 invalid → 清 binding 不留半残', async () => {
    const chromeMock = createChromeStorageMock({
      [DEVICE_SESSION_STORAGE_KEY]: {
        deviceToken: 'ydt_' + 'b'.repeat(64),
        deviceId: DEVICE_B,
        userId: USER_A,
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      [ACCOUNT_BINDING_STORAGE_KEY]: {
        accountId: USER_A,
        boundAt: '2026-01-01T00:00:00.000Z'
      }
    })
    vi.stubGlobal('chrome', chromeMock)
    // 本机票 alive（同账号）→ 入站落盘前 alive → 落盘后 invalid
    probeDeviceSessionAliveMock
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
      .mockResolvedValueOnce({ kind: 'invalid', reason: 'device_token_unauthorized' })

    const result = await applyExternalAuthDeviceHandoff(devicePayload({ userId: USER_A }))
    expect(result).toEqual({ ok: false, error: 'device_token_rejected' })
    expect(chromeMock.store[DEVICE_SESSION_STORAGE_KEY]).toBeUndefined()
    expect(chromeMock.store[ACCOUNT_BINDING_STORAGE_KEY]).toBeUndefined()
  })

  it('P0：probeDeviceSessionAlive uncertain → 拒收不落盘', async () => {
    const chromeMock = createChromeStorageMock()
    vi.stubGlobal('chrome', chromeMock)
    probeDeviceSessionAliveMock.mockResolvedValue({
      kind: 'uncertain',
      reason: 'http_503'
    })
    const result = await applyExternalAuthDeviceHandoff(devicePayload())
    expect(result).toEqual({ ok: false, error: 'device_token_rejected' })
    expect(chromeMock.store[DEVICE_SESSION_STORAGE_KEY]).toBeUndefined()
    expect(chromeMock.store[ACCOUNT_BINDING_STORAGE_KEY]).toBeUndefined()
  })

  it('P1-14：落盘后验票 uncertain → 保留会话（断网不踢）', async () => {
    const chromeMock = createChromeStorageMock()
    vi.stubGlobal('chrome', chromeMock)
    probeDeviceSessionAliveMock
      .mockResolvedValueOnce({ kind: 'alive', reason: 'ok' })
      .mockResolvedValueOnce({ kind: 'uncertain', reason: 'http_503' })

    const result = await applyExternalAuthDeviceHandoff(devicePayload())
    expect(result).toEqual({ ok: true })
    const session = chromeMock.store[DEVICE_SESSION_STORAGE_KEY] as
      { deviceToken?: string; userId?: string } | undefined
    expect(session?.deviceToken).toBe('ydt_' + 'a'.repeat(64))
    expect(session?.userId).toBe(USER_A)
    expect(chromeMock.store[ACCOUNT_BINDING_STORAGE_KEY]).toMatchObject({ accountId: USER_A })
  })

  it('已删除的反向接通消息 → invalid_handoff_payload', async () => {
    const result = await applyExternalAuthHandoff({
      type: 'YIVENO_WEBSITE_SESSION_REQUEST',
      payload: { nextPath: '/account' }
    })
    expect(result).toEqual({ ok: false, error: 'invalid_handoff_payload' })
  })

  it('register 只挂一次监听', () => {
    registerExternalAuthHandoffListener()
    registerExternalAuthHandoffListener()
    expect(isExternalAuthHandoffListenerRegistered()).toBe(true)
  })
})
