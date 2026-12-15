/**
 * GET_SYNC_STATUS：pendingPushCount / localSyncableCount 口径。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PRIVACY_NOTICE_VERSION } from '@/core/identity/privacy-prefs'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  getPrivacyPrefsMock,
  getDeviceSessionMock,
  aggregateOwnerSyncCountsMock,
  fetchRemoteSyncStatusMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  aggregateOwnerSyncCountsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: vi.fn(),
  clearAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: vi.fn(),
  resetSyncPrefsToDefault: vi.fn()
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({
    orphanBucketCount: 0,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: []
  }))
}))

const { countByOwnerMock, countDistinctReadySha256Mock, listAllByOwnerIdMock } = vi.hoisted(() => {
  return {
    countByOwnerMock: vi.fn(async (_ownerId: string): Promise<number> => 0),
    countDistinctReadySha256Mock: vi.fn(async (_items: unknown[]): Promise<number> => 0),
    listAllByOwnerIdMock: vi.fn(async (_ownerId: string): Promise<unknown[]> => [])
  }
})

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: countByOwnerMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    countDistinctReadySha256ForItems: countDistinctReadySha256Mock
  }
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  setDeviceSession: vi.fn(),
  clearDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  getAuthSession: vi.fn(async () => null),
  setAuthSession: vi.fn(),
  clearAuthSession: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    aggregateOwnerSyncCounts: aggregateOwnerSyncCountsMock,
    listAllByOwnerId: listAllByOwnerIdMock
  }
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: vi.fn(),
  pushRemoteMemoryItems: vi.fn(),
  replaceRemoteWithLocalItems: vi.fn()
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: vi.fn(),
  registerExtensionUninstallRevoke: vi.fn()
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { handleGetSyncStatus } from '@/background/handlers/account-sync-handler'
import type { MemoryItem } from '@/core/memory/memory-item'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

function excerpt(id: string, ownerId: string, updatedAt: string): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt',
    payload: {
      selectedText: 'x',
      sourceUrl: 'https://example.com/p',
      pageTitle: 't',
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: null
  }
}

function bookmark(id: string, ownerId: string, updatedAt: string): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'bookmark',
    payload: {
      title: 't',
      url: 'https://example.com/b',
      domain: 'example.com',
      chromeBookmarkId: '1'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: null
  }
}

/** 按 list 结果驱动聚合游标口径（活跃 > 水位 / 无水位全计；软删仅水位存在时计）。 */
function wireOwnerListMocks(
  listImpl: (ownerId: string) => MemoryItem[] | Promise<MemoryItem[]>
): void {
  aggregateOwnerSyncCountsMock.mockImplementation(
    async (ownerId: string, options: { lastPushedAt?: string } = {}) => {
      const all = await listImpl(ownerId)
      const active = all.filter(item => item.deletedAt == null)
      const syncable = active.filter(item => item.type === 'text_excerpt')
      const pendingPush = all.filter(item => {
        if (item.type !== 'text_excerpt') return false
        if (item.deletedAt != null) {
          return Boolean(options.lastPushedAt) && item.updatedAt > options.lastPushedAt!
        }
        return !options.lastPushedAt || item.updatedAt > options.lastPushedAt
      }).length
      const bookmarkNote = active.filter(
        item =>
          item.type === 'bookmark' &&
          typeof item.clues?.note === 'string' &&
          item.clues.note.trim().length > 0
      ).length
      return { total: active.length, syncable: syncable.length, pendingPush, bookmarkNote }
    }
  )
  listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
    const all = await listImpl(ownerId)
    return all.filter(item => item.deletedAt == null)
  })
}

describe('handleGetSyncStatus · pendingPushCount / localSyncableCount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-sync-status' } })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-01-01T00:00:00.000Z',
      schemaVersion: 1
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    getSyncPrefsMock.mockResolvedValue({
      enabled: false,
      lastPushedAt: '2026-02-01T12:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 0,
      latestUpdatedAt: null
    })
  })

  it('书签不计入 pendingPushCount 与 localSyncableCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          bookmark('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId, '2026-03-01T00:00:00.000Z'),
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-03-01T00:00:00.000Z')
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(result.localSyncableCount).toBe(1)
    expect(result.localCount).toBe(2)
    expect(aggregateOwnerSyncCountsMock).toHaveBeenCalledWith(accountId, {
      lastPushedAt: '2026-02-01T12:00:00.000Z'
    })
  })

  it('updatedAt > lastPushedAt 才计入 pendingPushCount（同毫秒不计）', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          excerpt('11111111-1111-4111-8111-111111111111', accountId, '2026-02-01T00:00:00.000Z'),
          excerpt('22222222-2222-4222-8222-222222222222', accountId, '2026-02-01T12:00:00.000Z'),
          excerpt('33333333-3333-4333-8333-333333333333', accountId, '2026-02-01T12:00:01.000Z')
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(result.localSyncableCount).toBe(3)
  })

  it('有水位时待推软删墓碑计入 pendingPush；syncable 不含软删', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        const soft = excerpt(
          'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          accountId,
          '2026-03-01T00:00:00.000Z'
        )
        return [{ ...soft, deletedAt: '2026-03-01T00:00:00.000Z' }]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(result.localSyncableCount).toBe(0)
    expect(aggregateOwnerSyncCountsMock).toHaveBeenCalledWith(accountId, {
      lastPushedAt: '2026-02-01T12:00:00.000Z'
    })
  })

  it('无水位时软删墓碑不计 pending；活跃摘录仍全计', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        const soft = excerpt(
          'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          accountId,
          '2026-03-01T00:00:00.000Z'
        )
        return [
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-03-01T00:00:00.000Z'),
          { ...soft, deletedAt: '2026-03-01T00:00:00.000Z' }
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(aggregateOwnerSyncCountsMock).toHaveBeenCalledWith(accountId, {})
  })

  it('无水位且仅软删墓碑：pending=0（空库退出不被拦）', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        const soft = excerpt(
          'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          accountId,
          '2026-03-01T00:00:00.000Z'
        )
        return [{ ...soft, deletedAt: '2026-03-01T00:00:00.000Z' }]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(0)
    expect(result.localSyncableCount).toBe(0)
  })

  it('localProfile 桶摘录计入 localSyncableCount 不计入 pendingPushCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-01-01T00:00:00.000Z')
        ]
      }
      if (ownerId === localProfileId) {
        return [
          excerpt(
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            localProfileId,
            '2026-03-01T00:00:00.000Z'
          )
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // 账号桶摘录早于水位 → pending 0；localProfile 摘录仍进 localSyncable
    expect(result.pendingPushCount).toBe(0)
    expect(result.localSyncableCount).toBe(2)
    expect(result.localProfileSyncableCount).toBe(1)
  })

  it('未登录：pendingPushCount=0，localSyncableCount 计 localProfile 摘录', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    wireOwnerListMocks(() => [
      excerpt('cccccccc-cccc-4ccc-8ccc-cccccccccccc', localProfileId, '2026-03-01T00:00:00.000Z'),
      bookmark('dddddddd-dddd-4ddd-8ddd-dddddddddddd', localProfileId, '2026-03-01T00:00:00.000Z')
    ])

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.pendingPushCount).toBe(0)
    expect(result.localSyncableCount).toBe(1)
    expect(result.localProfileSyncableCount).toBe(1)
  })

  it('远端状态失败仍返回本机五类计数（含偏好/图）并标记 remoteStatusUnknown', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-03-01T00:00:00.000Z')
        ]
      }
      if (ownerId === localProfileId) {
        return [
          excerpt(
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            localProfileId,
            '2026-03-01T00:00:00.000Z'
          )
        ]
      }
      return []
    })
    countByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === accountId ? 1 : ownerId === localProfileId ? 1 : 0
    )
    countDistinctReadySha256Mock.mockResolvedValue(3)
    fetchRemoteSyncStatusMock.mockRejectedValue(new Error('remote down'))

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.remoteStatusUnknown).toBe(true)
    expect(result.pendingPushCount).toBe(1)
    expect(result.localProfileSyncableCount).toBe(1)
    expect(result.localSyncableCount).toBe(2)
    expect(result.localOnlyPreferenceCount).toBe(2)
    expect(result.readyImageCount).toBe(3)
  })

  it('includeRemote:false → 零网络远端；remoteSkipped；不调 fetchRemoteSyncStatus', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [
      excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-03-01T00:00:00.000Z')
    ])
    fetchRemoteSyncStatusMock.mockClear()

    const result = await handleGetSyncStatus({ includeRemote: false })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.remoteSkipped).toBe(true)
    expect(result.localCount).toBeGreaterThanOrEqual(0)
    expect(fetchRemoteSyncStatusMock).not.toHaveBeenCalled()
  })

  it('亲写偏好两桶合计；ready 图走只读 distinct 计数', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    countByOwnerMock.mockResolvedValue(1)
    countDistinctReadySha256Mock.mockResolvedValue(4)

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.localOnlyPreferenceCount).toBe(2)
    expect(result.readyImageCount).toBe(4)
    expect(countByOwnerMock).toHaveBeenCalledTimes(2)
    expect(countDistinctReadySha256Mock).toHaveBeenCalledOnce()
    expect(listAllByOwnerIdMock).toHaveBeenCalled()
  })
})
