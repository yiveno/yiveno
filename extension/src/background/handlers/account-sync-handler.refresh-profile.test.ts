import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getDeviceSessionMock,
  setDeviceSessionMock,
  fetchAccountPreferredNameMock,
  getPreferredNameSnapshotMock,
  setPreferredNameSnapshotMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  setDeviceSessionMock: vi.fn(),
  fetchAccountPreferredNameMock: vi.fn(),
  getPreferredNameSnapshotMock: vi.fn(),
  setPreferredNameSnapshotMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: vi.fn(),
  setDeviceSession: setDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: vi.fn(),
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: vi.fn(),
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
  patchSyncPrefs: vi.fn()
}))

vi.mock('@/infrastructure/identity/account-profile-api-client', () => ({
  fetchAccountPreferredName: fetchAccountPreferredNameMock
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  getPreferredNameSnapshot: (...args: unknown[]) => getPreferredNameSnapshotMock(...args),
  setPreferredNameSnapshot: (...args: unknown[]) => setPreferredNameSnapshotMock(...args)
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(),
    listAllByOwnerId: vi.fn(),
    replaceOwnerItems: vi.fn(),
    listOwnerBucketSummaries: vi.fn()
  }
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: vi.fn(),
  pullRemoteMemoryItems: vi.fn(),
  pullRemoteMemoryItemsPage: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
  replaceRemoteWithLocalItems: vi.fn()
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  clearAuthValidationTimestamp: vi.fn()
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: vi.fn(async () => ({ cleared: false }))
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn()
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteLoginPage: vi.fn()
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { handleRefreshAuthProfile } from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const otherAccountId = '44444444-4444-4444-8444-444444444444'

const device = {
  deviceToken: 'ydt_' + 't'.repeat(64),
  deviceId: '33333333-3333-4333-8333-333333333333',
  userId: accountId,
  email: 'old@example.com',
  avatarUrl: 'https://example.com/a.png',
  displayName: '奇文',
  createdAt: '2026-08-01T00:00:00.000Z'
}

describe('handleRefreshAuthProfile', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue(device)
    getPreferredNameSnapshotMock.mockResolvedValue('旧称')
    setPreferredNameSnapshotMock.mockResolvedValue(undefined)
    fetchAccountPreferredNameMock.mockResolvedValue('新称')
  })

  it('未登录 → SYNC_NOT_AUTHENTICATED', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    const result = await handleRefreshAuthProfile()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_NOT_AUTHENTICATED')
    }
  })

  it('有 device：返回本机资料并刷新称呼到独立信封', async () => {
    const result = await handleRefreshAuthProfile()
    expect(result).toEqual({
      ok: true,
      email: 'old@example.com',
      avatarUrl: 'https://example.com/a.png',
      displayName: '奇文',
      preferredName: '新称'
    })
    expect(setPreferredNameSnapshotMock).toHaveBeenCalledWith('新称')
    expect(setDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('拉称呼失败仍返回本机资料', async () => {
    fetchAccountPreferredNameMock.mockRejectedValue(new Error('network'))
    const result = await handleRefreshAuthProfile()
    expect(result).toEqual({
      ok: true,
      email: 'old@example.com',
      avatarUrl: 'https://example.com/a.png',
      displayName: '奇文',
      preferredName: '旧称'
    })
    expect(setPreferredNameSnapshotMock).not.toHaveBeenCalled()
  })

  it('在途换号后不写称呼信封', async () => {
    let resolveRemote!: (name: string) => void
    fetchAccountPreferredNameMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRemote = resolve
        })
    )

    const pending = handleRefreshAuthProfile()
    await vi.waitFor(() => {
      expect(typeof resolveRemote).toBe('function')
    })
    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({
      accountId: otherAccountId,
      boundAt: '2026-12-15T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      ...device,
      userId: otherAccountId
    })
    resolveRemote('旧账号过期称呼')
    const result = await pending
    expect(result.ok).toBe(true)
    expect(setPreferredNameSnapshotMock).not.toHaveBeenCalled()
  })
})
