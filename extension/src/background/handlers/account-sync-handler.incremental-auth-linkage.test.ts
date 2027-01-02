/**
 * 增量同步 catch：401 formal remap / 403 pro_required 关同步联动（I2）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  setSyncPrefsMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  requireAccessTokenMock,
  maybeEnqueueFormalSession401RemapMock,
  enforceSyncRequiresProMock,
  patchSyncRuntimeMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  setSyncPrefsMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  requireAccessTokenMock: vi.fn(),
  maybeEnqueueFormalSession401RemapMock: vi.fn(),
  enforceSyncRequiresProMock: vi.fn(),
  patchSyncRuntimeMock: vi.fn()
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
  patchSyncRuntime: patchSyncRuntimeMock,
  settleSyncRuntimeSuccess: vi.fn(async () => ({
    state: 'idle' as const,
    lastCompletedAt: new Date().toISOString()
  })),
  setSyncRuntime: vi.fn(),
  resetSyncRuntimeToDefault: vi.fn(async () => ({ state: 'idle' as const })),
  watchSyncRuntimeStorage: vi.fn(() => () => undefined)
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: vi.fn(async () => ({ noticeAckedVersion: 1 }))
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: vi.fn(),
  isProActiveFromSnapshot: vi.fn(async () => true),
  refreshSubscriptionSnapshot: vi.fn(),
  enforceSyncRequiresPro: (...args: unknown[]) => enforceSyncRequiresProMock(...args)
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

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(async () => 0),
    listAllByOwnerId: vi.fn(async () => []),
    listByOwnerUpdatedAfter: vi.fn(async () => []),
    aggregateOwnerSyncCounts: vi.fn(async () => ({
      total: 0,
      syncable: 0,
      pendingPush: 0,
      bookmarkNote: 0
    })),
    replaceOwnerItems: vi.fn(async () => 0),
    putMany: vi.fn(async () => undefined),
    getById: vi.fn(async () => null)
  }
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

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    countDistinctReadySha256ForItems: vi.fn(async () => 0)
  }
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({
    orphanBucketCount: 0,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: []
  }))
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
  replaceRemoteWithLocalItems: vi.fn(async () => ({ written: 0, backupId: 'b1' })),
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
  ensureMemoryCloudSyncAlarm: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/application/auth/formal-session-401-remap', () => ({
  maybeEnqueueFormalSession401Remap: (...args: unknown[]) =>
    maybeEnqueueFormalSession401RemapMock(...args)
}))

vi.mock('@/background/handlers/account-sync-shared', async () => {
  const actual = await vi.importActual<typeof import('@/background/handlers/account-sync-shared')>(
    '@/background/handlers/account-sync-shared'
  )
  return {
    ...actual,
    requireAccessToken: requireAccessTokenMock,
    parseCloudItems: actual.parseCloudItems
  }
})

import { resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  handleIncrementalMemorySync,
  resetMemorySyncLifecycleForTests
} from '@/background/handlers/account-sync-handler'
import { FetchFailureError, httpFetchFailure } from '@/infrastructure/logging/fetch-failure'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

describe('增量同步 401/403 止血联动', () => {
  let syncPrefsState: {
    enabled: boolean
    lastPulledAt?: string
    lastPushedAt?: string
  }

  beforeEach(() => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    resetMemorySyncLifecycleForTests()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-sync-auth-linkage' } })
    syncPrefsState = { enabled: true, lastPulledAt: '2026-01-01T00:00:00.000Z' }

    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z',
      schemaVersion: 1
    })
    requireAccessTokenMock.mockResolvedValue({
      accessToken: 'at',
      userId: accountId
    })
    getSyncPrefsMock.mockImplementation(async () => ({ ...syncPrefsState }))
    patchSyncPrefsMock.mockImplementation(async patch => {
      syncPrefsState = { ...syncPrefsState, ...patch }
      return { ...syncPrefsState }
    })
    setSyncPrefsMock.mockImplementation(async prefs => {
      syncPrefsState = { ...prefs }
      return { ...syncPrefsState }
    })
    patchSyncRuntimeMock.mockResolvedValue({ state: 'error' })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })
    maybeEnqueueFormalSession401RemapMock.mockResolvedValue(true)
    enforceSyncRequiresProMock.mockResolvedValue(undefined)
  })

  it('pull 401 → maybeEnqueueFormalSession401Remap 恰一次；不关同步（不调 enforce）', async () => {
    const err = httpFetchFailure('http://localhost/api/memory/sync/pull', 401, 'invalid_token')
    pullRemoteMemoryItemsMock.mockRejectedValue(err)

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(maybeEnqueueFormalSession401RemapMock).toHaveBeenCalledTimes(1)
    expect(maybeEnqueueFormalSession401RemapMock).toHaveBeenCalledWith(err)
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
    expect(syncPrefsState.enabled).toBe(true)
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ lastPushedAt: expect.any(String) })
    )
  })

  it('403 pro_required → enforceSyncRequiresPro({ serverProRequired: true })；不 remap', async () => {
    const err = httpFetchFailure('http://localhost/api/memory/sync/pull', 403, 'pro_required')
    pullRemoteMemoryItemsMock.mockRejectedValue(err)

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(enforceSyncRequiresProMock).toHaveBeenCalledTimes(1)
    expect(enforceSyncRequiresProMock).toHaveBeenCalledWith({ serverProRequired: true })
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
  })

  it('403 owner_mismatch → 不 remap、不 enforce、不清会话不关同步', async () => {
    const err = httpFetchFailure('http://localhost/api/memory/sync/pull', 403, 'owner_mismatch')
    pullRemoteMemoryItemsMock.mockRejectedValue(err)

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
    expect(syncPrefsState.enabled).toBe(true)
  })

  it('5xx → 不 remap、不 enforce', async () => {
    const err = httpFetchFailure('http://localhost/api/memory/sync/pull', 500, 'http_500')
    pullRemoteMemoryItemsMock.mockRejectedValue(err)

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
  })

  it('离线网络错误 → 不 remap、不 enforce', async () => {
    pullRemoteMemoryItemsMock.mockRejectedValue(
      new FetchFailureError({
        failureKind: 'network',
        url: 'http://localhost/api/memory/sync/pull',
        message: 'Failed to fetch'
      })
    )

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
  })
})
