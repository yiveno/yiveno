/**
 * T1–T3：增量 push 毒条目隔离、退避、pull 瞬时不连坐。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  setSyncPrefsMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsResilientMock,
  fetchRemoteSyncStatusMock,
  requireAccessTokenMock,
  maybeEnqueueFormalSession401RemapMock,
  enforceSyncRequiresProMock,
  patchSyncRuntimeMock,
  listByOwnerUpdatedAfterMock,
  listAllByOwnerIdMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  setSyncPrefsMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsResilientMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  requireAccessTokenMock: vi.fn(),
  maybeEnqueueFormalSession401RemapMock: vi.fn(),
  enforceSyncRequiresProMock: vi.fn(),
  patchSyncRuntimeMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: vi.fn(),
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: vi.fn()
}))

const clearPushBackoffAndDeadLettersForUserRetryMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  setSyncPrefs: setSyncPrefsMock,
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false })),
  clearMediaSyncBackoffFieldsInPrefs: vi.fn(async () => ({ enabled: true })),
  clearPushBackoffAndDeadLettersForUserRetry: (...args: unknown[]) =>
    clearPushBackoffAndDeadLettersForUserRetryMock(...args)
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
  getPrivacyPrefs: vi.fn(async () => ({ noticeAckedVersion: 6 }))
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
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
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

vi.mock('@/application/sync/media-byte-sync', () => ({
  clearMediaUploadBackoffForUserRetry: vi.fn(async () => undefined),
  kickMediaUploadQueue: vi.fn(),
  kickMediaDownloadQueue: vi.fn()
}))

vi.mock('@/application/sync/media-byte-sync-pull', () => ({
  runMediaRefPullRound: vi.fn(async () => undefined)
}))

vi.mock('@/application/sync/wait-media-queues-for-sync', () => ({
  waitMediaQueuesForUserSync: vi.fn(async () => ({ ok: true, initialTotal: 0, remaining: 0 }))
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  pushRemoteMemoryItems: vi.fn(async () => ({ written: 0 })),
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
    pushRemoteMemoryItemsResilient: (...args: unknown[]) =>
      pushRemoteMemoryItemsResilientMock(...args)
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

import type { MemoryItem } from '@/core/memory/memory-item'
import { resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  handleIncrementalMemorySync,
  resetMemorySyncLifecycleForTests
} from '@/background/handlers/account-sync-handler'
import { httpFetchFailure } from '@/infrastructure/logging/fetch-failure'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

function excerpt(idSuffix: string, updatedAt: string): MemoryItem {
  return {
    id: `00000000-0000-4000-8000-${idSuffix}`,
    ownerId: accountId,
    sourceLocalProfileId: localProfileId,
    type: 'text_excerpt',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    clues: {
      keywords: [],
      entities: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      tags: []
    },
    payload: {
      selectedText: `t-${idSuffix}`,
      sourceUrl: 'https://example.com',
      pageTitle: 't',
      domain: 'example.com'
    }
  } as MemoryItem
}

describe('增量同步 push 隔离 / 退避 / pull 不连坐', () => {
  let syncPrefsState: Record<string, unknown>

  beforeEach(() => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    resetMemorySyncLifecycleForTests()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-sync-push-isolation' } })
    syncPrefsState = {
      enabled: true,
      lastPulledAt: '2026-01-01T00:00:00.000Z',
      lastPushedAt: '2026-01-01T00:00:00.000Z'
    }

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
    })
    clearPushBackoffAndDeadLettersForUserRetryMock.mockImplementation(async () => {
      delete syncPrefsState.pushBackoff
      delete syncPrefsState.pushDeadLetters
      return { ...syncPrefsState }
    })
    patchSyncRuntimeMock.mockResolvedValue({ state: 'idle' })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    listAllByOwnerIdMock.mockResolvedValue([])
    maybeEnqueueFormalSession401RemapMock.mockResolvedValue(true)
    enforceSyncRequiresProMock.mockResolvedValue(undefined)
  })

  it('T1：毒条目隔离进死信；健康推出并推进水位；下轮跳过死信', async () => {
    const healthyA = excerpt('000000000001', '2026-01-02T01:00:00.000Z')
    const poison = excerpt('000000000002', '2026-01-02T02:00:00.000Z')
    const healthyB = excerpt('000000000003', '2026-01-02T03:00:00.000Z')
    listByOwnerUpdatedAfterMock.mockResolvedValue([healthyA, poison, healthyB])

    pushRemoteMemoryItemsResilientMock.mockResolvedValue({
      written: 2,
      pushedItems: [healthyA, healthyB],
      isolated: [
        {
          id: poison.id,
          updatedAt: poison.updatedAt,
          reason: 'invalid_payload'
        }
      ]
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(setSyncPrefsMock).toHaveBeenCalled()
    const saved = setSyncPrefsMock.mock.calls.at(-1)?.[0] as {
      lastPushedAt: string
      pushDeadLetters: Record<string, { updatedAtAtFailure: string }>
      pushBackoff?: unknown
    }
    expect(saved.lastPushedAt).toBe(healthyB.updatedAt)
    expect(saved.pushDeadLetters[poison.id]?.updatedAtAtFailure).toBe(poison.updatedAt)
    expect(saved.pushBackoff).toBeUndefined()

    // 下轮：死信仍在 → select 排除；resilient 收到的不应含 poison
    pushRemoteMemoryItemsResilientMock.mockClear()
    pushRemoteMemoryItemsResilientMock.mockResolvedValue({
      written: 0,
      pushedItems: [],
      isolated: []
    })
    listByOwnerUpdatedAfterMock.mockResolvedValue([healthyA, poison, healthyB])
    await handleIncrementalMemorySync()
    const secondPushArgs = pushRemoteMemoryItemsResilientMock.mock.calls[0]?.[1] as MemoryItem[]
    expect(secondPushArgs.map(item => item.id)).not.toContain(poison.id)
  })

  it('T1：毒条目编辑后解除死信并重试', async () => {
    const poisonId = '00000000-0000-4000-8000-000000000002'
    syncPrefsState.pushDeadLetters = {
      [poisonId]: {
        reason: 'invalid_payload',
        firstFailedAt: '2026-01-02T04:00:00.000Z',
        lastFailedAt: '2026-01-02T04:00:00.000Z',
        failCount: 1,
        updatedAtAtFailure: '2026-01-02T02:00:00.000Z'
      }
    }
    const edited = excerpt('000000000002', '2026-01-02T05:00:00.000Z')
    listByOwnerUpdatedAfterMock.mockResolvedValue([edited])
    pushRemoteMemoryItemsResilientMock.mockResolvedValue({
      written: 1,
      pushedItems: [edited],
      isolated: []
    })

    await handleIncrementalMemorySync()
    const pushed = pushRemoteMemoryItemsResilientMock.mock.calls[0]?.[1] as MemoryItem[]
    expect(pushed.map(item => item.id)).toEqual([poisonId])
    const saved = setSyncPrefsMock.mock.calls.at(-1)?.[0] as {
      pushDeadLetters?: Record<string, unknown>
    }
    expect(saved.pushDeadLetters?.[poisonId]).toBeUndefined()
  })

  it('T2：5xx 不进死信；退避持久化；退避窗内零网络', async () => {
    const item = excerpt('000000000010', '2026-01-02T01:00:00.000Z')
    listByOwnerUpdatedAfterMock.mockResolvedValue([item])
    const err = httpFetchFailure('http://localhost/api/memory/sync/push', 500, 'http_500')
    pushRemoteMemoryItemsResilientMock.mockRejectedValue(err)

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(syncPrefsState.pushDeadLetters).toBeUndefined()
    expect(syncPrefsState.pushBackoff).toEqual(
      expect.objectContaining({
        attemptCount: 1,
        lastErrorCode: 'http_500',
        nextRetryAt: expect.any(String)
      })
    )

    pullRemoteMemoryItemsMock.mockClear()
    pushRemoteMemoryItemsResilientMock.mockClear()
    // P1-09：退避只跳过 push；pull 仍跑
    const duringBackoff = await handleIncrementalMemorySync()
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
    expect(pushRemoteMemoryItemsResilientMock).not.toHaveBeenCalled()
    expect(syncPrefsState.pushBackoff).toEqual(
      expect.objectContaining({
        attemptCount: 1,
        lastErrorCode: 'http_500'
      })
    )
    // pull 空成功 + 跳过 push → 整轮可成功（asset mock 默认 ok）
    expect(duringBackoff.ok).toBe(true)
  })

  it('P1-09：userInitiated 清 pushBackoff 后可 push', async () => {
    const item = excerpt('000000000011', '2026-01-02T01:00:00.000Z')
    listByOwnerUpdatedAfterMock.mockResolvedValue([item])
    syncPrefsState.pushBackoff = {
      nextRetryAt: new Date(Date.now() + 60_000).toISOString(),
      attemptCount: 2,
      lastErrorCode: 'http_500'
    }
    pushRemoteMemoryItemsResilientMock.mockResolvedValue({
      written: 1,
      pushedItems: [item],
      isolated: []
    })

    const result = await handleIncrementalMemorySync({ userInitiated: true })
    expect(result.ok).toBe(true)
    expect(pushRemoteMemoryItemsResilientMock).toHaveBeenCalled()
    expect(syncPrefsState.pushBackoff).toBeUndefined()
  })

  it('T3：pull 瞬时失败仍推进 push', async () => {
    const item = excerpt('000000000020', '2026-01-02T01:00:00.000Z')
    listByOwnerUpdatedAfterMock.mockResolvedValue([item])
    pullRemoteMemoryItemsMock.mockRejectedValue(
      httpFetchFailure('http://localhost/api/memory/sync/pull', 500, 'http_500')
    )
    pushRemoteMemoryItemsResilientMock.mockResolvedValue({
      written: 1,
      pushedItems: [item],
      isolated: []
    })

    const result = await handleIncrementalMemorySync()
    expect(pushRemoteMemoryItemsResilientMock).toHaveBeenCalled()
    const saved = setSyncPrefsMock.mock.calls.at(-1)?.[0] as { lastPushedAt: string }
    expect(saved.lastPushedAt).toBe(item.updatedAt)
    // pull 瞬时失败 → 整轮仍标失败（诚实），但 push 水位已推进
    expect(result.ok).toBe(false)
    if (result.ok) {
      expect.unreachable('expected failure')
    } else {
      expect(result.error).toMatch(/^pull_transient:/)
    }
  })

  it('T3：pull 401 整轮停、不 push、走 remap', async () => {
    const err = httpFetchFailure('http://localhost/api/memory/sync/pull', 401, 'invalid_token')
    pullRemoteMemoryItemsMock.mockRejectedValue(err)

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(pushRemoteMemoryItemsResilientMock).not.toHaveBeenCalled()
    expect(maybeEnqueueFormalSession401RemapMock).toHaveBeenCalledWith(err)
  })

  it('T3：pull 403 owner_mismatch 整轮停、不 push', async () => {
    pullRemoteMemoryItemsMock.mockRejectedValue(
      httpFetchFailure('http://localhost/api/memory/sync/pull', 403, 'owner_mismatch')
    )

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(pushRemoteMemoryItemsResilientMock).not.toHaveBeenCalled()
    expect(maybeEnqueueFormalSession401RemapMock).not.toHaveBeenCalled()
    expect(enforceSyncRequiresProMock).not.toHaveBeenCalled()
  })
})
