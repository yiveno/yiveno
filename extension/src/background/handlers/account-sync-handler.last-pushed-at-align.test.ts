/**
 * 对齐成功后 lastPushedAt 推进：避免卸载警告把已在云端的摘录算成 pending。
 * 覆盖：replace-with-remote / 开启同步对齐 / 对齐出站失败不推进。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getAuthSessionMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  setSyncPrefsMock,
  getPrivacyPrefsMock,
  isProActiveFromSnapshotMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  aggregateOwnerSyncCountsMock,
  replaceOwnerItemsMock,
  putManyMock,
  purgeOwnerLocalDataMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  replaceRemoteWithLocalItemsMock,
  ensureMemoryCloudSyncAlarmMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getAuthSessionMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  setSyncPrefsMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  isProActiveFromSnapshotMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  aggregateOwnerSyncCountsMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  putManyMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  clearAuthSession: vi.fn(),
  getAuthSession: getAuthSessionMock,
  setAuthSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: vi.fn(async () => ({
    deviceToken: 'ydt_' + 'a'.repeat(64),
    deviceId: '33333333-3333-4333-8333-333333333333',
    userId: '22222222-2222-4222-8222-222222222222',
    createdAt: '2026-01-01T00:00:00.000Z'
  })),
  clearDeviceSession: vi.fn(),
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: vi.fn(),
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  setSyncPrefs: setSyncPrefsMock,
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: vi.fn(async () => ({ state: 'idle' as const })),
  patchSyncRuntime: vi.fn(async (patch: Record<string, unknown>) => ({
    state: 'idle' as const,
    ...patch
  })),
  settleSyncRuntimeSuccess: vi.fn(async () => ({
    state: 'idle' as const,
    lastCompletedAt: new Date().toISOString()
  })),
  setSyncRuntime: vi.fn(),
  resetSyncRuntimeToDefault: vi.fn(async () => ({ state: 'idle' as const })),
  watchSyncRuntimeStorage: vi.fn(() => () => undefined)
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({
    orphanBucketCount: 0,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: []
  }))
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: vi.fn(async () => 0),
    getForSync: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

// ADR-034：GET_SYNC_STATUS 并入 note entry；空库替身
vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    countDistinctReadySha256ForItems: vi.fn(async () => 0),
    listRefsByOwner: vi.fn(async () => []),
    listBlobsByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/application/sync/media-byte-sync', () => ({
  clearMediaUploadBackoffForUserRetry: vi.fn(async () => undefined),
  isMediaQuotaBlocked: vi.fn(() => false)
}))

vi.mock('@/application/sync/media-byte-sync-pull', () => ({
  runMediaRefPullRound: vi.fn()
}))

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: vi.fn(),
  snapshotMediaUploadingSha256: vi.fn(() => new Set())
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: vi.fn()
}))

vi.mock('@/application/sync/wait-media-queues-for-sync', () => ({
  waitMediaQueuesForUserSync: vi.fn(async () => ({ ok: true, initialTotal: 0 }))
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: vi.fn(),
  isProActiveFromSnapshot: isProActiveFromSnapshotMock,
  refreshSubscriptionSnapshot: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(async () => 0),
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
    aggregateOwnerSyncCounts: aggregateOwnerSyncCountsMock,
    replaceOwnerItems: replaceOwnerItemsMock,
    putMany: putManyMock,
    getById: vi.fn(async () => null)
  }
}))

vi.mock('@/application/identity/owner-bucket-migration-service', () => ({
  remapOwnerBucket: vi.fn(async () => ({
    remappedItems: 0,
    remappedRegionPreviews: 0,
    remappedPortraitFacts: 0,
    remappedPagePreviews: 0,
    remappedBehaviorStats: 0,
    remappedMemoryNotes: 0,
    remappedMemoryNotesMeta: 0,
    remappedMemoryNoteEmbeddings: 0,
    clearedDreamingDuplicateGroups: 0,
    clearedMemoryLinkStatus: 0,
    remappedMediaRefs: 0,
    remappedMediaBlobs: 0,
    remappedUserPreferences: 0,
    remappedBookmarkNoteAnnotations: 0
  }))
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/application/sync/preference-asset-sync', () => ({
  alignPreferenceAssets: vi.fn(async () => ({ ok: true })),
  runIncrementalPreferenceAssetSync: vi.fn(async () => ({ ok: true })),
  hasAssetPrivacyAck: vi.fn(async () => true)
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  pushRemoteMemoryItems: pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock,
  pullRemoteSyncAssets: vi.fn(async () => ({ preference: null, bookmarkNotes: [] })),
  pushRemoteSyncAssets: vi.fn(async () => ({
    written: { writtenPreferences: 0, writtenBookmarkNotes: 0 }
  }))
}))

vi.mock('@/infrastructure/messaging/memory-sync-push-resilient', async () => {
  const actual = await vi.importActual<
    typeof import('@/infrastructure/messaging/memory-sync-push-resilient')
  >('@/infrastructure/messaging/memory-sync-push-resilient')
  return {
    ...actual,
    pushRemoteMemoryItemsResilient: async (
      accessToken: string,
      items: unknown[],
      options?: unknown
    ) => {
      const result = (await pushRemoteMemoryItemsMock(accessToken, items, options)) as {
        written: number
      }
      return {
        written: result.written,
        pushedItems: [...(items as object[])],
        isolated: []
      }
    }
  }
})

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/auth/extension-oauth', () => ({
  refreshAuthSession: vi.fn(),
  refreshAuthProfileFields: vi.fn()
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  clearAuthValidationTimestamp: vi.fn(),
  revalidateAuthSession: vi.fn()
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: vi.fn(),
  registerExtensionUninstallRevoke: vi.fn()
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteLoginPage: vi.fn()
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { PRIVACY_NOTICE_VERSION } from '@/core/identity/privacy-prefs'
import {
  handleGetSyncStatus,
  handleSetSyncEnabled,
  handleSyncMergeLocalAndRemote,
  handleSyncReplaceWithRemote
} from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

function excerpt(id: string, ownerId: string, updatedAt: string, selectedText = 'x'): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt',
    payload: {
      selectedText,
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

describe('对齐后 lastPushedAt 推进（卸载警告假阳性）', () => {
  let syncPrefsState: {
    enabled: boolean
    lastPulledAt?: string
    lastPushedAt?: string
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-last-pushed-align' } })
    syncPrefsState = { enabled: false }

    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z',
      schemaVersion: 1
    })
    getAuthSessionMock.mockResolvedValue({
      accessToken: 'at',
      refreshToken: 'rt',
      userId: accountId,
      expiresAt: Math.floor(Date.now() / 1000) + 3600
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getSyncPrefsMock.mockImplementation(async () => ({ ...syncPrefsState }))
    patchSyncPrefsMock.mockImplementation(async patch => {
      syncPrefsState = { ...syncPrefsState, ...patch }
      return { ...syncPrefsState }
    })
    setSyncPrefsMock.mockImplementation(async prefs => {
      syncPrefsState = { ...prefs }
      return { ...syncPrefsState }
    })
    listAllByOwnerIdMock.mockResolvedValue([])
    // GET_SYNC_STATUS：活跃 > 水位 / 无水位全计；软删仅水位存在时计
    aggregateOwnerSyncCountsMock.mockImplementation(
      async (ownerId: string, options: { lastPushedAt?: string } = {}) => {
        const all = (await listAllByOwnerIdMock(ownerId)) as MemoryItem[]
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
    listByOwnerUpdatedAfterMock.mockImplementation(async (ownerId: string, after: string) => {
      const items = (await listAllByOwnerIdMock(ownerId)) as MemoryItem[]
      return items.filter(item => item.updatedAt >= after)
    })
    replaceOwnerItemsMock.mockImplementation(
      async (_ownerId: string, items: MemoryItem[]) => items.length
    )
    putManyMock.mockResolvedValue(undefined)
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 0 })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })
    pullRemoteMemoryItemsMock.mockResolvedValue([])
  })

  it('replace-with-remote 拉回后 GET_SYNC_STATUS.pendingPushCount 为 0', async () => {
    const remoteItems = [
      excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-02-01T00:00:00.000Z', 'r1'),
      excerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId, '2026-03-01T00:00:00.000Z', 'r2'),
      excerpt('cccccccc-cccc-4ccc-8ccc-cccccccccccc', accountId, '2026-03-15T00:00:00.000Z', 'r3'),
      excerpt('dddddddd-dddd-4ddd-8ddd-dddddddddddd', accountId, '2026-04-01T00:00:00.000Z', 'r4')
    ]
    pullRemoteMemoryItemsMock.mockResolvedValue(remoteItems)
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 4,
      latestUpdatedAt: '2026-04-01T00:00:00.000Z'
    })

    const replaced = await handleSyncReplaceWithRemote()
    expect(replaced).toEqual({ ok: true, written: 4 })
    expect(syncPrefsState.lastPushedAt).toBeTruthy()

    // 拉回后本机已有 4 条；水位已推进 → pending 应为 0
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return remoteItems
      return []
    })

    const status = await handleGetSyncStatus()
    expect(status.ok).toBe(true)
    if (!status.ok) return
    expect(status.pendingPushCount).toBe(0)
    expect(status.localSyncableCount).toBe(4)
  })

  it('开启同步对齐（云端有数、本机空）后 pending=0；再新增 1 条 → pending=1', async () => {
    const remoteItems = [
      excerpt(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        accountId,
        '2026-02-01T00:00:00.000Z',
        'cloud-1'
      ),
      excerpt(
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        accountId,
        '2026-03-01T00:00:00.000Z',
        'cloud-2'
      )
    ]

    // SET_SYNC_ENABLED 先 GET_SYNC_STATUS：本机空、云端有数
    listAllByOwnerIdMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 2,
      latestUpdatedAt: '2026-03-01T00:00:00.000Z'
    })
    pullRemoteMemoryItemsMock.mockResolvedValue(remoteItems)

    // replace-with-remote 写本机后，后续 GET_SYNC_STATUS 应看到拉回条目
    replaceOwnerItemsMock.mockImplementation(async (_ownerId: string, items: MemoryItem[]) => {
      listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
        if (ownerId === accountId) return items
        return []
      })
      return items.length
    })

    const enabled = await handleSetSyncEnabled(true)
    expect(enabled.ok).toBe(true)
    if (!enabled.ok) return
    expect(syncPrefsState.enabled).toBe(true)
    expect(syncPrefsState.lastPushedAt).toBeTruthy()

    const statusAfterAlign = await handleGetSyncStatus()
    expect(statusAfterAlign.ok).toBe(true)
    if (!statusAfterAlign.ok) return
    expect(statusAfterAlign.pendingPushCount).toBe(0)

    const pushedAt = syncPrefsState.lastPushedAt!
    const newerAt = new Date(Date.parse(pushedAt) + 1000).toISOString()
    const localNew = excerpt(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      accountId,
      newerAt,
      'local-new'
    )
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [...remoteItems, localNew]
      return []
    })

    const statusAfterAdd = await handleGetSyncStatus()
    expect(statusAfterAdd.ok).toBe(true)
    if (!statusAfterAdd.ok) return
    expect(statusAfterAdd.pendingPushCount).toBe(1)
    expect(statusAfterAdd.localSyncableCount).toBe(3)
  })

  it('P1-3：merge 成功 lastPulledAt 取云端同步面 max updated_at', async () => {
    const localItem = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-02-01T00:00:00.000Z',
      'local'
    )
    const remoteItem = excerpt(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      accountId,
      '2026-05-01T00:00:00.000Z',
      'remote'
    )
    listAllByOwnerIdMock.mockResolvedValue([localItem])
    pullRemoteMemoryItemsMock.mockResolvedValue([remoteItem])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 2,
      latestUpdatedAt: '2026-05-01T00:00:00.000Z'
    })
    replaceRemoteWithLocalItemsMock.mockResolvedValue({ written: 2, backupId: 'bak' })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'))
    const merged = await handleSyncMergeLocalAndRemote()
    expect(merged.ok).toBe(true)
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        lastPulledAt: '2026-05-01T00:00:00.000Z',
        lastPushedAt: '2026-12-01T00:00:00.000Z'
      })
    )
    vi.useRealTimers()
  })

  it('对齐推送失败时 lastPushedAt 不推进', async () => {
    const localItem = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-02-01T00:00:00.000Z',
      'local'
    )
    const remoteItem = excerpt(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      accountId,
      '2026-03-01T00:00:00.000Z',
      'remote'
    )
    listAllByOwnerIdMock.mockResolvedValue([localItem])
    pullRemoteMemoryItemsMock.mockResolvedValue([remoteItem])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 1,
      latestUpdatedAt: '2026-03-01T00:00:00.000Z'
    })
    replaceRemoteWithLocalItemsMock.mockRejectedValue(new Error('push_failed'))

    const merged = await handleSyncMergeLocalAndRemote()
    expect(merged.ok).toBe(false)
    expect(syncPrefsState.lastPushedAt).toBeUndefined()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()

    // pending 仍按无水位计：本机账号桶摘录全量待推
    const status = await handleGetSyncStatus()
    expect(status.ok).toBe(true)
    if (!status.ok) return
    expect(status.pendingPushCount).toBe(1)
  })
})
