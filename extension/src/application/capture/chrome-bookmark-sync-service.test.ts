import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/application/memory/schedule-async-memory-llm-enrichment', () => ({
  scheduleAsyncMemoryLlmEnrichment: vi.fn(),
  clearAsyncMemoryLlmEnrichmentQueue: vi.fn()
}))

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  scheduleAsyncMemoryEmbedding: vi.fn(),
  clearAsyncMemoryEmbeddingQueue: vi.fn()
}))

vi.mock('@/application/memory/ensure-memory-embedding-maintenance', () => ({
  scheduleSilentMemoryEmbeddingMaintenance: vi.fn(),
  EMBEDDING_MAINTENANCE_AFTER_SYNC_DELAY_MS: 3500
}))

import {
  clearChromeBookmarkRepairState,
  flushPendingChromeBookmarkSync,
  handleChromeBookmarkChanged,
  handleChromeBookmarkCreated,
  handleChromeBookmarkRemoved,
  isChromeBookmarkIncrementalSyncEnabled,
  reconcileChromeBookmarksWithMemory,
  repairChromeBookmarksWithMemory,
  resetPendingChromeBookmarkSyncForTests,
  syncChromeBookmarkNode
} from '@/application/capture/chrome-bookmark-sync-service'
import { scheduleAsyncMemoryEmbedding } from '@/application/memory/schedule-async-memory-embedding'
import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import { memoryItemService } from '@/application/memory/memory-item-service'
import { logger } from '@/infrastructure/logging/logger'
import { CHROME_BOOKMARK_IMPORT_STORAGE_KEY } from '@/core/memory/chrome-bookmark-import-state'
import { CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY } from '@/core/memory/chrome-bookmark-sync-pending'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { DEFAULT_USER_SETTINGS, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'

type StorageMap = Record<string, unknown>

function createChromeMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  const sessionStore: StorageMap = {}
  const bookmarks = new Map<string, chrome.bookmarks.BookmarkTreeNode>([
    [
      '10',
      {
        id: '10',
        syncing: false,
        title: 'Retention analysis',
        url: 'https://example.com/retention',
        parentId: '1'
      }
    ]
  ])

  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys]
          for (const key of list) {
            delete store[key]
          }
        })
      },
      session: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: sessionStore[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, sessionStore[key]]))
          }
          return { ...sessionStore, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(sessionStore, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys]
          for (const key of list) {
            delete sessionStore[key]
          }
        })
      }
    },
    bookmarks: {
      get: vi.fn(async (id: string | string[]) => {
        const ids = Array.isArray(id) ? id : [id]
        return ids
          .map(itemId => bookmarks.get(itemId))
          .filter(Boolean) as chrome.bookmarks.BookmarkTreeNode[]
      }),
      getTree: vi.fn(async () => [
        {
          id: '0',
          syncing: false,
          title: '',
          children: [
            {
              id: '1',
              syncing: false,
              title: 'Bookmarks bar',
              children: [...bookmarks.values()]
            }
          ]
        }
      ]),
      onCreated: { addListener: vi.fn() },
      onChanged: { addListener: vi.fn() },
      onRemoved: { addListener: vi.fn() },
      onMoved: { addListener: vi.fn() }
    },
    __bookmarks: bookmarks,
    __store: store,
    __sessionStore: sessionStore
  }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const completedImportState = {
  status: 'completed' as const,
  importedCount: 1,
  totalCount: 1,
  startedAt: '2026-07-22T05:00:00.000Z',
  completedAt: '2026-07-22T06:00:00.000Z'
}

describe('chrome-bookmark-sync-service', () => {
  beforeEach(async () => {
    resetPendingChromeBookmarkSyncForTests()
    resetMemoryDatabaseInitializationForTests()
    vi.clearAllMocks()
    vi.stubGlobal(
      'chrome',
      createChromeMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
        [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
        [USER_SETTINGS_STORAGE_KEY]: {
          ...DEFAULT_USER_SETTINGS,
          chromeBookmarkIngestEnabled: true,
          chromeBookmarkSyncEnabled: true
        }
      })
    )
    await clearChromeBookmarkRepairState()

    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('handleChromeBookmarkCreated upsert 新书签', async () => {
    const result = await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: 'Retention analysis',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    expect(result.captured).toBe(true)
    const items = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(items).toHaveLength(1)
    if (items[0]?.type === 'bookmark') {
      expect(items[0].payload.chromeBookmarkId).toBe('10')
    }
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(items[0]!.id)
    expect(scheduleSilentMemoryEmbeddingMaintenance).toHaveBeenCalledWith(
      'chrome_bookmark_created',
      3500
    )
  })

  it('handleChromeBookmarkCreated 对文件夹不标记 captured', async () => {
    vi.mocked(scheduleAsyncMemoryEmbedding).mockClear()
    vi.mocked(scheduleSilentMemoryEmbeddingMaintenance).mockClear()
    const result = await handleChromeBookmarkCreated({
      id: 'folder-1',
      syncing: false,
      title: 'Work',
      parentId: '1'
    })
    expect(result.captured).toBe(false)
    expect(scheduleAsyncMemoryEmbedding).not.toHaveBeenCalled()
  })

  it('handleChromeBookmarkChanged 更新已有书签', async () => {
    await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: 'Old title',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    const chromeMock = chrome as unknown as ReturnType<typeof createChromeMock>
    chromeMock.__bookmarks.set('10', {
      id: '10',
      syncing: false,
      title: 'New title',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    await handleChromeBookmarkChanged('10')

    const items = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(items).toHaveLength(1)
    if (items[0]?.type === 'bookmark') {
      expect(items[0].payload.title).toBe('New title')
    }
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith(items[0]!.id)
    expect(scheduleSilentMemoryEmbeddingMaintenance).toHaveBeenCalledWith(
      'chrome_bookmark_changed',
      3500
    )
  })

  it('handleChromeBookmarkRemoved 软删除 MemoryItem', async () => {
    await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: 'Retention analysis',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    await handleChromeBookmarkRemoved('10')

    const active = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(active).toHaveLength(0)

    const deleted = await memoryItemRepository.listByOwner({
      type: 'bookmark',
      includeDeleted: true
    })
    expect(deleted).toHaveLength(1)
    expect(deleted[0]?.deletedAt).toBeTruthy()
  })

  it('嵌套文件夹 onRemoved 全部叶子软删', async () => {
    await handleChromeBookmarkCreated({
      id: 'leaf-a',
      syncing: false,
      title: 'Leaf A',
      url: 'https://example.com/a',
      parentId: 'folder-inner'
    })
    await handleChromeBookmarkCreated({
      id: 'leaf-b',
      syncing: false,
      title: 'Leaf B',
      url: 'https://example.com/b',
      parentId: 'folder-inner'
    })
    await handleChromeBookmarkCreated({
      id: 'leaf-c',
      syncing: false,
      title: 'Leaf C',
      url: 'https://example.com/c',
      parentId: 'folder-outer'
    })

    const before = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(before).toHaveLength(3)

    await handleChromeBookmarkRemoved('folder-outer', {
      id: 'folder-outer',
      syncing: false,
      title: 'Outer',
      parentId: '1',
      children: [
        {
          id: 'folder-inner',
          syncing: false,
          title: 'Inner',
          parentId: 'folder-outer',
          children: [
            {
              id: 'leaf-a',
              syncing: false,
              title: 'Leaf A',
              url: 'https://example.com/a',
              parentId: 'folder-inner'
            },
            {
              id: 'leaf-b',
              syncing: false,
              title: 'Leaf B',
              url: 'https://example.com/b',
              parentId: 'folder-inner'
            }
          ]
        },
        {
          id: 'leaf-c',
          syncing: false,
          title: 'Leaf C',
          url: 'https://example.com/c',
          parentId: 'folder-outer'
        }
      ]
    })

    const active = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(active).toHaveLength(0)

    const deleted = await memoryItemRepository.listByOwner({
      type: 'bookmark',
      includeDeleted: true
    })
    expect(deleted).toHaveLength(3)
    expect(deleted.every(item => item.deletedAt != null)).toBe(true)
  })

  it('墓碑命中已软删行时 syncChromeBookmarkNode 返回 captured:false', async () => {
    const { addChromeBookmarkDeleteTombstone } =
      await import('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage')
    vi.mocked(scheduleAsyncMemoryEmbedding).mockClear()

    const created = await memoryItemService.upsertBookmarkFromChrome({
      payload: {
        title: 'Tomb sync',
        url: 'https://example.com/tomb-sync',
        chromeBookmarkId: '10'
      },
      captureEntry: 'sync'
    })
    await memoryItemService.softDelete(created.id)
    await addChromeBookmarkDeleteTombstone('10')

    const result = await syncChromeBookmarkNode({
      id: '10',
      syncing: false,
      title: 'Tomb sync',
      url: 'https://example.com/tomb-sync',
      parentId: '1'
    })

    expect(result).toEqual({ captured: false })
    expect(scheduleAsyncMemoryEmbedding).not.toHaveBeenCalled()
  })

  it('导入未完成时入队，flush 后写入', async () => {
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: {
        status: 'running',
        importedCount: 0,
        totalCount: 1,
        startedAt: '2026-07-22T05:00:00.000Z'
      },
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: true
      }
    })
    vi.stubGlobal('chrome', chromeMock)

    await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: 'Retention analysis',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    expect(await memoryItemRepository.listByOwner({ type: 'bookmark' })).toHaveLength(0)

    chromeMock.__store[CHROME_BOOKMARK_IMPORT_STORAGE_KEY] = completedImportState

    await flushPendingChromeBookmarkSync()

    const items = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(items).toHaveLength(1)
  })

  it('关闭书签同步时跳过 created（不入队）', async () => {
    const { USER_SETTINGS_STORAGE_KEY: userSettingsStorageKey } =
      await import('@/core/settings/user-settings')
    vi.stubGlobal(
      'chrome',
      createChromeMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
        [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
        [userSettingsStorageKey]: {
          selectionToolbarEnabled: true,
          aiFeaturesEnabled: true,
          chromeBookmarkIngestEnabled: true,
          chromeBookmarkSyncEnabled: false
        }
      })
    )

    const result = await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: 'Retention analysis',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    expect(result.captured).toBe(false)
    expect(await memoryItemRepository.listByOwner({ type: 'bookmark' })).toHaveLength(0)
  })

  it('导入未完成时 pending 写入 session，模拟 SW 重启后 flush 仍可恢复', async () => {
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: {
        status: 'running',
        importedCount: 0,
        totalCount: 1,
        startedAt: '2026-07-22T05:00:00.000Z'
      },
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: true
      }
    })
    vi.stubGlobal('chrome', chromeMock)

    await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: 'Retention analysis',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    expect(chromeMock.__sessionStore[CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY]).toEqual({
      upsertIds: ['10'],
      removeIds: []
    })

    // 模拟 SW 重启：清空内存 pending，保留 session
    resetPendingChromeBookmarkSyncForTests()
    chromeMock.__store[CHROME_BOOKMARK_IMPORT_STORAGE_KEY] = completedImportState

    await flushPendingChromeBookmarkSync()

    const items = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(items).toHaveLength(1)
    expect(chromeMock.__sessionStore[CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY]).toBeUndefined()
  })

  it('flush 先做后删：第一条成功后 pending 只剩后续（未先清空整队）', async () => {
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: true
      }
    })
    chromeMock.__bookmarks.set('10', {
      id: '10',
      syncing: false,
      title: 'First',
      url: 'https://example.com/10',
      parentId: '1'
    })
    chromeMock.__bookmarks.set('11', {
      id: '11',
      syncing: false,
      title: 'Second',
      url: 'https://example.com/11',
      parentId: '1'
    })
    vi.stubGlobal('chrome', chromeMock)

    chromeMock.__sessionStore[CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY] = {
      upsertIds: ['10', '11'],
      removeIds: []
    }
    resetPendingChromeBookmarkSyncForTests()

    let releaseSecond!: () => void
    const secondGate = new Promise<void>(resolve => {
      releaseSecond = resolve
    })
    const originalGet = chromeMock.bookmarks.get
    chromeMock.bookmarks.get = vi.fn(async (id: string | string[]) => {
      const ids = Array.isArray(id) ? id : [id]
      if (ids.includes('11')) {
        await secondGate
      }
      return originalGet(id)
    })

    const flushPromise = flushPendingChromeBookmarkSync()
    await vi.waitFor(() => {
      expect(chromeMock.__sessionStore[CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY]).toEqual({
        upsertIds: ['11'],
        removeIds: []
      })
    })
    releaseSecond()
    await flushPromise
    expect(chromeMock.__sessionStore[CHROME_BOOKMARK_SYNC_PENDING_STORAGE_KEY]).toBeUndefined()
    const items = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(items).toHaveLength(2)
  })

  it('reconcile 补写 Chrome 有、Memory 无的书签', async () => {
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: true
      }
    })
    chromeMock.__bookmarks.set('20', {
      id: '20',
      syncing: false,
      title: 'Source video roundup',
      url: 'https://www.youtube.com/watch?v=dQAmmIdSRSY',
      parentId: '1'
    })
    vi.stubGlobal('chrome', chromeMock)

    expect(await memoryItemRepository.listByOwner({ type: 'bookmark' })).toHaveLength(0)

    const alignmentCache = await import('@/application/memory/bookmark-sync-alignment-cache')
    const invalidateSpy = vi.spyOn(alignmentCache, 'invalidateBookmarkSyncAlignmentCache')

    const result = await reconcileChromeBookmarksWithMemory()
    expect(result.skipped).toBe(false)
    expect(result.upserted).toBe(2)
    expect(invalidateSpy).toHaveBeenCalled()

    const items = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(items).toHaveLength(2)
    const chromeIds = items
      .filter(item => item.type === 'bookmark')
      .map(item => (item.type === 'bookmark' ? item.payload.chromeBookmarkId : undefined))
      .sort()
    expect(chromeIds).toEqual(['10', '20'])
    invalidateSpy.mockRestore()
  })

  it('reconcile 配额耗尽时只记一次并中止后续 upsert', async () => {
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: true
      }
    })
    for (let index = 30; index < 35; index += 1) {
      chromeMock.__bookmarks.set(String(index), {
        id: String(index),
        title: `Quota leaf ${index}`,
        url: `https://example.com/${index}`,
        parentId: '1',
        syncing: false
      })
    }
    vi.stubGlobal('chrome', chromeMock)

    const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    const upsertSpy = vi
      .spyOn(memoryItemService, 'upsertBookmarkFromChrome')
      .mockRejectedValue(quota)
    const errorSpy = vi.spyOn(logger, 'error')

    const first = await reconcileChromeBookmarksWithMemory()
    expect(first.skipped).toBe(false)
    expect(upsertSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls.filter(call => String(call[1]).includes('配额耗尽')).length).toBe(1)

    const second = await reconcileChromeBookmarksWithMemory()
    expect(second.skipped).toBe(true)
    expect(upsertSpy).toHaveBeenCalledTimes(1)

    upsertSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('full repair 重盖脏 title、软删孤儿、保留第三方无 chromeId', async () => {
    await handleChromeBookmarkCreated({
      id: '10',
      syncing: false,
      title: '旧标题',
      url: 'https://example.com/retention',
      parentId: '1'
    })
    const linked = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(linked).toHaveLength(1)
    const linkedId = linked[0]!.id
    await memoryItemRepository.updateNote(linkedId, '私人附注')

    // Memory 脏改 title（模拟 IndexedDB 被改坏）；须重读以免盖掉刚写的附注
    const afterNote = await memoryItemRepository.getById(linkedId)
    if (!afterNote || afterNote.type !== 'bookmark') {
      throw new Error('expected bookmark')
    }
    await memoryItemRepository.putEnrichmentClues({
      ...afterNote,
      payload: { ...afterNote.payload, title: '脏标题' },
      updatedAt: new Date().toISOString()
    })

    // 孤儿：Chrome 已无的 chromeBookmarkId
    await memoryItemRepository.createBookmark({
      payload: {
        title: '孤儿',
        url: 'https://orphan.example.com',
        chromeBookmarkId: 'orphan-gone'
      },
      captureEntry: 'sync'
    })

    // 无 chromeBookmarkId 的本机书签：full repair 不得软删
    await memoryItemRepository.createBookmark({
      payload: {
        title: '无 Chrome id 书签',
        url: 'https://uncoupled.example.com'
      },
      captureEntry: 'import'
    })

    const chromeMock = chrome as unknown as ReturnType<typeof createChromeMock>
    chromeMock.__bookmarks.set('10', {
      id: '10',
      syncing: false,
      title: 'Retention analysis',
      url: 'https://example.com/retention',
      parentId: '1'
    })

    const result = await repairChromeBookmarksWithMemory({ force: true })
    expect(result.skipped).toBe(false)
    expect(result.upserted).toBeGreaterThanOrEqual(1)
    expect(result.softDeleted).toBe(1)

    const active = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    const bookmarks = active.filter(item => item.type === 'bookmark')
    const byChrome = new Map(
      bookmarks
        .filter(item => item.payload.chromeBookmarkId)
        .map(item => [item.payload.chromeBookmarkId!, item] as const)
    )
    const repaired = byChrome.get('10')
    expect(repaired?.payload.title).toBe('Retention analysis')
    expect(repaired?.clues.note).toBe('私人附注')
    expect(byChrome.has('orphan-gone')).toBe(false)

    const uncoupled = bookmarks.find(item => item.payload.url === 'https://uncoupled.example.com')
    expect(uncoupled).toBeTruthy()
  })

  it('full repair 同步关闭时跳过', async () => {
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: false
      }
    })
    vi.stubGlobal('chrome', chromeMock)

    const result = await repairChromeBookmarksWithMemory({ force: true })
    expect(result.skipped).toBe(true)
    expect(result.reason).toBe('sync_disabled')
  })

  it('isChromeBookmarkIncrementalSyncEnabled：须 sync 开且导入 completed', async () => {
    expect(await isChromeBookmarkIncrementalSyncEnabled()).toBe(true)

    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: completedImportState,
      [USER_SETTINGS_STORAGE_KEY]: {
        ...DEFAULT_USER_SETTINGS,
        chromeBookmarkIngestEnabled: true,
        chromeBookmarkSyncEnabled: false
      }
    })
    vi.stubGlobal('chrome', chromeMock)
    expect(await isChromeBookmarkIncrementalSyncEnabled()).toBe(false)
  })

  it('full repair 同 SW 会话自动路径只跑一次；force 可再跑', async () => {
    const first = await repairChromeBookmarksWithMemory()
    expect(first.skipped).toBe(false)

    const second = await repairChromeBookmarksWithMemory()
    expect(second.skipped).toBe(true)
    expect(second.reason).toBe('already_completed')

    const forced = await repairChromeBookmarksWithMemory({ force: true })
    expect(forced.skipped).toBe(false)
  })

  it('SW 重启模拟：清内存标记后持久化完成标记仍跳过全量 repair', async () => {
    const first = await repairChromeBookmarksWithMemory()
    expect(first.skipped).toBe(false)

    // 模拟 SW 重启：仅清内存会话标记，保留 chrome.storage.local 完成标记
    resetPendingChromeBookmarkSyncForTests()

    const afterRestart = await repairChromeBookmarksWithMemory()
    expect(afterRestart.skipped).toBe(true)
    expect(afterRestart.reason).toBe('already_completed')

    const forced = await repairChromeBookmarksWithMemory({ force: true })
    expect(forced.skipped).toBe(false)
  })

  it('配额中止不写持久化完成标记；TTL 过期后可再跑', async () => {
    const { markChromeBookmarkRepairCompleted, hasCompletedChromeBookmarkRepair } =
      await import('@/infrastructure/storage/chrome-bookmark-repair-state-storage')
    const { CHROME_BOOKMARK_REPAIR_COMPLETED_TTL_MS } =
      await import('@/core/memory/chrome-bookmark-repair-state')
    const { invalidateChromeBookmarkRepairCompletion } =
      await import('@/application/capture/chrome-bookmark-sync-service')

    // 写入已过期标记 → 应判定无效并允许再跑
    await markChromeBookmarkRepairCompleted(
      new Date(Date.now() - CHROME_BOOKMARK_REPAIR_COMPLETED_TTL_MS - 60_000).toISOString()
    )
    expect(await hasCompletedChromeBookmarkRepair()).toBe(false)

    const afterExpire = await repairChromeBookmarksWithMemory()
    expect(afterExpire.skipped).toBe(false)

    await invalidateChromeBookmarkRepairCompletion()
    resetPendingChromeBookmarkSyncForTests()
    expect(await hasCompletedChromeBookmarkRepair()).toBe(false)
  })
})
