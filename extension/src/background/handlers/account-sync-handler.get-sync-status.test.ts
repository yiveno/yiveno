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

const {
  countByOwnerMock,
  getForSyncMock,
  listBookmarkNotesMock,
  countDistinctReadySha256Mock,
  listAllByOwnerIdMock
} = vi.hoisted(() => {
  return {
    countByOwnerMock: vi.fn(async (_ownerId: string): Promise<number> => 0),
    getForSyncMock: vi.fn(async (_ownerId: string): Promise<unknown> => null),
    listBookmarkNotesMock: vi.fn(
      async (_ownerId: string, _options?: { includeDeleted?: boolean }): Promise<unknown[]> => []
    ),
    countDistinctReadySha256Mock: vi.fn(async (_items: unknown[]): Promise<number> => 0),
    listAllByOwnerIdMock: vi.fn(async (_ownerId: string): Promise<unknown[]> => [])
  }
})

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: countByOwnerMock,
    getForSync: getForSyncMock
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listByOwner: listBookmarkNotesMock
  }
}))

// ADR-034：GET_SYNC_STATUS 并入 note entry 计数；空库替身与生产 listByOwner 契约一致
vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    countDistinctReadySha256ForItems: countDistinctReadySha256Mock,
    listRefsByOwner: vi.fn(async () => []),
    listBlobsByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/application/sync/media-byte-sync', () => ({
  isMediaQuotaBlocked: vi.fn(() => false)
}))

vi.mock('@/application/sync/media-upload-queue', () => ({
  snapshotMediaUploadingSha256: vi.fn(() => new Set()),
  kickMediaUploadQueue: vi.fn(),
  flushMediaUploadQueueForSignOut: vi.fn(async () => ({
    syncDisabled: false,
    privacyBlocked: false,
    notPro: false,
    quotaBlocked: false
  }))
}))

vi.mock('@/application/sync/wait-media-queues-for-sync', () => ({
  waitMediaQueuesForUserSync: vi.fn(async () => ({ ok: true, initialTotal: 0 }))
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  enforceSyncRequiresPro: vi.fn(),
  isProActiveFromSnapshot: vi.fn(async () => true),
  clearSubscriptionSnapshot: vi.fn()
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

function bookmark(
  id: string,
  ownerId: string,
  updatedAt: string,
  options?: { url?: string; note?: string; deletedAt?: string | null }
): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'bookmark',
    payload: {
      title: 't',
      url: options?.url ?? 'https://example.com/b',
      domain: 'example.com',
      chromeBookmarkId: '1'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(options?.note != null ? { note: options.note } : {})
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: options?.deletedAt ?? null
  }
}

/** mock listByOwner：未传 includeDeleted 时剔除墓碑（与仓库默认一致）。 */
function filterNotesMockByIncludeDeleted<T extends { deletedAt?: string | null }>(
  rows: T[],
  options?: { includeDeleted?: boolean }
): T[] {
  if (options?.includeDeleted === true) return rows
  return rows.filter(row => row.deletedAt == null)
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
      const pendingItems = all.filter(item => {
        if (item.type !== 'text_excerpt') return false
        if (item.deletedAt != null) {
          return Boolean(options.lastPushedAt) && item.updatedAt > options.lastPushedAt!
        }
        return !options.lastPushedAt || item.updatedAt > options.lastPushedAt
      })
      const oldestPendingUpdatedAt =
        pendingItems.length === 0
          ? null
          : pendingItems.reduce(
              (min, item) => (item.updatedAt < min ? item.updatedAt : min),
              pendingItems[0]!.updatedAt
            )
      return {
        total: active.length,
        syncable: syncable.length,
        pendingPush,
        bookmarkNote,
        oldestPendingUpdatedAt
      }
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
    getForSyncMock.mockResolvedValue(null)
    listBookmarkNotesMock.mockResolvedValue([])
    countByOwnerMock.mockResolvedValue(0)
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
    fetchRemoteSyncStatusMock.mockRejectedValue(new Error('remote down'))

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.remoteStatusUnknown).toBe(true)
    expect(result.pendingPushCount).toBe(1)
    expect(result.localProfileSyncableCount).toBe(1)
    expect(result.localSyncableCount).toBe(2)
    expect(result.localOnlyPreferenceCount).toBe(2)
    expect(result.pendingPreferenceCount).toBe(0)
    expect(result.pendingBookmarkNoteCount).toBe(0)
    expect(result.localProfilePreferenceCount).toBe(1)
    expect(result.pendingImageCount).toBe(0)
    expect(result.localProfileImageCount).toBe(0)
    expect(result.unpreservableImageCount).toBe(0)
    expect(result.readyImageCount).toBe(0)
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

  it('亲写偏好两桶合计；无 ready 图时三计数为 0', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    countByOwnerMock.mockResolvedValue(1)

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.localOnlyPreferenceCount).toBe(2)
    expect(result.localProfilePreferenceCount).toBe(1)
    expect(result.pendingImageCount).toBe(0)
    expect(result.localProfileImageCount).toBe(0)
    expect(result.unpreservableImageCount).toBe(0)
    expect(result.readyImageCount).toBe(0)
    // 两桶存在计数复用 preferenceCounts，不再对 localProfile 重读
    expect(countByOwnerMock).toHaveBeenCalledTimes(2)
    expect(listAllByOwnerIdMock).toHaveBeenCalled()
  })

  it('未回填 clues.note：账号桶合成进 pendingBookmarkNoteCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getSyncPrefsMock.mockResolvedValue({
      enabled: false,
      assetLastPushedAt: undefined
    })
    listBookmarkNotesMock.mockResolvedValue([])
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          bookmark('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId, '2026-03-01T00:00:00.000Z', {
            url: 'https://example.com/legacy-note',
            note: 'legacy account note'
          })
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingBookmarkNoteCount).toBe(1)
    expect(result.localProfileBookmarkNoteCount).toBe(0)
  })

  it('未回填 clues.note：assetLastPushedAt 严大于书签 updatedAt 仍计 pending', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      // 亲写偏好已推进水位；旧备份书签 updatedAt 更早 → 合成行不得漏报
      assetLastPushedAt: '2026-06-01T00:00:00.000Z'
    })
    listBookmarkNotesMock.mockResolvedValue([])
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          bookmark('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId, '2026-03-01T00:00:00.000Z', {
            url: 'https://example.com/stale-note',
            note: 'old bookmark note'
          })
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingBookmarkNoteCount).toBe(1)
  })

  it('未回填 clues.note：localProfile 桶合成进 localProfileBookmarkNoteCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    listBookmarkNotesMock.mockResolvedValue([])
    wireOwnerListMocks(ownerId => {
      if (ownerId === localProfileId) {
        return [
          bookmark(
            'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            localProfileId,
            '2026-03-01T00:00:00.000Z',
            {
              url: 'https://example.com/lp-note',
              note: 'legacy local note'
            }
          )
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingBookmarkNoteCount).toBe(0)
    expect(result.localProfileBookmarkNoteCount).toBe(1)
  })

  it('同 urlKey 已有墓碑/已回填 → 未回填合成不重计不复活', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPushedAt: '2026-04-01T00:00:00.000Z'
    })
    const url = 'https://example.com/tomb'
    listBookmarkNotesMock.mockImplementation(
      async (ownerId: string, options?: { includeDeleted?: boolean }) => {
        if (ownerId !== accountId) return []
        return filterNotesMockByIncludeDeleted(
          [
            {
              id: `${accountId}\0${url}`,
              ownerId: accountId,
              urlKey: url,
              url,
              note: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-02-01T00:00:00.000Z',
              deletedAt: '2026-02-01T00:00:00.000Z'
            }
          ],
          options
        )
      }
    )
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          bookmark('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId, '2026-05-01T00:00:00.000Z', {
            url,
            note: 'should not revive'
          })
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // 墓碑 updatedAt 未过水位 → pending 0；合成不得把 clues.note 再计一次
    expect(result.pendingBookmarkNoteCount).toBe(0)
  })

  it('localProfile 附注墓碑 + 同 urlKey clues.note → 不复活重计', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    const url = 'https://example.com/lp-tomb'
    listBookmarkNotesMock.mockImplementation(
      async (ownerId: string, options?: { includeDeleted?: boolean }) => {
        if (ownerId !== localProfileId) return []
        return filterNotesMockByIncludeDeleted(
          [
            {
              id: `${localProfileId}\0${url}`,
              ownerId: localProfileId,
              urlKey: url,
              url,
              note: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-02-01T00:00:00.000Z',
              deletedAt: '2026-02-01T00:00:00.000Z'
            }
          ],
          options
        )
      }
    )
    wireOwnerListMocks(ownerId => {
      if (ownerId === localProfileId) {
        return [
          bookmark(
            'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            localProfileId,
            '2026-05-01T00:00:00.000Z',
            {
              url,
              note: 'should not revive on localProfile'
            }
          )
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.localProfileBookmarkNoteCount).toBe(0)
    expect(listBookmarkNotesMock).toHaveBeenCalledWith(localProfileId, { includeDeleted: true })
  })

  it('仅剩存活附注时 hasClearableLocalResidue 为真', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    listBookmarkNotesMock.mockImplementation(
      async (ownerId: string, options?: { includeDeleted?: boolean }) => {
        if (ownerId !== accountId) return []
        return filterNotesMockByIncludeDeleted(
          [
            {
              id: `${accountId}\0https://example.com/only-note`,
              ownerId: accountId,
              urlKey: 'https://example.com/only-note',
              url: 'https://example.com/only-note',
              note: 'residue',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-03-01T00:00:00.000Z',
              deletedAt: null as string | null
            }
          ],
          options
        )
      }
    )

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.localCount).toBe(0)
    expect(result.hasClearableLocalResidue).toBe(true)
  })

  it('localProfile 仅剩附注墓碑时 hasClearableLocalResidue 为真', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    listBookmarkNotesMock.mockImplementation(
      async (ownerId: string, options?: { includeDeleted?: boolean }) => {
        if (ownerId !== localProfileId) return []
        return filterNotesMockByIncludeDeleted(
          [
            {
              id: `${localProfileId}\0https://example.com/lp-only-tomb`,
              ownerId: localProfileId,
              urlKey: 'https://example.com/lp-only-tomb',
              url: 'https://example.com/lp-only-tomb',
              note: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-02-01T00:00:00.000Z',
              deletedAt: '2026-02-01T00:00:00.000Z'
            }
          ],
          options
        )
      }
    )

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.localProfileBookmarkNoteCount).toBe(0)
    expect(result.hasClearableLocalResidue).toBe(true)
  })

  it('账号偏好/附注相对 asset 水位计 pending；已同步不计', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      lastPushedAt: '2026-02-01T12:00:00.000Z',
      assetLastPushedAt: '2026-02-01T00:00:00.000Z'
    })
    getForSyncMock.mockResolvedValue({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ownerId: accountId,
      kind: 'statement',
      text: 'prefer dark',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    })
    listBookmarkNotesMock.mockImplementation(
      async (ownerId: string, options?: { includeDeleted?: boolean }) => {
        if (ownerId !== accountId) return []
        return filterNotesMockByIncludeDeleted(
          [
            {
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              ownerId: accountId,
              urlKey: 'https://example.com/a',
              url: 'https://example.com/a',
              note: 'n',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-02-01T00:00:00.000Z',
              deletedAt: null as string | null
            }
          ],
          options
        )
      }
    )

    const synced = await handleGetSyncStatus()
    expect(synced.ok).toBe(true)
    if (!synced.ok) return
    expect(synced.pendingPreferenceCount).toBe(0)
    expect(synced.pendingBookmarkNoteCount).toBe(0)

    getForSyncMock.mockResolvedValue({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ownerId: accountId,
      kind: 'statement',
      text: 'prefer dark',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z'
    })
    listBookmarkNotesMock.mockImplementation(
      async (ownerId: string, options?: { includeDeleted?: boolean }) => {
        if (ownerId !== accountId) return []
        return filterNotesMockByIncludeDeleted(
          [
            {
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              ownerId: accountId,
              urlKey: 'https://example.com/a',
              url: 'https://example.com/a',
              note: 'n',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-03-01T00:00:00.000Z',
              deletedAt: null as string | null
            }
          ],
          options
        )
      }
    )
    const pending = await handleGetSyncStatus()
    expect(pending.ok).toBe(true)
    if (!pending.ok) return
    expect(pending.pendingPreferenceCount).toBe(1)
    expect(pending.pendingBookmarkNoteCount).toBe(1)
  })

  it('blocked=true：存活偏好计 pending（不得当已同步）', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      assetLastPushedAt: '2026-03-01T00:00:00.000Z',
      assetPreferenceMergeBlocked: true
    })
    getForSyncMock.mockResolvedValue({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ownerId: accountId,
      kind: 'statement',
      text: 'prefer dark',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z'
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPreferenceCount).toBe(1)
    expect(result.assetPreferenceMergeBlocked).toBe(true)
  })

  it('缺新字段不得被消费方当 0：handler 必返回 pending 字段', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])
    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(typeof result.pendingPreferenceCount).toBe('number')
    expect(typeof result.pendingBookmarkNoteCount).toBe('number')
    expect(typeof result.localProfilePreferenceCount).toBe('number')
    expect(typeof result.localProfileBookmarkNoteCount).toBe('number')
  })
})
