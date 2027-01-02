/**
 * 9-102-2：首次大同步三缺口反例集成测试。
 * 覆盖：
 * 1) 推到第 N 批模拟进程被杀（只留已落盘水位/游标）重开只推剩余批，不重推已推批；
 * 2) 代际失效（generation invalid）阻断逐批水位落盘；
 * 3) 同刻 updatedAt 集群跨多批（含中途被杀续推）零漏推、零重复、真实分母；
 * 4) 5 万形态内存有界断言（单批数组长度 <= 200，绝不调用 listAllByOwnerId）；
 * 5) 429 触发退避（尊重 Retry-After）且水位不回退，退避结束后续推剩余批并清游标；
 * 6) 死信隔离不挡逐批水位/游标推进，进度分母真实。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryPullCursor, SyncPrefs } from '@/core/identity/sync-prefs'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { PushDeadLetters } from '@/core/identity/sync-push-dead-letter'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  setSyncPrefsMock,
  pullRemoteMemoryItemsPageMock,
  fetchRemoteSyncStatusMock,
  requireAccessTokenMock,
  patchSyncRuntimeMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  listPageByUpdatedAtCursorMock,
  countSyncablePushCandidatesMock,
  pushRemoteMemoryItemsMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  setSyncPrefsMock: vi.fn(),
  pullRemoteMemoryItemsPageMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  requireAccessTokenMock: vi.fn(),
  patchSyncRuntimeMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  listPageByUpdatedAtCursorMock: vi.fn(),
  countSyncablePushCandidatesMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn()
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
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false })),
  clearMediaSyncBackoffFieldsInPrefs: vi.fn(async () => ({ enabled: true })),
  clearPushBackoffAndDeadLettersForUserRetry: vi.fn(async () => ({ enabled: true }))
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
  enforceSyncRequiresPro: vi.fn(async () => undefined)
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
    listPageByUpdatedAtCursor: listPageByUpdatedAtCursorMock,
    countSyncablePushCandidates: countSyncablePushCandidatesMock,
    pruneConfirmedLocalTombstones: vi.fn(async () => ({
      prunedCount: 0,
      skippedUnpushedCount: 0
    })),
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
  UserPreferenceLimitError: class UserPreferenceLimitError extends Error {},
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
  MEMORY_SYNC_PUSH_BATCH_SIZE: 200,
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: vi.fn(async () => []),
  pullRemoteMemoryItemsPage: pullRemoteMemoryItemsPageMock,
  pushRemoteMemoryItems: pushRemoteMemoryItemsMock,
  pushRemoteMemoryItemsHttpBatch: pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItems: vi.fn(async () => ({ written: 0, backupId: 'b1' })),
  pullRemoteSyncAssets: vi.fn(async () => ({ preference: null, bookmarkNotes: [] })),
  pushRemoteSyncAssets: vi.fn(async () => ({
    written: { writtenPreferences: 0, writtenBookmarkNotes: 0 }
  }))
}))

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
  maybeEnqueueFormalSession401Remap: vi.fn(async () => true)
}))

vi.mock('@/background/handlers/account-sync-shared', async () => {
  const actual = await vi.importActual<typeof import('@/background/handlers/account-sync-shared')>(
    '@/background/handlers/account-sync-shared'
  )
  return {
    ...actual,
    requireAccessToken: requireAccessTokenMock,
    reportSyncDeviceWatermarkBestEffort: vi.fn(async () => undefined)
  }
})

import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { isPushDeadLetterBlocking } from '@/core/identity/sync-push-dead-letter'
import {
  handleIncrementalMemorySync,
  resetMemorySyncLifecycleForTests
} from '@/background/handlers/account-sync-handler'
import { httpFetchFailure } from '@/infrastructure/logging/fetch-failure'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

function makeExcerpt(index: number, updatedAt: string): MemoryItem {
  const suffix = String(index).padStart(12, '0')
  return {
    id: `00000000-0000-4000-8000-${suffix}`,
    ownerId: accountId,
    sourceLocalProfileId: localProfileId,
    type: 'text_excerpt',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: null,
    clues: {
      keywords: [],
      entities: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      tags: []
    },
    payload: {
      selectedText: `excerpt-${index}`,
      sourceUrl: 'https://example.com',
      pageTitle: 't',
      domain: 'example.com'
    }
  } as MemoryItem
}

function compareCursor(
  a: { updatedAt: string; id: string },
  b: { updatedAt: string; id: string }
): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt < b.updatedAt ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** 用内存有序数组模拟真实 IndexedDB 复合游标仓储（无全量 listAllByOwnerId）。 */
function wireCursorRepoFromSortedItems(sortedItems: readonly MemoryItem[]) {
  listPageByUpdatedAtCursorMock.mockImplementation(
    async (
      options: {
        ownerId: string
        cursor?: MemoryPullCursor | null
        updatedAtGte?: string
        limit?: number
      } = { ownerId: accountId }
    ) => {
      const limit = Math.max(1, options.limit ?? 200)
      const matched = sortedItems.filter(item => {
        if (options.cursor) {
          return compareCursor(item, options.cursor) > 0
        }
        if (options.updatedAtGte) {
          return item.updatedAt >= options.updatedAtGte
        }
        return true
      })
      const items = matched.slice(0, limit)
      const hasMore = matched.length > limit
      const last = items[items.length - 1]
      return {
        items,
        nextCursor: hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : null,
        hasMore
      }
    }
  )

  countSyncablePushCandidatesMock.mockImplementation(
    async (
      options: {
        ownerId: string
        cursor?: MemoryPullCursor | null
        updatedAtGte?: string
        pushDeadLetters?: PushDeadLetters
      } = { ownerId: accountId }
    ) => {
      return sortedItems.filter(item => {
        if (item.type !== 'text_excerpt') return false
        if (options.cursor) {
          if (compareCursor(item, options.cursor) <= 0) return false
        } else if (options.updatedAtGte) {
          if (item.updatedAt < options.updatedAtGte) return false
        }
        if (options.pushDeadLetters) {
          const entry = options.pushDeadLetters[item.id]
          if (isPushDeadLetterBlocking(entry, item.updatedAt)) return false
        }
        return true
      }).length
    }
  )
}

describe('9-102-2：首次大同步三缺口反例测试', () => {
  let syncPrefsState: SyncPrefs

  beforeEach(() => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    resetMemorySyncLifecycleForTests()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-large-initial-sync' } })

    syncPrefsState = { enabled: true }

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
    patchSyncPrefsMock.mockImplementation(async (patch: Partial<SyncPrefs>) => {
      syncPrefsState = { ...syncPrefsState, ...patch }
      return { ...syncPrefsState }
    })
    setSyncPrefsMock.mockImplementation(async (prefs: SyncPrefs) => {
      syncPrefsState = { ...prefs }
    })
    patchSyncRuntimeMock.mockResolvedValue({ state: 'idle' })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    pullRemoteMemoryItemsPageMock.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false
    })
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return []
      }
      throw new Error(
        'listAllByOwnerId must not be called for accountId in bounded incremental sync'
      )
    })
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
  })

  it('反例 1：推到第 2 批模拟 SW 被杀，重开仅推剩余第 3 批，不重推前 2 批', async () => {
    const items = Array.from({ length: 600 }, (_, i) =>
      makeExcerpt(i + 1, new Date(Date.parse('2026-02-01T00:00:00.000Z') + i * 1000).toISOString())
    )
    wireCursorRepoFromSortedItems(items)

    const run1PushedIds: string[] = []
    let batchCalls = 0
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      batchCalls += 1
      if (batchCalls === 3) {
        // 模拟 SW 在第 3 批网络层被杀（未走完轮末落盘，仅保留前 2 批逐批 patchSyncPrefs 的水位/游标）
        throw Object.assign(new Error('sw_killed_mid_round'), { name: 'AbortError' })
      }
      run1PushedIds.push(...batch.map(item => item.id))
      return { written: batch.length }
    })

    const res1 = await handleIncrementalMemorySync()
    expect(res1.ok).toBe(false)
    expect(run1PushedIds).toHaveLength(400)
    // 逐批落盘已把前 2 批水位与复合游标落盘
    expect(syncPrefsState.lastPushedAt).toBe(items[399]!.updatedAt)
    expect(syncPrefsState.lastPushCursor).toEqual({
      updatedAt: items[399]!.updatedAt,
      id: items[399]!.id
    })

    // 模拟 SW 重启：清空退避后仅保留已落盘水位/游标重跑
    delete syncPrefsState.pushBackoff
    const run2PushedIds: string[] = []
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      run2PushedIds.push(...batch.map(item => item.id))
      return { written: batch.length }
    })

    const res2 = await handleIncrementalMemorySync()
    expect(res2.ok).toBe(true)
    expect(run2PushedIds).toHaveLength(200)
    expect(run2PushedIds).toEqual(items.slice(400).map(item => item.id))
    // 推完清续推游标，水位到末项
    expect(syncPrefsState.lastPushedAt).toBe(items[599]!.updatedAt)
    expect(syncPrefsState.lastPushCursor).toBeUndefined()
    expect(listAllByOwnerIdMock).not.toHaveBeenCalledWith(accountId, expect.anything())
  })

  it('反例 1b：代际失效时逐批水位不落盘且立刻中止', async () => {
    const items = Array.from({ length: 400 }, (_, i) =>
      makeExcerpt(i + 1, new Date(Date.parse('2026-02-01T00:00:00.000Z') + i * 1000).toISOString())
    )
    wireCursorRepoFromSortedItems(items)

    let batchCalls = 0
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      batchCalls += 1
      if (batchCalls === 2) {
        // 第 2 批网络返回前账号代际失效（换号/登出）
        bumpSessionEpoch('account_switch')
      }
      return { written: batch.length }
    })

    const res = await handleIncrementalMemorySync()
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toBe('generation_invalidated')
    }
    // 仅第 1 批落盘，第 2 批未写入
    expect(syncPrefsState.lastPushedAt).toBe(items[199]!.updatedAt)
    expect(syncPrefsState.lastPushCursor?.id).toBe(items[199]!.id)
  })

  it('反例 2：同刻 updatedAt 集群跨多批（含中途被杀）零漏推、零重复、真实分母', async () => {
    const sameTs = '2026-05-01T12:00:00.000Z'
    const total = 650
    const items = Array.from({ length: total }, (_, i) => makeExcerpt(i + 1, sameTs))
    wireCursorRepoFromSortedItems(items)

    const allPushed: string[] = []
    let calls = 0
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      calls += 1
      if (calls === 3) {
        throw new Error('network_reset_mid_cluster')
      }
      allPushed.push(...batch.map(item => item.id))
      return { written: batch.length }
    })

    const run1 = await handleIncrementalMemorySync()
    expect(run1.ok).toBe(false)
    expect(allPushed).toHaveLength(400)
    expect(syncPrefsState.lastPushCursor).toEqual({
      updatedAt: sameTs,
      id: items[399]!.id
    })

    // 校验开段真实分母 = 650
    const openCalls = patchSyncRuntimeMock.mock.calls.filter(call => {
      const arg = call[0] as { progressPhase?: string; progressTotal?: number } | undefined
      return arg?.progressPhase === 'push' && arg?.progressTotal === total
    })
    expect(openCalls.length).toBeGreaterThan(0)

    // 模拟退避过期后重启，续推剩余 250 条（200 + 50）
    delete syncPrefsState.pushBackoff
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      allPushed.push(...batch.map(item => item.id))
      return { written: batch.length }
    })

    const run2 = await handleIncrementalMemorySync()
    expect(run2.ok).toBe(true)
    expect(allPushed).toHaveLength(total)
    expect(new Set(allPushed).size).toBe(total)
    expect(allPushed).toEqual(items.map(item => item.id))
    expect(syncPrefsState.lastPushCursor).toBeUndefined()
  })

  it('反例 3：5 万条形态内存有界（单批 <= 200，零 listAllByOwnerId，真实分母 50000）', async () => {
    const TOTAL = 50_000
    const sameTs = '2026-06-01T00:00:00.000Z'

    // 按需生成当前游标页（不一次性物化 5 万对象数组），验证编排层任一时刻只持单批 <= 200
    listPageByUpdatedAtCursorMock.mockImplementation(
      async (
        options: { ownerId: string; cursor?: MemoryPullCursor | null; limit?: number } = {
          ownerId: accountId
        }
      ) => {
        const limit = Math.max(1, options.limit ?? 200)
        const startIdx = options.cursor ? Number.parseInt(options.cursor.id.slice(-12), 10) : 0
        const endIdx = Math.min(TOTAL, startIdx + limit)
        const pageItems: MemoryItem[] = []
        for (let i = startIdx; i < endIdx; i += 1) {
          pageItems.push(makeExcerpt(i + 1, sameTs))
        }
        const hasMore = endIdx < TOTAL
        const last = pageItems[pageItems.length - 1]
        return {
          items: pageItems,
          nextCursor: hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : null,
          hasMore
        }
      }
    )
    countSyncablePushCandidatesMock.mockResolvedValue(TOTAL)

    let maxBatchLen = 0
    let batchCount = 0
    let pushedTotal = 0
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      batchCount += 1
      if (batch.length > maxBatchLen) {
        maxBatchLen = batch.length
      }
      pushedTotal += batch.length
      return { written: batch.length }
    })

    const res = await handleIncrementalMemorySync()
    expect(res.ok).toBe(true)
    expect(listAllByOwnerIdMock).not.toHaveBeenCalledWith(accountId, expect.anything())
    expect(maxBatchLen).toBeLessThanOrEqual(200)
    expect(batchCount).toBe(250)
    expect(pushedTotal).toBe(TOTAL)
    if (res.ok) {
      expect(res.pushed).toBe(TOTAL)
    }
    const openWith50k = patchSyncRuntimeMock.mock.calls.some(call => {
      const arg = call[0] as { progressPhase?: string; progressTotal?: number } | undefined
      return arg?.progressPhase === 'push' && arg?.progressTotal === TOTAL
    })
    expect(openWith50k).toBe(true)
  })

  it('反例 4：429 触发退避（尊重 Retry-After）且水位不回退，窗内跳过、过期续推', async () => {
    const items = Array.from({ length: 600 }, (_, i) =>
      makeExcerpt(i + 1, new Date(Date.parse('2026-03-01T00:00:00.000Z') + i * 1000).toISOString())
    )
    wireCursorRepoFromSortedItems(items)

    const nowFixed = Date.parse('2026-03-02T00:00:00.000Z')
    vi.useFakeTimers()
    vi.setSystemTime(nowFixed)
    try {
      let calls = 0
      pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
        calls += 1
        if (calls === 3) {
          throw httpFetchFailure(
            'http://localhost/api/memory/sync/push',
            429,
            'sync_rate_limited',
            { retryAfterMs: 45_000 }
          )
        }
        return { written: batch.length }
      })

      const run1 = await handleIncrementalMemorySync()
      expect(run1.ok).toBe(false)
      // 前 2 批水位与游标已持久化且不回退
      expect(syncPrefsState.lastPushedAt).toBe(items[399]!.updatedAt)
      expect(syncPrefsState.lastPushCursor).toEqual({
        updatedAt: items[399]!.updatedAt,
        id: items[399]!.id
      })
      // 429 不进死信、进 pushBackoff 且精确尊重 Retry-After: 45s
      expect(syncPrefsState.pushDeadLetters).toBeUndefined()
      expect(syncPrefsState.pushBackoff).toEqual(
        expect.objectContaining({
          attemptCount: 1,
          lastErrorCode: 'sync_rate_limited',
          nextRetryAt: new Date(nowFixed + 45_000).toISOString()
        })
      )

      // 退避窗内（+10s）：跳过 push，保留 lastPushCursor 与水位
      vi.setSystemTime(nowFixed + 10_000)
      pushRemoteMemoryItemsMock.mockClear()
      const duringBackoff = await handleIncrementalMemorySync()
      expect(duringBackoff.ok).toBe(true)
      expect(pushRemoteMemoryItemsMock).not.toHaveBeenCalled()
      expect(syncPrefsState.lastPushCursor?.id).toBe(items[399]!.id)

      // 退避窗到期（+46s）：仅推剩余第 3 批，推完清游标与退避
      vi.setSystemTime(nowFixed + 46_000)
      const resumedIds: string[] = []
      pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
        resumedIds.push(...batch.map(item => item.id))
        return { written: batch.length }
      })
      const afterBackoff = await handleIncrementalMemorySync()
      expect(afterBackoff.ok).toBe(true)
      expect(resumedIds).toEqual(items.slice(400).map(item => item.id))
      expect(syncPrefsState.lastPushedAt).toBe(items[599]!.updatedAt)
      expect(syncPrefsState.lastPushCursor).toBeUndefined()
      expect(syncPrefsState.pushBackoff).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('反例 5：死信隔离不挡逐批水位/游标推进，进度分母保持真实', async () => {
    const items = Array.from({ length: 405 }, (_, i) =>
      makeExcerpt(i + 1, new Date(Date.parse('2026-04-01T00:00:00.000Z') + i * 1000).toISOString())
    )
    const poison = items[10]!
    wireCursorRepoFromSortedItems(items)

    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, batch: MemoryItem[]) => {
      if (batch.some(item => item.id === poison.id)) {
        throw httpFetchFailure('http://localhost/api/memory/sync/push', 400, 'invalid_payload')
      }
      return { written: batch.length }
    })

    const res = await handleIncrementalMemorySync()
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.pushed).toBe(404)
    }
    expect(syncPrefsState.pushDeadLetters?.[poison.id]).toEqual(
      expect.objectContaining({
        reason: 'invalid_payload',
        updatedAtAtFailure: poison.updatedAt
      })
    )
    // 毒条目隔离后不挡后续批水位推进到末项
    expect(syncPrefsState.lastPushedAt).toBe(items[404]!.updatedAt)
    expect(syncPrefsState.lastPushCursor).toBeUndefined()
  })
})
