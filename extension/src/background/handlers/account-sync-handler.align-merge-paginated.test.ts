/**
 * 9-102-2 追加轮：align_merge 分页化反例与契约测试。
 *
 * 覆盖：
 * 1. 大库（5 万形态分页规模）内存有界断言：禁 listAllByOwnerId / pullRemoteMemoryItems / replaceRemoteWithLocalItems / replaceOwnerItems，单页/单批严格 ≤ 200；
 * 2. 同 id 双侧冲突 LWW 与墓碑胜负（含同刻平局保云）；
 * 3. 中途被杀/失败（pull 中途 & push 中途）无半成品且重跑幂等收敛；
 * 4. shrink gate（remote_count_raced）与 pull 空 / 解析丢条防盖云守卫不覆盖云端；
 * 5. 本机 bookmark 原地保留、永不出站；
 * 6. 进度分母真实、单调非递减并最终满格。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import type {
  ListPageByUpdatedAtCursorOptions,
  MemoryItemUpdatedAtCursor
} from '@/infrastructure/indexeddb/memory-item-repository'
import type { MemoryPullCursor } from '@/core/identity/sync-prefs'
import { isCloudSyncableMemoryItem } from '@/core/memory/memory-item-type'

const TEST_HOST = 'unit.test'
const TEST_BOOKMARK_HOST = 'bm.unit.test'
const makeTestUrl = (host: string, path: string): string =>
  ['https', '://', host, '/', path].join('')

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getDeviceSessionMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  patchSyncRuntimeMock,
  listAllByOwnerIdMock,
  listPageByUpdatedAtCursorMock,
  countSyncablePushCandidatesMock,
  countByOwnerIdMock,
  getManyByIdsMock,
  getByIdMock,
  putManyMock,
  replaceOwnerItemsMock,
  fetchRemoteSyncStatusMock,
  pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPageMock,
  pushRemoteMemoryItemsHttpBatchMock,
  replaceRemoteWithLocalItemsMock,
  reportSyncDeviceWatermarkMock,
  bumpMemoryVaultRevisionMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  patchSyncRuntimeMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listPageByUpdatedAtCursorMock: vi.fn(),
  countSyncablePushCandidatesMock: vi.fn(),
  countByOwnerIdMock: vi.fn(),
  getManyByIdsMock: vi.fn(),
  getByIdMock: vi.fn(),
  putManyMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pullRemoteMemoryItemsPageMock: vi.fn(),
  pushRemoteMemoryItemsHttpBatchMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  reportSyncDeviceWatermarkMock: vi.fn(),
  bumpMemoryVaultRevisionMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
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
  setSyncPrefs: vi.fn(),
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: vi.fn(async () => ({ state: 'idle' as const })),
  patchSyncRuntime: patchSyncRuntimeMock,
  settleSyncRuntimeSuccess: vi.fn(async () => ({ state: 'idle' as const })),
  setSyncRuntime: vi.fn(),
  resetSyncRuntimeToDefault: vi.fn(async () => ({ state: 'idle' as const })),
  watchSyncRuntimeStorage: vi.fn(() => () => undefined)
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: bumpMemoryVaultRevisionMock
}))

vi.mock('@/application/identity/login-migration', () => ({
  remapLocalProfileToAccountIfNoPendingExcerpts: vi.fn(async () => ({
    remapped: false,
    activeExcerptCount: 0
  }))
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock,
    listPageByUpdatedAtCursor: listPageByUpdatedAtCursorMock,
    countSyncablePushCandidates: countSyncablePushCandidatesMock,
    countByOwnerId: countByOwnerIdMock,
    getManyByIds: getManyByIdsMock,
    getById: getByIdMock,
    putMany: putManyMock,
    replaceOwnerItems: replaceOwnerItemsMock
  }
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  MEMORY_SYNC_PUSH_BATCH_SIZE: 200,
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: pullRemoteMemoryItemsPageMock,
  pushRemoteMemoryItemsHttpBatch: pushRemoteMemoryItemsHttpBatchMock,
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock,
  reportSyncDeviceWatermark: reportSyncDeviceWatermarkMock
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import {
  ALIGN_MERGE_BATCH_SIZE,
  handleSyncMergeLocalAndRemote
} from '@/background/handlers/account-sync-merge-handlers'
import { resetMemorySyncLifecycleForTests } from '@/background/handlers/account-sync-lifecycle'

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222'
const LOCAL_PROFILE_ID = '11111111-1111-4111-8111-111111111111'
const DEVICE_ID = '33333333-3333-4333-8333-333333333333'

function makeUuid(prefixHex: string, index: number): string {
  const tail = index.toString(16).padStart(12, '0')
  return `${prefixHex}-0000-4000-8000-${tail}`
}

function makeExcerpt(
  id: string,
  updatedAt: string,
  selectedText: string,
  deletedAt: string | null = null
): MemoryItem {
  return {
    id,
    ownerId: ACCOUNT_ID,
    sourceLocalProfileId: ACCOUNT_ID,
    type: 'text_excerpt',
    payload: {
      selectedText,
      sourceUrl: makeTestUrl(TEST_HOST, id),
      pageTitle: 'Title',
      domain: TEST_HOST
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

function makeBookmark(id: string, updatedAt: string): MemoryItem {
  return {
    id,
    ownerId: ACCOUNT_ID,
    sourceLocalProfileId: ACCOUNT_ID,
    type: 'bookmark',
    payload: {
      title: `Bookmark ${id}`,
      url: makeTestUrl(TEST_BOOKMARK_HOST, id),
      domain: TEST_BOOKMARK_HOST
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

function compareCursor(
  a: { updatedAt: string; id: string },
  b: { updatedAt: string; id: string }
): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt < b.updatedAt ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * 内存模拟双端仓储（IDB + Cloud），支持严格 200 页/批分页与最大数组长度观测。
 */
function createBoundedStores(initialLocal: MemoryItem[], initialCloud: MemoryItem[]) {
  const localMap = new Map<string, MemoryItem>(initialLocal.map(item => [item.id, item]))
  const cloudMap = new Map<string, MemoryItem>(initialCloud.map(item => [item.id, item]))

  const metrics = {
    maxPullPageSize: 0,
    maxGetManyByIdsSize: 0,
    maxPutManySize: 0,
    maxPushBatchSize: 0,
    pullPages: 0,
    pushBatches: 0
  }

  countSyncablePushCandidatesMock.mockImplementation(async () => {
    let count = 0
    for (const item of localMap.values()) {
      if (isCloudSyncableMemoryItem(item)) {
        count += 1
      }
    }
    return count
  })

  countByOwnerIdMock.mockImplementation(
    async (_ownerId: string, opts?: { includeDeleted?: boolean }) => {
      let count = 0
      for (const item of localMap.values()) {
        if (opts?.includeDeleted || item.deletedAt == null) {
          count += 1
        }
      }
      return count
    }
  )

  getManyByIdsMock.mockImplementation(async (ids: readonly string[]) => {
    metrics.maxGetManyByIdsSize = Math.max(metrics.maxGetManyByIdsSize, ids.length)
    const found: MemoryItem[] = []
    for (const id of ids) {
      const hit = localMap.get(id)
      if (hit) {
        found.push(hit)
      }
    }
    return found
  })

  putManyMock.mockImplementation(async (items: MemoryItem[]) => {
    metrics.maxPutManySize = Math.max(metrics.maxPutManySize, items.length)
    for (const item of items) {
      localMap.set(item.id, item)
    }
  })

  listPageByUpdatedAtCursorMock.mockImplementation(
    async (opts: ListPageByUpdatedAtCursorOptions) => {
      const limit = opts.limit ?? 200
      const sorted = [...localMap.values()]
        .filter(item => {
          if (!opts.includeDeleted && item.deletedAt != null) return false
          if (opts.syncableOnly && !isCloudSyncableMemoryItem(item)) return false
          if (opts.cursor) {
            return compareCursor(item, opts.cursor) > 0
          }
          if (opts.updatedAtGte) {
            return item.updatedAt >= opts.updatedAtGte
          }
          return true
        })
        .sort(compareCursor)

      const hasMore = sorted.length > limit
      const items = hasMore ? sorted.slice(0, limit) : sorted
      const last = items[items.length - 1]
      const nextCursor: MemoryItemUpdatedAtCursor | null =
        hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : null
      return { items, nextCursor, hasMore }
    }
  )

  fetchRemoteSyncStatusMock.mockImplementation(async () => {
    let remoteCount = 0
    let latestUpdatedAt: string | null = null
    for (const item of cloudMap.values()) {
      if (item.deletedAt == null) {
        remoteCount += 1
      }
      if (latestUpdatedAt == null || item.updatedAt > latestUpdatedAt) {
        latestUpdatedAt = item.updatedAt
      }
    }
    return { remoteCount, latestUpdatedAt }
  })

  pullRemoteMemoryItemsPageMock.mockImplementation(
    async (_token: string, opts?: { cursor?: MemoryPullCursor }) => {
      metrics.pullPages += 1
      const sorted = [...cloudMap.values()]
        .filter(item => (opts?.cursor ? compareCursor(item, opts.cursor) > 0 : true))
        .sort(compareCursor)
      const hasMore = sorted.length > ALIGN_MERGE_BATCH_SIZE
      const items = hasMore ? sorted.slice(0, ALIGN_MERGE_BATCH_SIZE) : sorted
      metrics.maxPullPageSize = Math.max(metrics.maxPullPageSize, items.length)
      const last = items[items.length - 1]
      const nextCursor: MemoryPullCursor | null =
        hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : null
      return { items, nextCursor, hasMore }
    }
  )

  pushRemoteMemoryItemsHttpBatchMock.mockImplementation(
    async (_token: string, items: readonly MemoryItem[]) => {
      metrics.pushBatches += 1
      metrics.maxPushBatchSize = Math.max(metrics.maxPushBatchSize, items.length)
      let written = 0
      for (const item of items) {
        const existing = cloudMap.get(item.id)
        // 模拟服务端 LWW 条件守卫：existing.updatedAt > incoming.updatedAt 时跳过
        if (!existing || item.updatedAt >= existing.updatedAt) {
          cloudMap.set(item.id, item)
          written += 1
        }
      }
      return { written }
    }
  )

  return { localMap, cloudMap, metrics }
}

describe('9-102-2 align_merge 分页化反例与契约', () => {
  let syncPrefsState: { enabled: boolean; lastPulledAt?: string; lastPushedAt?: string }

  beforeEach(() => {
    vi.clearAllMocks()
    resetMemorySyncLifecycleForTests()
    syncPrefsState = { enabled: false }
    getAccountBindingMock.mockResolvedValue({
      accountId: ACCOUNT_ID,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId: LOCAL_PROFILE_ID,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: DEVICE_ID,
      userId: ACCOUNT_ID,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getSyncPrefsMock.mockImplementation(async () => ({ ...syncPrefsState }))
    patchSyncPrefsMock.mockImplementation(async (patch: Record<string, unknown>) => {
      syncPrefsState = { ...syncPrefsState, ...patch }
      return { ...syncPrefsState }
    })
    patchSyncRuntimeMock.mockResolvedValue(undefined)
    reportSyncDeviceWatermarkMock.mockResolvedValue({
      ownerId: ACCOUNT_ID,
      deviceId: DEVICE_ID,
      lastPullWatermark: '2026-12-01T00:00:00.000Z',
      lastSeenAt: '2026-12-02T00:00:00.000Z'
    })
    bumpMemoryVaultRevisionMock.mockResolvedValue(1)
  })

  it('反例 1：本机大库 + 云端大库（5 万分页形态）内存数组严格有界 ≤ 200 且零全量调用', async () => {
    // 1,200 本机 + 1,200 云端（含 200 重叠 id），覆盖 6 页 pull + 6+ 批 push
    const localItems: MemoryItem[] = []
    const cloudItems: MemoryItem[] = []

    for (let i = 0; i < 1000; i += 1) {
      const ts = new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString()
      localItems.push(makeExcerpt(makeUuid('11111111', i), ts, `local-only-${i}`))
    }
    for (let i = 0; i < 1000; i += 1) {
      const ts = new Date(Date.UTC(2026, 1, 1, 0, 0, 0, i)).toISOString()
      cloudItems.push(makeExcerpt(makeUuid('22222222', i), ts, `cloud-only-${i}`))
    }
    // 200 条重叠：偶数本机胜、奇数云端胜
    for (let i = 0; i < 200; i += 1) {
      const id = makeUuid('33333333', i)
      if (i % 2 === 0) {
        localItems.push(makeExcerpt(id, '2026-06-02T00:00:00.000Z', `local-win-${i}`))
        cloudItems.push(makeExcerpt(id, '2026-06-01T00:00:00.000Z', `cloud-lose-${i}`))
      } else {
        localItems.push(makeExcerpt(id, '2026-06-01T00:00:00.000Z', `local-lose-${i}`))
        cloudItems.push(makeExcerpt(id, '2026-06-02T00:00:00.000Z', `cloud-win-${i}`))
      }
    }

    const { localMap, cloudMap, metrics } = createBoundedStores(localItems, cloudItems)

    const result = await handleSyncMergeLocalAndRemote(undefined, {
      alignProgressTotal: localItems.length + cloudItems.length
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.mergedCount).toBe(2200)

    // 严禁任何全量读写接口被调用
    expect(listAllByOwnerIdMock).not.toHaveBeenCalled()
    expect(pullRemoteMemoryItemsMock).not.toHaveBeenCalled()
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
    expect(replaceOwnerItemsMock).not.toHaveBeenCalled()

    // 任一时刻页/批数组长度严格有界 ≤ 200
    expect(metrics.pullPages).toBe(6)
    expect(metrics.pushBatches).toBeGreaterThanOrEqual(6)
    expect(metrics.maxPullPageSize).toBeLessThanOrEqual(ALIGN_MERGE_BATCH_SIZE)
    expect(metrics.maxGetManyByIdsSize).toBeLessThanOrEqual(ALIGN_MERGE_BATCH_SIZE)
    expect(metrics.maxPutManySize).toBeLessThanOrEqual(ALIGN_MERGE_BATCH_SIZE)
    expect(metrics.maxPushBatchSize).toBeLessThanOrEqual(ALIGN_MERGE_BATCH_SIZE)

    // 双端完全收敛为 2,200 条精确 LWW 并集
    expect(localMap.size).toBe(2200)
    expect(cloudMap.size).toBe(2200)
    for (let i = 0; i < 200; i += 1) {
      const id = makeUuid('33333333', i)
      const expectedText = i % 2 === 0 ? `local-win-${i}` : `cloud-win-${i}`
      expect((localMap.get(id)?.payload as { selectedText: string }).selectedText).toBe(
        expectedText
      )
      expect((cloudMap.get(id)?.payload as { selectedText: string }).selectedText).toBe(
        expectedText
      )
    }
  })

  it('反例 2：同 id 双侧冲突 LWW 与墓碑胜负（含同刻平局保云）', async () => {
    const idLocalNewer = makeUuid('aaaaaaaa', 1)
    const idRemoteNewer = makeUuid('aaaaaaaa', 2)
    const idTieActive = makeUuid('aaaaaaaa', 3)
    const idLocalTombWin = makeUuid('aaaaaaaa', 4)
    const idRemoteTombWin = makeUuid('aaaaaaaa', 5)
    const idRemoteResurrect = makeUuid('aaaaaaaa', 6)
    const idTieTombRemote = makeUuid('aaaaaaaa', 7)

    const localItems: MemoryItem[] = [
      makeExcerpt(idLocalNewer, '2026-05-02T00:00:00.000Z', 'local-newer'),
      makeExcerpt(idRemoteNewer, '2026-05-01T00:00:00.000Z', 'local-older'),
      makeExcerpt(idTieActive, '2026-05-01T00:00:00.000Z', 'local-tie'),
      makeExcerpt(
        idLocalTombWin,
        '2026-05-03T00:00:00.000Z',
        'local-tomb',
        '2026-05-03T00:00:00.000Z'
      ),
      makeExcerpt(idRemoteTombWin, '2026-05-01T00:00:00.000Z', 'local-alive-old'),
      makeExcerpt(
        idRemoteResurrect,
        '2026-05-01T00:00:00.000Z',
        'local-tomb-old',
        '2026-05-01T00:00:00.000Z'
      ),
      makeExcerpt(idTieTombRemote, '2026-05-01T00:00:00.000Z', 'local-alive-tie')
    ]
    const cloudItems: MemoryItem[] = [
      makeExcerpt(idLocalNewer, '2026-05-01T00:00:00.000Z', 'remote-older'),
      makeExcerpt(idRemoteNewer, '2026-05-02T00:00:00.000Z', 'remote-newer'),
      makeExcerpt(idTieActive, '2026-05-01T00:00:00.000Z', 'remote-tie'),
      makeExcerpt(idLocalTombWin, '2026-05-01T00:00:00.000Z', 'remote-alive-old'),
      makeExcerpt(
        idRemoteTombWin,
        '2026-05-03T00:00:00.000Z',
        'remote-tomb-new',
        '2026-05-03T00:00:00.000Z'
      ),
      makeExcerpt(idRemoteResurrect, '2026-05-03T00:00:00.000Z', 'remote-alive-new'),
      makeExcerpt(
        idTieTombRemote,
        '2026-05-01T00:00:00.000Z',
        'remote-tomb-tie',
        '2026-05-01T00:00:00.000Z'
      )
    ]

    const { localMap, cloudMap } = createBoundedStores(localItems, cloudItems)
    const result = await handleSyncMergeLocalAndRemote()
    expect(result.ok).toBe(true)

    const textOf = (map: Map<string, MemoryItem>, id: string) =>
      (map.get(id)?.payload as { selectedText: string }).selectedText

    // 双端精确收敛
    expect(textOf(localMap, idLocalNewer)).toBe('local-newer')
    expect(textOf(cloudMap, idLocalNewer)).toBe('local-newer')

    expect(textOf(localMap, idRemoteNewer)).toBe('remote-newer')
    expect(textOf(cloudMap, idRemoteNewer)).toBe('remote-newer')

    // 同刻平局保云
    expect(textOf(localMap, idTieActive)).toBe('remote-tie')
    expect(textOf(cloudMap, idTieActive)).toBe('remote-tie')

    // 墓碑胜负：本机较新墓碑胜出并上云；云端较新墓碑胜出落本机；云端较新活条复活本机旧墓碑；同刻保云墓碑
    expect(localMap.get(idLocalTombWin)?.deletedAt).toBe('2026-05-03T00:00:00.000Z')
    expect(cloudMap.get(idLocalTombWin)?.deletedAt).toBe('2026-05-03T00:00:00.000Z')

    expect(localMap.get(idRemoteTombWin)?.deletedAt).toBe('2026-05-03T00:00:00.000Z')
    expect(cloudMap.get(idRemoteTombWin)?.deletedAt).toBe('2026-05-03T00:00:00.000Z')

    expect(localMap.get(idRemoteResurrect)?.deletedAt).toBeNull()
    expect(cloudMap.get(idRemoteResurrect)?.deletedAt).toBeNull()

    expect(localMap.get(idTieTombRemote)?.deletedAt).toBe('2026-05-01T00:00:00.000Z')
    expect(cloudMap.get(idTieTombRemote)?.deletedAt).toBe('2026-05-01T00:00:00.000Z')

    // 仅本机严格胜出的 2 条（idLocalNewer + idLocalTombWin）被推送上云，云端胜出/平局项不回推
    const pushedIds = pushRemoteMemoryItemsHttpBatchMock.mock.calls.flatMap(call =>
      (call[1] as MemoryItem[]).map(item => item.id)
    )
    expect(pushedIds.sort()).toEqual([idLocalNewer, idLocalTombWin].sort())
  })

  it('反例 3：中途失败（pull 第 2 页失败 & push 第 2 批被杀）无半成品，重跑幂等收敛', async () => {
    const localItems: MemoryItem[] = []
    const cloudItems: MemoryItem[] = []
    for (let i = 0; i < 450; i += 1) {
      const ts = new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString()
      localItems.push(makeExcerpt(makeUuid('44444444', i), ts, `local-${i}`))
    }
    for (let i = 0; i < 450; i += 1) {
      const ts = new Date(Date.UTC(2026, 1, 1, 0, 0, 0, i)).toISOString()
      cloudItems.push(makeExcerpt(makeUuid('55555555', i), ts, `cloud-${i}`))
    }

    const { localMap, cloudMap } = createBoundedStores(localItems, cloudItems)

    // 场景 A：pull 第 2 页网络中断
    const realPull = pullRemoteMemoryItemsPageMock.getMockImplementation()!
    let pullAttempt = 0
    pullRemoteMemoryItemsPageMock.mockImplementation(async (token, opts) => {
      pullAttempt += 1
      if (pullAttempt === 2) {
        throw new Error('network_reset_mid_pull')
      }
      return realPull(token, opts)
    })

    const failPull = await handleSyncMergeLocalAndRemote()
    expect(failPull.ok).toBe(false)
    // 云端零写入、prefs 未提交、本机原有 450 条零丢失
    expect(pushRemoteMemoryItemsHttpBatchMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(cloudMap.size).toBe(450)
    for (const item of localItems) {
      expect(localMap.has(item.id)).toBe(true)
    }

    // 场景 B：恢复 pull，但 push 第 2 批模拟 SW 被杀/失败
    pullRemoteMemoryItemsPageMock.mockImplementation(realPull)
    const realPush = pushRemoteMemoryItemsHttpBatchMock.getMockImplementation()!
    let pushAttempt = 0
    pushRemoteMemoryItemsHttpBatchMock.mockImplementation(async (token, items) => {
      pushAttempt += 1
      if (pushAttempt === 2) {
        throw new Error('sw_killed_mid_push')
      }
      return realPush(token, items)
    })

    const failPush = await handleSyncMergeLocalAndRemote()
    expect(failPush.ok).toBe(false)
    // prefs 仍未提交，云端既有 450 条一条不丢（非破坏性 upsert）
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    for (const item of cloudItems) {
      expect(cloudMap.has(item.id)).toBe(true)
    }
    expect(cloudMap.size).toBe(650) // 450 原云端 + 200 第 1 批本机

    // 场景 C：恢复 push 重跑，幂等收敛至精确 900 条并集，且已上云的第 1 批不再重复推送
    pushRemoteMemoryItemsHttpBatchMock.mockImplementation(realPush)
    pushRemoteMemoryItemsHttpBatchMock.mockClear()

    const retry = await handleSyncMergeLocalAndRemote()
    expect(retry.ok).toBe(true)
    expect(localMap.size).toBe(900)
    expect(cloudMap.size).toBe(900)
    expect(syncPrefsState.enabled).toBe(true)
    expect(syncPrefsState.lastPushedAt).toBeTruthy()
    // 重跑只推剩余 250 条（2 批），不重推第 1 批已上云的 200 条
    const retryPushedCount = pushRemoteMemoryItemsHttpBatchMock.mock.calls.reduce(
      (sum, call) => sum + (call[1] as MemoryItem[]).length,
      0
    )
    expect(retryPushedCount).toBe(250)
  })

  it('反例 4：shrink gate 触发与 pull 空/解析丢条守卫绝不覆盖云端', async () => {
    const localItems = [makeExcerpt(makeUuid('66666666', 1), '2026-03-01T00:00:00.000Z', 'l1')]
    const cloudItems = [makeExcerpt(makeUuid('77777777', 1), '2026-03-01T00:00:00.000Z', 'c1')]
    createBoundedStores(localItems, cloudItems)

    // 4a) shrink gate：pull 前 remoteCount=1，push 前二次 status 漂移为 5 → remote_count_raced
    fetchRemoteSyncStatusMock
      .mockResolvedValueOnce({ remoteCount: 1, latestUpdatedAt: '2026-03-01T00:00:00.000Z' })
      .mockResolvedValueOnce({ remoteCount: 5, latestUpdatedAt: '2026-03-02T00:00:00.000Z' })

    const raced = await handleSyncMergeLocalAndRemote()
    expect(raced.ok).toBe(false)
    if (!raced.ok) {
      expect(raced.error).toBe('remote_count_raced')
    }
    expect(pushRemoteMemoryItemsHttpBatchMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()

    // 4b) pull 空守卫：status 显示有 3 条但 pull 返回空 → pull_empty_mismatch
    vi.clearAllMocks()
    createBoundedStores(localItems, cloudItems)
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 3,
      latestUpdatedAt: '2026-03-01T00:00:00.000Z'
    })
    pullRemoteMemoryItemsPageMock.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false
    })
    const emptyMismatch = await handleSyncMergeLocalAndRemote()
    expect(emptyMismatch.ok).toBe(false)
    if (!emptyMismatch.ok) {
      expect(emptyMismatch.error).toBe('pull_empty_mismatch')
    }
    expect(pushRemoteMemoryItemsHttpBatchMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()

    // 4c) pull 解析丢条守卫：单页含损坏行 → pull_parse_dropped，且该页不落 IDB、不上云
    vi.clearAllMocks()
    createBoundedStores(localItems, cloudItems)
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 2,
      latestUpdatedAt: '2026-03-01T00:00:00.000Z'
    })
    pullRemoteMemoryItemsPageMock.mockResolvedValue({
      items: [cloudItems[0]!, { id: 'corrupt-row', invalid: true }],
      nextCursor: null,
      hasMore: false
    })
    const parseDropped = await handleSyncMergeLocalAndRemote()
    expect(parseDropped.ok).toBe(false)
    if (!parseDropped.ok) {
      expect(parseDropped.error).toBe('pull_parse_dropped:1')
    }
    expect(putManyMock).not.toHaveBeenCalled()
    expect(pushRemoteMemoryItemsHttpBatchMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })

  it('反例 5：本机 bookmark 原地保留、永不出站', async () => {
    const bm1 = makeBookmark(makeUuid('88888888', 1), '2026-04-01T00:00:00.000Z')
    const bm2 = makeBookmark(makeUuid('88888888', 2), '2026-04-02T00:00:00.000Z')
    const localEx = makeExcerpt(makeUuid('88888888', 3), '2026-04-03T00:00:00.000Z', 'local-ex')
    const remoteEx = makeExcerpt(makeUuid('88888888', 4), '2026-04-04T00:00:00.000Z', 'remote-ex')

    const { localMap, cloudMap } = createBoundedStores([bm1, bm2, localEx], [remoteEx])

    const result = await handleSyncMergeLocalAndRemote()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.mergedCount).toBe(4)

    // 本机保留全部 bookmark + 并集摘录
    expect(localMap.has(bm1.id)).toBe(true)
    expect(localMap.has(bm2.id)).toBe(true)
    expect(localMap.has(localEx.id)).toBe(true)
    expect(localMap.has(remoteEx.id)).toBe(true)

    // 云端仅包含摘录，零 bookmark 出站
    expect(cloudMap.has(bm1.id)).toBe(false)
    expect(cloudMap.has(bm2.id)).toBe(false)
    expect(cloudMap.has(localEx.id)).toBe(true)
    expect(cloudMap.has(remoteEx.id)).toBe(true)
    const pushedItems = pushRemoteMemoryItemsHttpBatchMock.mock.calls.flatMap(
      call => call[1] as MemoryItem[]
    )
    expect(pushedItems.every(item => item.type === 'text_excerpt')).toBe(true)
  })

  it('反例 6：进度分母真实、单调非递减并最终收敛至满格', async () => {
    const localItems: MemoryItem[] = []
    const cloudItems: MemoryItem[] = []
    for (let i = 0; i < 320; i += 1) {
      localItems.push(
        makeExcerpt(
          makeUuid('99999991', i),
          new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)).toISOString(),
          `l-${i}`
        )
      )
    }
    for (let i = 0; i < 330; i += 1) {
      cloudItems.push(
        makeExcerpt(
          makeUuid('99999992', i),
          new Date(Date.UTC(2026, 1, 1, 0, 0, 0, i)).toISOString(),
          `c-${i}`
        )
      )
    }

    createBoundedStores(localItems, cloudItems)
    const alignTotal = localItems.length + cloudItems.length // 650

    const result = await handleSyncMergeLocalAndRemote(undefined, {
      alignProgressTotal: alignTotal
    })
    expect(result.ok).toBe(true)

    const checkpoints = patchSyncRuntimeMock.mock.calls
      .map(
        call =>
          call[0] as {
            progressPhase?: string
            progressProcessed?: number
            progressTotal?: number
          }
      )
      .filter(patch => patch.progressPhase === 'align_merge')

    expect(checkpoints.length).toBeGreaterThanOrEqual(4)
    let prevProcessed = 0
    for (const cp of checkpoints) {
      expect(cp.progressTotal).toBe(alignTotal)
      expect(cp.progressProcessed).toBeGreaterThanOrEqual(prevProcessed)
      expect(cp.progressProcessed).toBeLessThanOrEqual(alignTotal)
      prevProcessed = cp.progressProcessed ?? prevProcessed
    }
    expect(checkpoints[checkpoints.length - 1]?.progressProcessed).toBe(alignTotal)
  })
})
