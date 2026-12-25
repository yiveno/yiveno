import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getSyncPrefsMock,
  patchSyncPrefsMock,
  ensureMemoryCloudSyncAlarmMock,
  getSubscriptionSnapshotMock,
  writeChromeStorageLocalMock,
  writeCacheEnvelopeMock,
  readMatchingLocalEnvelopeMock,
  getWorkerApiAccessTokenMock,
  getAccountBindingMock,
  fetchRemoteSubscriptionStatusMock,
  resolveAccountContextMock
} = vi.hoisted(() => ({
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  getSubscriptionSnapshotMock: vi.fn(),
  writeChromeStorageLocalMock: vi.fn(),
  writeCacheEnvelopeMock: vi.fn(),
  readMatchingLocalEnvelopeMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  fetchRemoteSubscriptionStatusMock: vi.fn(),
  resolveAccountContextMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: getSubscriptionSnapshotMock,
  writeChromeStorageLocal: writeChromeStorageLocalMock,
  removeChromeStorageLocal: vi.fn()
}))

vi.mock('@/infrastructure/data-service/cache-envelope-storage', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/infrastructure/data-service/cache-envelope-storage')>()
  return {
    ...actual,
    readMatchingLocalEnvelope: (...args: unknown[]) => readMatchingLocalEnvelopeMock(...args),
    writeCacheEnvelope: (...args: unknown[]) => writeCacheEnvelopeMock(...args),
    clearCacheEnvelope: vi.fn(async () => undefined)
  }
})

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/identity/subscription-api-client', () => ({
  fetchRemoteSubscriptionStatus: fetchRemoteSubscriptionStatusMock
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  resolveAccountContext: (...args: unknown[]) => resolveAccountContextMock(...args)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: vi.fn(() => 0),
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

/** 将单测里的裸快照 mock 桥成 account.subscription 信封。 */
function installSnapshotEnvelopeBridge(): void {
  readMatchingLocalEnvelopeMock.mockImplementation(
    async (input: { resourceKey: string; scopeKey: string }) => {
      if (input.resourceKey !== 'account.subscription') {
        return null
      }
      const snap = await getSubscriptionSnapshotMock()
      if (!snap || typeof snap !== 'object' || !('fetchedAt' in snap)) {
        return null
      }
      const s = snap as {
        isPro: boolean
        tier: 'free' | 'pro' | 'premium'
        status: string
        currentPeriodEnd: string | null
        cancelAtPeriodEnd: boolean
        fetchedAt: string
        planId?: string | null
      }
      const fetchedAtMs = Date.parse(s.fetchedAt)
      return {
        schemaVersion: 1,
        resourceKey: 'account.subscription',
        scopeKey: input.scopeKey,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Number.isFinite(fetchedAtMs) ? fetchedAtMs : 0,
        data: {
          isPro: s.isPro,
          tier: s.tier,
          status: s.status,
          currentPeriodEnd: s.currentPeriodEnd,
          cancelAtPeriodEnd: s.cancelAtPeriodEnd,
          planId: s.planId ?? null
        }
      }
    }
  )
}

import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  enforceSyncRequiresPro,
  isProActiveFromSnapshot,
  refreshSubscriptionSnapshot
} from '@/infrastructure/identity/subscription-service'

function defer<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (error?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
import {
  SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS,
  SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS,
  SubscriptionRefreshError,
  isSubscriptionSnapshotFresh,
  isSubscriptionSnapshotSoftFresh
} from '@/core/identity/subscription-snapshot'

describe('enforceSyncRequiresPro', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    installSnapshotEnvelopeBridge()
    getAccountBindingMock.mockResolvedValue({ accountId: 'acct-1' })
    writeCacheEnvelopeMock.mockResolvedValue(undefined)
    patchSyncPrefsMock.mockResolvedValue({ enabled: false })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
  })

  it('同步已关 → 不改 prefs', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    await enforceSyncRequiresPro()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(ensureMemoryCloudSyncAlarmMock).not.toHaveBeenCalled()
  })

  it('同步开且有效 Pro → 保持', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    })
    await enforceSyncRequiresPro()
    expect(readMatchingLocalEnvelopeMock).toHaveBeenCalledWith(
      expect.objectContaining({ resourceKey: 'account.subscription', scopeKey: 'acct-1' })
    )
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('同步开且非 Pro → 关闭同步并清闹钟', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: false,
      tier: 'free',
      status: 'inactive',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    })
    await enforceSyncRequiresPro()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ enabled: false })
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
  })

  it('同步开但无快照 → 不误关同步', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getSubscriptionSnapshotMock.mockResolvedValue(null)
    await enforceSyncRequiresPro()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('P1-08：serverProRequired → 即使本地 7 天内 Pro 缓存仍关同步并写 Free', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    })
    writeCacheEnvelopeMock.mockResolvedValue(undefined)
    await enforceSyncRequiresPro({ serverProRequired: true })
    expect(resolveAccountContextMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ enabled: false })
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
    expect(writeCacheEnvelopeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceKey: 'account.subscription',
        data: expect.objectContaining({ isPro: false, tier: 'free' })
      })
    )
  })

  it('P1-08：快照超 7 天 + 刷新失败 → 不永久关同步', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date(Date.now() - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 60_000).toISOString()
    })
    resolveAccountContextMock.mockRejectedValue(new Error('network'))
    await enforceSyncRequiresPro()
    expect(resolveAccountContextMock).toHaveBeenCalledWith(
      expect.objectContaining({ force: true, forceReason: 'sensitive_gate_check' })
    )
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(ensureMemoryCloudSyncAlarmMock).not.toHaveBeenCalled()
  })

  it('P1-08：快照超 7 天 + subscriptionError → 不永久关同步', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date(Date.now() - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 60_000).toISOString()
    })
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: 'acct-1' },
        subscription: {
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
          cancelAtPeriodEnd: false,
          planId: 'pro_monthly'
        },
        subscriptionError: 'subscription_status_failed',
        preferredName: '',
        preferredNameError: null
      },
      networked: false,
      envelope: { fetchedAtMs: Date.now() }
    })
    await enforceSyncRequiresPro()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })
})

describe('refreshSubscriptionSnapshot', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    installSnapshotEnvelopeBridge()
    resetSessionEpochForTests()
    getAccountBindingMock.mockResolvedValue({ accountId: 'acct-1' })
    getWorkerApiAccessTokenMock.mockResolvedValue('token')
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    patchSyncPrefsMock.mockResolvedValue({ enabled: false })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    writeChromeStorageLocalMock.mockResolvedValue(undefined)
    writeCacheEnvelopeMock.mockResolvedValue(undefined)
  })

  it('拉取失败且有 Pro 快照 → 沿用，不写 Free', async () => {
    const existing = {
      isPro: true,
      tier: 'pro' as const,
      status: 'active' as const,
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      // 过软窗，避免软新鲜短路
      fetchedAt: new Date(Date.now() - SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS - 1000).toISOString()
    }
    getSubscriptionSnapshotMock.mockResolvedValue(existing)
    fetchRemoteSubscriptionStatusMock.mockRejectedValue(new Error('missing_authorization'))

    const snapshot = await refreshSubscriptionSnapshot({ force: true })
    expect(snapshot).toEqual({ ...existing, planId: null })
    expect(writeCacheEnvelopeMock).not.toHaveBeenCalled()
  })

  it('拉取失败且无快照 → 抛错，不写 Free', async () => {
    getSubscriptionSnapshotMock.mockResolvedValue(null)
    fetchRemoteSubscriptionStatusMock.mockRejectedValue(new Error('missing_authorization'))

    await expect(refreshSubscriptionSnapshot({ force: true })).rejects.toBeInstanceOf(
      SubscriptionRefreshError
    )
    expect(writeCacheEnvelopeMock).not.toHaveBeenCalled()
  })

  it('软新鲜窗内非 force → 零网络', async () => {
    const existing = {
      isPro: true,
      tier: 'pro' as const,
      status: 'active' as const,
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    }
    getSubscriptionSnapshotMock.mockResolvedValue(existing)

    const snapshot = await refreshSubscriptionSnapshot()
    expect(snapshot).toEqual({ ...existing, planId: null })
    expect(fetchRemoteSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('软窗 await 后 epoch 失效 → 不返回旧快照，抛 session_generation_invalidated', async () => {
    const existing = {
      isPro: true,
      tier: 'pro' as const,
      status: 'active' as const,
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    }
    const snap = defer<typeof existing>()
    getSubscriptionSnapshotMock.mockReturnValueOnce(snap.promise)
    getAccountBindingMock.mockResolvedValue(null)
    getWorkerApiAccessTokenMock.mockResolvedValue(null)

    const pending = refreshSubscriptionSnapshot()
    await vi.waitFor(() => expect(getSubscriptionSnapshotMock).toHaveBeenCalled())
    bumpSessionEpoch('account_bind_post_clear')
    snap.resolve(existing)
    await expect(pending).rejects.toMatchObject({
      code: 'session_generation_invalidated'
    })
    expect(fetchRemoteSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('post_write 代际失效 → 不读回刚写入的旧快照', async () => {
    getSubscriptionSnapshotMock.mockResolvedValue(null)
    getAccountBindingMock.mockResolvedValue({
      accountId: '22222222-2222-4222-8222-222222222222',
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'a'.repeat(64))
    const remote = defer<{
      isPro: boolean
      tier: 'pro'
      status: 'active'
      currentPeriodEnd: string
      cancelAtPeriodEnd: boolean
    }>()
    fetchRemoteSubscriptionStatusMock.mockReturnValueOnce(remote.promise)

    const pending = refreshSubscriptionSnapshot({ force: true })
    await vi.waitFor(() => expect(fetchRemoteSubscriptionStatusMock).toHaveBeenCalled())
    bumpSessionEpoch('sign_out')
    // 退登后无会话：不得读回旧 Pro；须抛 session_generation_invalidated
    getAccountBindingMock.mockResolvedValue(null)
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    })
    remote.resolve({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })
    await expect(pending).rejects.toMatchObject({
      code: 'session_generation_invalidated'
    })
  })

  it('过期并发只发一次；force 加入在途 single-flight', async () => {
    const stale = {
      isPro: false,
      tier: 'free' as const,
      status: 'inactive' as const,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date(Date.now() - SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS - 1000).toISOString()
    }
    getSubscriptionSnapshotMock.mockResolvedValue(stale)

    let resolveRemote!: (value: {
      isPro: boolean
      tier: 'pro'
      status: 'active'
      currentPeriodEnd: string
      cancelAtPeriodEnd: boolean
    }) => void
    fetchRemoteSubscriptionStatusMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRemote = resolve
        })
    )

    const first = refreshSubscriptionSnapshot()
    const forced = refreshSubscriptionSnapshot({ force: true })
    // 软窗判断会 await 读快照；冲刷微任务后再断言网络
    await vi.waitFor(() => {
      expect(fetchRemoteSubscriptionStatusMock).toHaveBeenCalledOnce()
    })

    resolveRemote({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })
    const [a, b] = await Promise.all([first, forced])
    expect(a.isPro).toBe(true)
    expect(b.isPro).toBe(true)
    expect(fetchRemoteSubscriptionStatusMock).toHaveBeenCalledOnce()
  })

  it('软窗内非 force 在途时 force 并发加入 → 仍发一次网络并返回新快照', async () => {
    const softFresh = {
      isPro: false,
      tier: 'free' as const,
      status: 'inactive' as const,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    }
    let resolveSoftRead!: (value: typeof softFresh) => void
    // 默认返回 softFresh；首次（软窗判断）挂起，等 force 置位后再放行
    getSubscriptionSnapshotMock.mockResolvedValue(softFresh)
    getSubscriptionSnapshotMock.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveSoftRead = resolve
        })
    )

    fetchRemoteSubscriptionStatusMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })

    const first = refreshSubscriptionSnapshot()
    await vi.waitFor(() => {
      expect(typeof resolveSoftRead).toBe('function')
    })
    const forced = refreshSubscriptionSnapshot({ force: true })
    resolveSoftRead(softFresh)

    const [a, b] = await Promise.all([first, forced])
    expect(a.isPro).toBe(true)
    expect(b.isPro).toBe(true)
    expect(fetchRemoteSubscriptionStatusMock).toHaveBeenCalledOnce()
  })

  it('清快照后非 force 再读 → 发网络（模拟登录绑定后）', async () => {
    getSubscriptionSnapshotMock.mockResolvedValue(null)
    fetchRemoteSubscriptionStatusMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })

    const snapshot = await refreshSubscriptionSnapshot()
    expect(snapshot.isPro).toBe(true)
    expect(fetchRemoteSubscriptionStatusMock).toHaveBeenCalledOnce()
  })

  it('账号 A 刷新在途时换号到 B：B 不 join A，另发 B 请求', async () => {
    let resolveA!: (value: {
      isPro: boolean
      tier: 'pro'
      status: 'active'
      currentPeriodEnd: string
      cancelAtPeriodEnd: boolean
    }) => void
    let resolveB!: (value: {
      isPro: boolean
      tier: 'free'
      status: 'inactive'
      currentPeriodEnd: null
      cancelAtPeriodEnd: boolean
    }) => void
    let calls = 0
    fetchRemoteSubscriptionStatusMock.mockImplementation(
      () =>
        new Promise(resolve => {
          calls += 1
          if (calls === 1) resolveA = resolve
          else resolveB = resolve
        })
    )
    getSubscriptionSnapshotMock.mockResolvedValue(null)

    const pendingA = refreshSubscriptionSnapshot({ force: true })
    await vi.waitFor(() => {
      expect(typeof resolveA).toBe('function')
    })

    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({ accountId: 'acct-2' })

    const pendingB = refreshSubscriptionSnapshot({ force: true })
    await vi.waitFor(() => {
      expect(typeof resolveB).toBe('function')
    })
    expect(fetchRemoteSubscriptionStatusMock).toHaveBeenCalledTimes(2)

    resolveA({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })
    // A 丢弃后可能恢复刷新；放行 B 的结果
    resolveB({
      isPro: false,
      tier: 'free',
      status: 'inactive',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false
    })

    const b = await pendingB
    expect(b.isPro).toBe(false)
    // A 不得把 Pro 快照交给 B 的调用方
    const a = await pendingA
    expect(a.isPro).toBe(false)
  })

  it('在途换号后旧结果不写新账号快照、不 emit；丢弃后为新代际恢复刷新', async () => {
    const emitSpy = vi.fn()
    const { onSubscriptionChanged } = await import('@/infrastructure/identity/subscription-service')
    const unsub = onSubscriptionChanged(emitSpy)

    let resolveRemoteA!: (value: {
      isPro: boolean
      tier: 'pro'
      status: 'active'
      currentPeriodEnd: string
      cancelAtPeriodEnd: boolean
    }) => void
    let resolveRemoteB!: (value: {
      isPro: boolean
      tier: 'pro'
      status: 'active'
      currentPeriodEnd: string
      cancelAtPeriodEnd: boolean
    }) => void
    let remoteCalls = 0
    fetchRemoteSubscriptionStatusMock.mockImplementation(
      () =>
        new Promise(resolve => {
          remoteCalls += 1
          if (remoteCalls === 1) {
            resolveRemoteA = resolve
          } else {
            resolveRemoteB = resolve
          }
        })
    )
    getSubscriptionSnapshotMock.mockResolvedValue(null)

    const pending = refreshSubscriptionSnapshot({ force: true })
    await vi.waitFor(() => {
      expect(typeof resolveRemoteA).toBe('function')
    })

    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({ accountId: 'acct-2' })

    resolveRemoteA({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })
    // 丢弃 A 后触发 B 代际恢复刷新
    await vi.waitFor(() => {
      expect(typeof resolveRemoteB).toBe('function')
    })
    resolveRemoteB({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })
    const result = await pending
    expect(result.isPro).toBe(true)
    // 仅 B 的写回；A 的远程结果不得落盘
    expect(writeCacheEnvelopeMock).toHaveBeenCalledTimes(1)
    expect(emitSpy).toHaveBeenCalledTimes(1)
    unsub()
  })

  it('退出后旧结果不复活快照；无现存快照则抛明确未知', async () => {
    let resolveRemote!: (value: {
      isPro: boolean
      tier: 'pro'
      status: 'active'
      currentPeriodEnd: string
      cancelAtPeriodEnd: boolean
    }) => void
    fetchRemoteSubscriptionStatusMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRemote = resolve
        })
    )
    getSubscriptionSnapshotMock.mockResolvedValue(null)

    const pending = refreshSubscriptionSnapshot({ force: true })
    await vi.waitFor(() => {
      expect(typeof resolveRemote).toBe('function')
    })

    bumpSessionEpoch('sign_out')
    getAccountBindingMock.mockResolvedValue(null)
    getWorkerApiAccessTokenMock.mockResolvedValue(null)

    resolveRemote({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      cancelAtPeriodEnd: false
    })
    await expect(pending).rejects.toBeInstanceOf(SubscriptionRefreshError)
    expect(writeCacheEnvelopeMock).not.toHaveBeenCalled()
  })
})

describe('isSubscriptionSnapshotSoftFresh', () => {
  it('5 分钟内新鲜；刚过边界不新鲜', () => {
    const nowMs = Date.parse('2026-12-15T12:00:00.000Z')
    const freshIso = new Date(nowMs - SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS + 1000).toISOString()
    const staleIso = new Date(nowMs - SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS - 1000).toISOString()
    expect(isSubscriptionSnapshotSoftFresh({ fetchedAt: freshIso }, nowMs)).toBe(true)
    expect(isSubscriptionSnapshotSoftFresh({ fetchedAt: staleIso }, nowMs)).toBe(false)
  })
})

describe('isSubscriptionSnapshotFresh', () => {
  it('缺 fetchedAt / 非法日期 → 不新鲜（不崩）', () => {
    expect(isSubscriptionSnapshotFresh({})).toBe(false)
    expect(isSubscriptionSnapshotFresh({ fetchedAt: null })).toBe(false)
    expect(isSubscriptionSnapshotFresh({ fetchedAt: 'not-a-date' })).toBe(false)
  })

  it('在 MAX_AGE 内 → 新鲜；刚过边界 → 不新鲜', () => {
    const nowMs = Date.parse('2026-11-20T12:00:00.000Z')
    const freshIso = new Date(nowMs - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS + 1000).toISOString()
    const staleIso = new Date(nowMs - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 1000).toISOString()
    expect(isSubscriptionSnapshotFresh({ fetchedAt: freshIso }, nowMs)).toBe(true)
    expect(isSubscriptionSnapshotFresh({ fetchedAt: staleIso }, nowMs)).toBe(false)
  })
})

describe('isProActiveFromSnapshot · staleness', () => {
  const futureEnd = () => new Date(Date.now() + 86400000).toISOString()

  beforeEach(() => {
    vi.clearAllMocks()
    installSnapshotEnvelopeBridge()
    getAccountBindingMock.mockResolvedValue({ accountId: 'acct-1' })
    getWorkerApiAccessTokenMock.mockResolvedValue('token')
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    patchSyncPrefsMock.mockResolvedValue({ enabled: false })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    writeChromeStorageLocalMock.mockResolvedValue(undefined)
    writeCacheEnvelopeMock.mockResolvedValue(undefined)
  })

  it('快照新鲜且 Pro → true，不强制刷新', async () => {
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: futureEnd(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString()
    })
    await expect(isProActiveFromSnapshot()).resolves.toBe(true)
    expect(fetchRemoteSubscriptionStatusMock).not.toHaveBeenCalled()
  })

  it('快照超 7 天 + context 刷新成功 → 用新快照', async () => {
    const staleFetchedAt = new Date(
      Date.now() - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 60_000
    ).toISOString()
    const freshEnd = futureEnd()
    const freshSnap = {
      isPro: true,
      tier: 'pro' as const,
      status: 'active' as const,
      currentPeriodEnd: freshEnd,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString(),
      planId: 'pro_monthly' as const
    }
    getSubscriptionSnapshotMock
      .mockResolvedValueOnce({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: freshEnd,
        cancelAtPeriodEnd: false,
        fetchedAt: staleFetchedAt
      })
      // resolve 后只认持久化订阅快照自身的 fetchedAt
      .mockResolvedValueOnce(freshSnap)
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: 'acct-1' },
        subscription: {
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: freshEnd,
          cancelAtPeriodEnd: false,
          planId: 'pro_monthly'
        },
        subscriptionError: null,
        preferredName: '',
        preferredNameError: null
      },
      networked: true,
      envelope: { fetchedAtMs: Date.now() }
    })

    await expect(isProActiveFromSnapshot()).resolves.toBe(true)
    expect(resolveAccountContextMock).toHaveBeenCalledWith(
      expect.objectContaining({ force: true, forceReason: 'sensitive_gate_check' })
    )
  })

  it('快照超 7 天 + 订阅字段失败 → 保守 false（不认 context fetchedAt）', async () => {
    const staleFetchedAt = new Date(
      Date.now() - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 60_000
    ).toISOString()
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: futureEnd(),
      cancelAtPeriodEnd: false,
      fetchedAt: staleFetchedAt
    })
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: 'acct-1' },
        subscription: {
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: futureEnd(),
          cancelAtPeriodEnd: false,
          planId: 'pro_monthly'
        },
        subscriptionError: 'subscription_status_failed',
        preferredName: '',
        preferredNameError: null
      },
      networked: true,
      // 即便 context envelope 很新，字段失败也不得放行
      envelope: { fetchedAtMs: Date.now() }
    })

    await expect(isProActiveFromSnapshot()).resolves.toBe(false)
  })

  it('快照超 7 天 + context 刷新失败 → 保守 Free', async () => {
    const stale = {
      isPro: true,
      tier: 'pro' as const,
      status: 'active' as const,
      currentPeriodEnd: futureEnd(),
      cancelAtPeriodEnd: false,
      fetchedAt: new Date(Date.now() - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 60_000).toISOString()
    }
    getSubscriptionSnapshotMock.mockResolvedValue(stale)
    resolveAccountContextMock.mockRejectedValue(new Error('network'))

    await expect(isProActiveFromSnapshot()).resolves.toBe(false)
    expect(resolveAccountContextMock).toHaveBeenCalledOnce()
  })

  it('无 fetchedAt 的旧快照 → 按未知处理（不崩，强制 context 刷新）', async () => {
    getSubscriptionSnapshotMock
      .mockResolvedValueOnce({
        isPro: true,
        tier: 'pro',
        status: 'active',
        currentPeriodEnd: futureEnd(),
        cancelAtPeriodEnd: false,
        fetchedAt: undefined
      } as never)
      .mockResolvedValueOnce({
        isPro: false,
        tier: 'free',
        status: 'inactive',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        fetchedAt: new Date().toISOString(),
        planId: null
      })
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: 'acct-1' },
        subscription: {
          isPro: false,
          tier: 'free',
          status: 'inactive',
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          planId: null
        },
        subscriptionError: null,
        preferredName: '',
        preferredNameError: null
      },
      networked: true,
      envelope: { fetchedAtMs: Date.now() }
    })

    await expect(isProActiveFromSnapshot()).resolves.toBe(false)
    expect(resolveAccountContextMock).toHaveBeenCalledOnce()
  })
})
