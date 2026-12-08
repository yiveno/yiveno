/**
 * page_preview store：读写、LRU、URL 键、节流判定。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { shouldSkipOpenBackfillForThrottle } from '@/application/memory/page-preview-capture-service'
import {
  MEMORY_DATABASE_VERSION,
  MEMORY_PAGE_PREVIEW_META_STORE,
  MEMORY_PAGE_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  pagePreviewRepository,
  setPagePreviewLruLimitsForTests
} from '@/infrastructure/indexeddb/page-preview-repository'
import {
  buildPagePreviewId,
  isCapturablePagePreviewUrl,
  normalizePagePreviewUrlKey,
  PAGE_PREVIEW_OPEN_BACKFILL_MIN_INTERVAL_MS
} from '@/infrastructure/indexeddb/page-preview-types'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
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
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    }
  }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const ownerId = '11111111-1111-4111-8111-111111111111'

function jpegBlob(size = 64): Blob {
  return new Blob([new Uint8Array(size)], { type: 'image/jpeg' })
}

describe('page-preview url helpers', () => {
  it('normalizePagePreviewUrlKey 去 hash、小写 host、去尾斜杠', () => {
    expect(normalizePagePreviewUrlKey('https://Example.com/a/b/?q=1#frag')).toBe(
      'https://example.com/a/b?q=1'
    )
    expect(normalizePagePreviewUrlKey('https://example.com/a/')).toBe('https://example.com/a')
    expect(normalizePagePreviewUrlKey('chrome://extensions')).toBeNull()
  })

  it('isCapturablePagePreviewUrl 拒绝 web store 与非 http', () => {
    expect(isCapturablePagePreviewUrl('https://example.com/x')).toBe(true)
    expect(isCapturablePagePreviewUrl('https://chromewebstore.google.com/detail/x')).toBe(false)
    expect(isCapturablePagePreviewUrl('chrome-extension://abc/sidepanel.html')).toBe(false)
  })

  it('shouldSkipOpenBackfillForThrottle 一周内跳过', () => {
    const now = Date.parse('2026-11-24T00:00:00.000Z')
    const recent = new Date(now - PAGE_PREVIEW_OPEN_BACKFILL_MIN_INTERVAL_MS + 1000).toISOString()
    const old = new Date(now - PAGE_PREVIEW_OPEN_BACKFILL_MIN_INTERVAL_MS - 1000).toISOString()
    expect(shouldSkipOpenBackfillForThrottle(recent, now)).toBe(true)
    expect(shouldSkipOpenBackfillForThrottle(old, now)).toBe(false)
    expect(shouldSkipOpenBackfillForThrottle(undefined, now)).toBe(false)
  })
})

describe('pagePreviewRepository', () => {
  beforeEach(async () => {
    setPagePreviewLruLimitsForTests(null)
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('MEMORY_DATABASE_VERSION≥8 且新库含 memory_page_previews', async () => {
    expect(MEMORY_DATABASE_VERSION).toBeGreaterThanOrEqual(8)
    await initializeMemoryDatabase()
    expect(indexedDBManager.isOpen()).toBe(true)
    await indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readonly',
      async () => undefined
    )
  })

  it('put / get / touchShown 读写 Blob', async () => {
    const urlKey = 'https://example.com/preview'
    const blob = jpegBlob(128)
    const putResult = await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, urlKey),
      ownerId,
      urlKey,
      blob,
      byteSize: blob.size,
      width: 320,
      height: 200,
      capturedAt: '2026-11-20T00:00:00.000Z',
      lastShownAt: '2026-11-20T00:00:00.000Z',
      source: 'capture'
    })
    expect(putResult.evicted).toBe(0)

    const got = await pagePreviewRepository.getByUrl(ownerId, urlKey)
    expect(got?.byteSize).toBe(128)
    expect(got?.blob).toBeTruthy()
    expect(got?.width).toBe(320)

    const touched = await pagePreviewRepository.getAndTouchShown(
      ownerId,
      urlKey,
      '2026-11-24T12:00:00.000Z'
    )
    expect(touched?.lastShownAt).toBe('2026-11-24T12:00:00.000Z')

    const touchedBytes = await pagePreviewRepository.getAndTouchShownBytes(
      ownerId,
      urlKey,
      '2026-11-24T13:00:00.000Z'
    )
    expect(touchedBytes?.lastShownAt).toBe('2026-11-24T13:00:00.000Z')
    expect(touchedBytes?.bytes).toBeInstanceOf(ArrayBuffer)
    expect(touchedBytes?.bytes.byteLength).toBe(128)
    expect(touchedBytes?.mimeType).toBe('image/jpeg')
  })

  it('clearOwner 清空该 owner 全部预览', async () => {
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/a'),
      ownerId,
      urlKey: 'https://example.com/a',
      blob: jpegBlob(40),
      byteSize: 40,
      width: 320,
      height: 100,
      capturedAt: '2026-11-01T00:00:00.000Z',
      lastShownAt: '2026-11-01T00:00:00.000Z',
      source: 'capture'
    })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/b'),
      ownerId,
      urlKey: 'https://example.com/b',
      blob: jpegBlob(40),
      byteSize: 40,
      width: 320,
      height: 100,
      capturedAt: '2026-11-02T00:00:00.000Z',
      lastShownAt: '2026-11-02T00:00:00.000Z',
      source: 'open_backfill'
    })

    expect(await pagePreviewRepository.listByOwner(ownerId)).toHaveLength(2)
    expect(await pagePreviewRepository.clearOwner(ownerId)).toBe(2)
    expect(await pagePreviewRepository.listByOwner(ownerId)).toHaveLength(0)
  })

  it('putRecord 不调用 store.getAll；超条数淘汰最旧且计数回落；meta 缺失自愈', async () => {
    setPagePreviewLruLimitsForTests({ maxEntries: 2, maxBytes: 10_000 })
    const getAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll')

    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/lru-old'),
      ownerId,
      urlKey: 'https://example.com/lru-old',
      blob: jpegBlob(20),
      byteSize: 20,
      width: 320,
      height: 100,
      capturedAt: '2026-01-01T00:00:00.000Z',
      lastShownAt: '2026-01-01T00:00:00.000Z',
      source: 'capture'
    })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/lru-mid'),
      ownerId,
      urlKey: 'https://example.com/lru-mid',
      blob: jpegBlob(30),
      byteSize: 30,
      width: 320,
      height: 100,
      capturedAt: '2026-01-02T00:00:00.000Z',
      lastShownAt: '2026-01-02T00:00:00.000Z',
      source: 'capture'
    })
    getAllSpy.mockClear()
    const putKeep = await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/lru-keep'),
      ownerId,
      urlKey: 'https://example.com/lru-keep',
      blob: jpegBlob(40),
      byteSize: 40,
      width: 320,
      height: 100,
      capturedAt: '2026-01-03T00:00:00.000Z',
      lastShownAt: '2026-01-03T00:00:00.000Z',
      source: 'capture'
    })
    expect(getAllSpy).not.toHaveBeenCalled()
    expect(putKeep.evicted).toBe(1)
    expect(await pagePreviewRepository.getByUrl(ownerId, 'https://example.com/lru-old')).toBeNull()
    expect(
      await pagePreviewRepository.getByUrl(ownerId, 'https://example.com/lru-keep')
    ).not.toBeNull()
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(70)

    await pagePreviewRepository.deleteByUrl(ownerId, 'https://example.com/lru-mid')
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(40)

    await indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(
          transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE).delete(ownerId)
        )
      }
    )
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(40)
    getAllSpy.mockRestore()
  })

  it('超字节上限时继续淘汰最旧且保留刚写入', async () => {
    setPagePreviewLruLimitsForTests({ maxEntries: 100, maxBytes: 100 })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/bytes-a'),
      ownerId,
      urlKey: 'https://example.com/bytes-a',
      blob: jpegBlob(80),
      byteSize: 80,
      width: 320,
      height: 100,
      capturedAt: '2026-01-01T00:00:00.000Z',
      lastShownAt: '2026-01-01T00:00:00.000Z',
      source: 'capture'
    })
    // 写入 B 时 total=160>100 → 当场淘汰 A
    const putB = await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/bytes-b'),
      ownerId,
      urlKey: 'https://example.com/bytes-b',
      blob: jpegBlob(80),
      byteSize: 80,
      width: 320,
      height: 100,
      capturedAt: '2026-01-02T00:00:00.000Z',
      lastShownAt: '2026-01-02T00:00:00.000Z',
      source: 'capture'
    })
    expect(putB.evicted).toBe(1)
    expect(await pagePreviewRepository.getByUrl(ownerId, 'https://example.com/bytes-a')).toBeNull()

    // 写入 keep 时 total=130>100 → 淘汰 B，保留 keep
    const result = await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, 'https://example.com/bytes-keep'),
      ownerId,
      urlKey: 'https://example.com/bytes-keep',
      blob: jpegBlob(50),
      byteSize: 50,
      width: 320,
      height: 100,
      capturedAt: '2026-01-03T00:00:00.000Z',
      lastShownAt: '2026-01-03T00:00:00.000Z',
      source: 'capture'
    })
    expect(result.evicted).toBe(1)
    expect(await pagePreviewRepository.getByUrl(ownerId, 'https://example.com/bytes-b')).toBeNull()
    expect(
      await pagePreviewRepository.getByUrl(ownerId, 'https://example.com/bytes-keep')
    ).not.toBeNull()
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(50)
  })

  it('totalBytes 虚高漂移自愈且只触发一次；recompute 不 getAll', async () => {
    setPagePreviewLruLimitsForTests({ maxEntries: 10, maxBytes: 10_000 })
    const urlKey = 'https://example.com/drift-high'
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, urlKey),
      ownerId,
      urlKey,
      blob: jpegBlob(40),
      byteSize: 40,
      width: 320,
      height: 100,
      capturedAt: '2026-01-01T00:00:00.000Z',
      lastShownAt: '2026-01-01T00:00:00.000Z',
      source: 'capture'
    })
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(40)

    // 人为灌入虚高 meta
    await indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(
          transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE).put({
            ownerId,
            totalBytes: 9_999
          })
        )
      }
    )

    const storeGetAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    const indexGetAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll')
    // 无 victim 可删但仍超上限 → 重算写回
    setPagePreviewLruLimitsForTests({ maxEntries: 10, maxBytes: 50 })
    const putKeep = await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, urlKey),
      ownerId,
      urlKey,
      blob: jpegBlob(40),
      byteSize: 40,
      width: 320,
      height: 100,
      capturedAt: '2026-01-02T00:00:00.000Z',
      lastShownAt: '2026-01-02T00:00:00.000Z',
      source: 'capture'
    })
    expect(putKeep.evicted).toBe(0)
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(40)
    expect(storeGetAllSpy).not.toHaveBeenCalled()
    expect(indexGetAllSpy).not.toHaveBeenCalled()
    storeGetAllSpy.mockRestore()
    indexGetAllSpy.mockRestore()
  })

  it('deleteByUrl 负向漂移触发重算；put 覆盖同 id 字节增减正确', async () => {
    setPagePreviewLruLimitsForTests({ maxEntries: 10, maxBytes: 10_000 })
    const a = 'https://example.com/bytes-drift-a'
    const b = 'https://example.com/bytes-drift-b'
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, a),
      ownerId,
      urlKey: a,
      blob: jpegBlob(100),
      byteSize: 100,
      width: 320,
      height: 100,
      capturedAt: '2026-01-01T00:00:00.000Z',
      lastShownAt: '2026-01-01T00:00:00.000Z',
      source: 'capture'
    })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, b),
      ownerId,
      urlKey: b,
      blob: jpegBlob(50),
      byteSize: 50,
      width: 320,
      height: 100,
      capturedAt: '2026-01-02T00:00:00.000Z',
      lastShownAt: '2026-01-02T00:00:00.000Z',
      source: 'capture'
    })
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(150)

    // 覆盖 A：100 → 30
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(ownerId, a),
      ownerId,
      urlKey: a,
      blob: jpegBlob(30),
      byteSize: 30,
      width: 320,
      height: 100,
      capturedAt: '2026-01-03T00:00:00.000Z',
      lastShownAt: '2026-01-03T00:00:00.000Z',
      source: 'capture'
    })
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(80)

    // 人为把 meta 压低，再删 B → 负向漂移触发重算
    await indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(
          transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE).put({
            ownerId,
            totalBytes: 10
          })
        )
      }
    )
    await pagePreviewRepository.deleteByUrl(ownerId, b)
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(30)
  })
})
