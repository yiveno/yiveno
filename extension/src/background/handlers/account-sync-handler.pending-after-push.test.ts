/**
 * F-01：增量同步成功后 pendingPushCount 归零（真实水位回写 + 真实聚合口径；不 mock 水位）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PRIVACY_NOTICE_VERSION } from '@/core/identity/privacy-prefs'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getPrivacyPrefsMock,
  getDeviceSessionMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  getByIdMock,
  putManyMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  summarizeOrphanOwnerBucketsMock,
  listPrefOwnersMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  getByIdMock: vi.fn(),
  putManyMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  summarizeOrphanOwnerBucketsMock: vi.fn(),
  listPrefOwnersMock: vi.fn()
}))

const syncPrefsState = vi.hoisted(() => ({
  current: { enabled: true } as {
    enabled: boolean
    lastPushedAt?: string
    lastPulledAt?: string
  }
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  clearAccountBinding: vi.fn(),
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: async () => ({ ...syncPrefsState.current }),
  patchSyncPrefs: async (patch: Record<string, unknown>) => {
    syncPrefsState.current = { ...syncPrefsState.current, ...patch }
    return { ...syncPrefsState.current }
  },
  resetSyncPrefsToDefault: async () => {
    syncPrefsState.current = { enabled: false }
    return { ...syncPrefsState.current }
  },
  setSyncPrefs: async (prefs: typeof syncPrefsState.current) => {
    syncPrefsState.current = { ...prefs }
  }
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

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  enforceSyncRequiresPro: vi.fn(),
  isProActiveFromSnapshot: vi.fn(async () => true),
  clearSubscriptionSnapshot: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: vi.fn(),
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
    getById: getByIdMock,
    putMany: putManyMock,
    aggregateOwnerSyncCounts: async (ownerId: string, options: { lastPushedAt?: string } = {}) => {
      const all = (await listAllByOwnerIdMock(ownerId, { includeDeleted: true })) as Array<{
        type: string
        updatedAt: string
        deletedAt: string | null
        clues?: { note?: string }
      }>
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
  }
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
  replaceRemoteWithLocalItems: vi.fn(),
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

vi.mock('@/application/sync/preference-asset-sync', () => ({
  alignPreferenceAssets: vi.fn(async () => ({ ok: true })),
  runIncrementalPreferenceAssetSync: vi.fn(async () => ({ ok: true })),
  hasAssetPrivacyAck: vi.fn(async () => true)
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: summarizeOrphanOwnerBucketsMock
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: listPrefOwnersMock,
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

vi.mock('@/application/identity/login-migration', () => ({
  remapLocalProfileToAccountIfNoPendingExcerpts: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: vi.fn()
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

import {
  handleGetSyncStatus,
  handleIncrementalMemorySync
} from '@/background/handlers/account-sync-handler'
import type { MemoryItem } from '@/core/memory/memory-item'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'
const watermark = '2026-02-01T12:00:00.000Z'

function excerpt(id: string, updatedAt: string, deletedAt: string | null = null): MemoryItem {
  return {
    id,
    ownerId: accountId,
    sourceLocalProfileId: accountId,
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
    deletedAt
  }
}

describe('增量同步后 pendingPush 归零（F-01）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    syncPrefsState.current = { enabled: true, lastPushedAt: watermark }
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-01-01T00:00:00.000Z',
      schemaVersion: 1
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    summarizeOrphanOwnerBucketsMock.mockResolvedValue({
      orphanBucketCount: 0,
      orphanActiveCount: 0,
      orphanTotalCount: 0,
      orphanOwnerIds: []
    })
    listPrefOwnersMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    putManyMock.mockResolvedValue(undefined)
    getByIdMock.mockResolvedValue(null)
  })

  it('push 边界条目后水位=maxPushed；GET_SYNC_STATUS pending=0', async () => {
    const boundary = excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', watermark)
    const newer = excerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-02-01T12:00:01.000Z')
    const items = [boundary, newer]

    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) =>
      ownerId === accountId ? items : []
    )
    listByOwnerUpdatedAfterMock.mockImplementation(async (ownerId: string, after: string) =>
      ownerId === accountId ? items.filter(item => item.updatedAt >= after) : []
    )
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 2 })

    const before = await handleGetSyncStatus()
    expect(before.ok).toBe(true)
    if (before.ok) {
      // 仅 newer > 水位
      expect(before.pendingPushCount).toBe(1)
    }

    const sync = await handleIncrementalMemorySync()
    expect(sync.ok).toBe(true)
    if (sync.ok) {
      expect(sync.lastPushedAt).toBe('2026-02-01T12:00:01.000Z')
    }
    // 真实水位回写（非 mock 断言）
    expect(syncPrefsState.current.lastPushedAt).toBe('2026-02-01T12:00:01.000Z')

    const after = await handleGetSyncStatus()
    expect(after.ok).toBe(true)
    if (after.ok) {
      expect(after.pendingPushCount).toBe(0)
    }
  })

  it('恢复旧水位后 pendingPushCount 非零（F-02 备份水位）', async () => {
    const newer = excerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-03-01T00:00:00.000Z')
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) =>
      ownerId === accountId ? [newer] : []
    )
    syncPrefsState.current = {
      enabled: true,
      lastPushedAt: '2026-01-01T00:00:00.000Z'
    }
    const status = await handleGetSyncStatus()
    expect(status.ok).toBe(true)
    if (status.ok) {
      expect(status.pendingPushCount).toBe(1)
    }
  })

  it('toPush 为空且无旧水位：lastPushedAt 保持 undefined（不落墙钟）', async () => {
    syncPrefsState.current = { enabled: true }
    listAllByOwnerIdMock.mockResolvedValue([])
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })

    const sync = await handleIncrementalMemorySync()
    expect(sync.ok).toBe(true)
    if (sync.ok) {
      expect(sync.lastPushedAt).toBeUndefined()
    }
    expect(syncPrefsState.current.lastPushedAt).toBeUndefined()
  })

  it('P0-11：无水位 + push 500 → 水位仍缺失；pending 非 0', async () => {
    syncPrefsState.current = { enabled: true }
    const item = excerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-03-01T00:00:00.000Z')
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) =>
      ownerId === accountId ? [item] : []
    )
    listByOwnerUpdatedAfterMock.mockResolvedValue([item])
    const { httpFetchFailure } = await import('@/infrastructure/logging/fetch-failure')
    pushRemoteMemoryItemsMock.mockRejectedValue(
      httpFetchFailure('http://localhost/api/memory/sync/push', 500, 'http_500')
    )

    const before = await handleGetSyncStatus()
    expect(before.ok).toBe(true)
    if (before.ok) {
      expect(before.pendingPushCount).toBe(1)
    }

    const sync = await handleIncrementalMemorySync()
    expect(sync.ok).toBe(false)
    expect(syncPrefsState.current.lastPushedAt).toBeUndefined()

    const after = await handleGetSyncStatus()
    expect(after.ok).toBe(true)
    if (after.ok) {
      expect(after.pendingPushCount).toBe(1)
    }
  })

  it('P0-11：无 lastPulledAt + pull 500 → lastPulledAt 仍缺失', async () => {
    syncPrefsState.current = { enabled: true }
    listAllByOwnerIdMock.mockResolvedValue([])
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    const { httpFetchFailure } = await import('@/infrastructure/logging/fetch-failure')
    pullRemoteMemoryItemsMock.mockRejectedValue(
      httpFetchFailure('http://localhost/api/memory/sync/pull', 500, 'http_500')
    )
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })

    const sync = await handleIncrementalMemorySync()
    expect(sync.ok).toBe(false)
    expect(syncPrefsState.current.lastPulledAt).toBeUndefined()
  })
})
