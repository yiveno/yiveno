/**
 * useResource 行为：隐藏不刷、切 active 过期重刷、未登录门禁、trial 配额、
 * 换号清残留、删除不 fetch、写删乱序、unmount 清理。
 * @vitest-environment happy-dom
 */
import { createApp, defineComponent, nextTick, ref, type App, type Ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchSubscriptionStatusMock = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true, snapshot: {} }))
)
const fetchAiHostedQuotaMock = vi.hoisted(() => vi.fn(async () => ({ ok: true, quota: {} })))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  fetchSubscriptionStatus: ((...args: unknown[]) =>
    fetchSubscriptionStatusMock(...(args as []))) as typeof fetchSubscriptionStatusMock,
  fetchAiHostedQuota: ((...args: unknown[]) =>
    fetchAiHostedQuotaMock(...(args as []))) as typeof fetchAiHostedQuotaMock
}))

vi.mock('@/infrastructure/data-service/api-env', () => ({
  getDataServiceApiEnv: () => 'http://localhost:8787'
}))

import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import { useResource, type UseResourceResult } from '@/infrastructure/data-service/use-resource'

const ACCOUNT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CONTEXT_KEY = 'yiveno.data.account.context'
const QUOTA_KEY = 'yiveno.data.ai.hosted_quota'

const localStorageBag = new Map<string, unknown>()
const storageListeners = new Set<
  (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
>()

function emitStorageChange(changes: Record<string, chrome.storage.StorageChange>): void {
  for (const listener of storageListeners) {
    listener(changes, 'local')
  }
}

function contextEnvelope(fetchedAtMs: number, scopeKey = ACCOUNT_ID) {
  return makeCacheEnvelope({
    resourceKey: 'account.context',
    scopeKey,
    apiEnv: 'http://localhost:8787',
    fetchedAtMs,
    data: {
      identity: { valid: true, userId: ACCOUNT_ID },
      subscription: {
        isPro: false,
        tier: 'free' as const,
        status: 'inactive' as const,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        planId: null
      },
      subscriptionError: null,
      preferredName: 'Ada',
      preferredNameError: null
    }
  })
}

function quotaEnvelope(fetchedAtMs: number, scopeKey = ACCOUNT_ID) {
  return makeCacheEnvelope({
    resourceKey: 'ai.hosted_quota',
    scopeKey,
    apiEnv: 'http://localhost:8787',
    fetchedAtMs,
    data: {
      model: 'deepseek-chat',
      tier: 'free' as const,
      used: 1,
      limit: 30,
      remaining: 29,
      dailyUsed: 1,
      dailyLimit: 20,
      dailyRemaining: 19,
      monthKey: '2026-12',
      resetsAt: '2027-01-01T00:00:00.000Z'
    }
  })
}

function setSignedIn(): void {
  localStorageBag.set('yiveno:device_session', {
    deviceToken: 'ydt_' + 'a'.repeat(64),
    deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    userId: ACCOUNT_ID,
    createdAt: '2026-01-01T00:00:00.000Z'
  })
  localStorageBag.set('yiveno:account_binding', {
    accountId: ACCOUNT_ID,
    boundAt: '2026-01-01T00:00:00.000Z'
  })
}

function setSignedOut(options?: { trial?: boolean }): void {
  localStorageBag.delete('yiveno:device_session')
  localStorageBag.delete('yiveno:account_binding')
  if (options?.trial) {
    localStorageBag.set('yiveno:trial_token_session', {
      trialToken: 'ytt_' + 'a'.repeat(64),
      installId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      createdAt: '2026-01-01T00:00:00.000Z',
      hostedLimit: 15,
      embedLimit: 30
    })
  } else {
    localStorageBag.delete('yiveno:trial_token_session')
  }
}

type Harness = {
  app: App
  root: HTMLElement
  api: UseResourceResult<unknown>
  active: Ref<boolean>
  nowMs: Ref<number>
}

function mountResource(
  resourceKey: 'account.context' | 'ai.hosted_quota',
  options?: { active?: boolean; nowMs?: number }
): Harness {
  const active = ref(options?.active ?? true)
  const nowMs = ref(options?.nowMs ?? Date.now())
  let api!: UseResourceResult<unknown>
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(
    defineComponent({
      setup() {
        api = useResource(resourceKey, {
          active,
          nowMs: () => nowMs.value
        })
        return () => null
      }
    })
  )
  app.mount(root)
  return { app, root, api, active, nowMs }
}

async function flush(): Promise<void> {
  await nextTick()
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('useResource', () => {
  const mounts: Harness[] = []

  beforeEach(() => {
    localStorageBag.clear()
    storageListeners.clear()
    fetchSubscriptionStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: {} })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: true, quota: {} })
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys]
            const out: Record<string, unknown> = {}
            for (const key of list) {
              if (localStorageBag.has(key)) {
                out[key] = localStorageBag.get(key)
              }
            }
            return out
          }),
          set: vi.fn(async (entries: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(entries)) {
              localStorageBag.set(k, v)
            }
          })
        },
        onChanged: {
          addListener: vi.fn(
            (listener: (c: Record<string, chrome.storage.StorageChange>, a: string) => void) => {
              storageListeners.add(listener)
            }
          ),
          removeListener: vi.fn(
            (listener: (c: Record<string, chrome.storage.StorageChange>, a: string) => void) => {
              storageListeners.delete(listener)
            }
          )
        }
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('隐藏不刷：active=false 挂载零 IPC', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now() - 10 * 60 * 1000))
    const m = mountResource('account.context', { active: false })
    mounts.push(m)
    await flush()
    expect(m.api.hydrated.value).toBe(true)
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('切 active：未过期零请求；过期才重刷', async () => {
    setSignedIn()
    const freshAt = Date.now()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(freshAt))
    const m = mountResource('account.context', { active: false, nowMs: freshAt })
    mounts.push(m)
    await flush()
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()

    m.active.value = true
    await flush()
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()

    // 隐藏期间墙钟越过 maxStale → 切回才刷
    m.active.value = false
    await flush()
    m.nowMs.value = freshAt + 8 * 24 * 60 * 60 * 1000
    m.active.value = true
    await flush()
    expect(fetchSubscriptionStatusMock).toHaveBeenCalledTimes(1)
  })

  it('未登录账号级资源不盲发 IPC', async () => {
    setSignedOut()
    const m = mountResource('account.context')
    mounts.push(m)
    await flush()
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()
    expect(m.api.freshness.value).toBe('unknown')
  })

  it('trial + ai.hosted_quota：signed_out 仍可刷新', async () => {
    setSignedOut({ trial: true })
    const m = mountResource('ai.hosted_quota')
    mounts.push(m)
    await flush()
    expect(fetchAiHostedQuotaMock).toHaveBeenCalled()
  })

  it('无 trial 时 hosted_quota signed_out 短路', async () => {
    setSignedOut()
    const m = mountResource('ai.hosted_quota')
    mounts.push(m)
    await flush()
    expect(fetchAiHostedQuotaMock).not.toHaveBeenCalled()
  })

  it('换号瞬间清不匹配内存残留', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now()))
    const m = mountResource('account.context', { active: true })
    mounts.push(m)
    await flush()
    expect(m.api.data.value).not.toBeNull()
    fetchSubscriptionStatusMock.mockClear()

    const otherId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    localStorageBag.set('yiveno:device_session', {
      deviceToken: 'ydt_' + 'b'.repeat(64),
      deviceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      userId: otherId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    localStorageBag.set('yiveno:account_binding', {
      accountId: otherId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    // 旧账号信封仍在；scope 已变 → 内存须清
    emitStorageChange({
      'yiveno:device_session': {
        oldValue: { userId: ACCOUNT_ID },
        newValue: localStorageBag.get('yiveno:device_session')
      }
    })
    await flush()
    expect(m.api.data.value).toBeNull()
    expect(m.api.envelope.value).toBeNull()
    expect(m.api.freshness.value).toBe('unknown')
  })

  it('删除事件不 fetch', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now()))
    const m = mountResource('account.context')
    mounts.push(m)
    await flush()
    fetchSubscriptionStatusMock.mockClear()

    localStorageBag.delete(CONTEXT_KEY)
    emitStorageChange({
      [CONTEXT_KEY]: { oldValue: contextEnvelope(Date.now()), newValue: undefined }
    })
    await flush()
    expect(m.api.freshness.value).toBe('unknown')
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('写后删乱序：await 期间删除后旧写不得复活', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now()))
    const m = mountResource('account.context', { active: true })
    mounts.push(m)
    await flush()
    fetchSubscriptionStatusMock.mockClear()
    expect(m.api.data.value).not.toBeNull()

    // 受控 deferred：卡住写事件的 scope 读，再派发删除
    let releaseHold!: () => void
    const hold = new Promise<void>(resolve => {
      releaseHold = resolve
    })
    let holdNextGet = false
    const getMock = chrome.storage.local.get as ReturnType<typeof vi.fn>
    const previousGet = getMock.getMockImplementation() as
      ((keys: string | string[]) => Promise<Record<string, unknown>>) | undefined
    if (!previousGet) {
      throw new Error('chrome.storage.local.get mock missing')
    }
    getMock.mockImplementation(async (keys: string | string[]) => {
      if (holdNextGet) {
        holdNextGet = false
        await hold
      }
      return previousGet(keys)
    })

    holdNextGet = true
    const writeEnvelope = contextEnvelope(Date.now())
    emitStorageChange({
      [CONTEXT_KEY]: { oldValue: undefined, newValue: writeEnvelope }
    })
    // 让写 handler 进入 await
    await Promise.resolve()
    await Promise.resolve()

    emitStorageChange({
      [CONTEXT_KEY]: { oldValue: writeEnvelope, newValue: undefined }
    })
    expect(m.api.data.value).toBeNull()
    expect(m.api.freshness.value).toBe('unknown')

    releaseHold()
    await flush()
    // 删除后旧写完成不得复活
    expect(m.api.data.value).toBeNull()
    expect(m.api.freshness.value).toBe('unknown')
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('unmount 后不写 ref、不发请求', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now() - 10 * 60 * 1000))
    const m = mountResource('account.context', { active: true })
    mounts.push(m)
    await flush()
    const listenerCountBefore = storageListeners.size
    m.app.unmount()
    m.root.remove()
    mounts.pop()
    expect(storageListeners.size).toBeLessThan(listenerCountBefore)

    fetchSubscriptionStatusMock.mockClear()
    emitStorageChange({
      [CONTEXT_KEY]: { oldValue: undefined, newValue: contextEnvelope(Date.now()) }
    })
    await flush()
    expect(fetchSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('refresh force 对 ai.hosted_quota 透传 forceReason', async () => {
    setSignedIn()
    localStorageBag.set(QUOTA_KEY, quotaEnvelope(Date.now()))
    const m = mountResource('ai.hosted_quota')
    mounts.push(m)
    await flush()
    fetchAiHostedQuotaMock.mockClear()
    await m.api.refresh({ force: true, forceReason: 'user_explicit_retry' })
    expect(fetchAiHostedQuotaMock).toHaveBeenCalledWith({
      refresh: true,
      forceReason: 'user_explicit_retry'
    })
  })

  it('权益刷新遇 session_generation_invalidated：仍登录有界重试 1 次', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now()))
    const m = mountResource('account.context', { active: true })
    mounts.push(m)
    await flush()
    fetchSubscriptionStatusMock.mockClear()
    fetchSubscriptionStatusMock
      .mockRejectedValueOnce(new Error('session_generation_invalidated'))
      .mockResolvedValueOnce({ ok: true, snapshot: {} })

    await m.api.refresh({ force: false })
    await flush()
    expect(fetchSubscriptionStatusMock).toHaveBeenCalledTimes(2)
  })

  it('代际失效后已退登：不重试（不突破预算）', async () => {
    setSignedIn()
    localStorageBag.set(CONTEXT_KEY, contextEnvelope(Date.now()))
    const m = mountResource('account.context', { active: true })
    mounts.push(m)
    await flush()
    fetchSubscriptionStatusMock.mockClear()
    fetchSubscriptionStatusMock.mockImplementation(async () => {
      setSignedOut()
      throw new Error('session_generation_invalidated')
    })

    await m.api.refresh({ force: false })
    await flush()
    expect(fetchSubscriptionStatusMock).toHaveBeenCalledTimes(1)
  })
})
