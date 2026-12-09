/**
 * IDB v12：页预览 meta / LRU 复合索引 / 框选 by_captured / 摘录去重索引 + meta。
 * 含真实 v11 → v12 升库：缺键摘录去重 + 无 meta 预览 totalBytes 自愈 + purge 清零。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import {
  EXCERPT_DEDUPE_META_STORE,
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE,
  MEMORY_ITEM_STORE,
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU,
  MEMORY_PAGE_PREVIEW_META_STORE,
  MEMORY_PAGE_PREVIEW_STORE,
  MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED,
  MEMORY_REGION_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { buildPagePreviewId } from '@/infrastructure/indexeddb/page-preview-types'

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

const ownerId = localProfile.localProfileId

/** 打开指定版本；onupgradeneeded 走正式 upgradeMemoryDatabase。 */
function openMemoryDbAtVersion(version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEMORY_DATABASE_NAME, version)
    request.onupgradeneeded = event => {
      const database = request.result
      const transaction = request.transaction
      if (!transaction) {
        reject(new Error('upgrade 缺少 transaction'))
        return
      }
      upgradeMemoryDatabase(database, transaction, event.oldVersion, Number(event.newVersion))
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('openMemoryDbAtVersion 失败'))
  })
}

describe('YivenoMemoryDB · v12 迁移', () => {
  beforeEach(async () => {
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

  it('MEMORY_DATABASE_VERSION≥12 且含 meta/索引；旧条目完好', async () => {
    expect(MEMORY_DATABASE_VERSION).toBeGreaterThanOrEqual(12)
    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'v12 migration smoke',
        sourceUrl: 'https://example.com/v12',
        pageTitle: 'V12'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(item.type).toBe('text_excerpt')
    if (item.type === 'text_excerpt') {
      expect(item.payload.dedupeSourceKey).toBe('https://example.com/v12')
    }

    await initializeMemoryDatabase()
    expect(indexedDBManager.isOpen()).toBe(true)

    await indexedDBManager.withTransaction(
      [
        MEMORY_ITEM_STORE,
        MEMORY_PAGE_PREVIEW_STORE,
        MEMORY_PAGE_PREVIEW_META_STORE,
        MEMORY_REGION_PREVIEW_STORE,
        EXCERPT_DEDUPE_META_STORE
      ],
      'readonly',
      async transaction => {
        const itemStore = transaction.objectStore(MEMORY_ITEM_STORE)
        expect(itemStore.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE)).toBe(
          true
        )
        const previewStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        expect(previewStore.indexNames.contains(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU)).toBe(
          true
        )
        const regionStore = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
        expect(regionStore.indexNames.contains(MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED)).toBe(true)
      }
    )

    const still = await memoryItemRepository.getById(item.id)
    expect(still?.id).toBe(item.id)
  })

  it('v11 真实旧库升 v12：缺键摘录去重命中；预览 totalBytes 自愈；purge 后两张 meta 清零', async () => {
    const excerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'v11 legacy excerpt without dedupe key',
        sourceUrl: 'https://example.com/v11-legacy',
        pageTitle: 'V11'
      },
      now: () => '2026-01-01T00:00:00.000Z'
    })
    expect(excerpt.type).toBe('text_excerpt')
    if (excerpt.type !== 'text_excerpt') {
      return
    }
    const payload = { ...excerpt.payload }
    delete payload.dedupeSourceKey
    const legacyExcerpt = { ...excerpt, payload }
    const urlKey = 'https://example.com/v11-preview'
    const previewId = buildPagePreviewId(ownerId, urlKey)
    const bytes = new Uint8Array(64).buffer

    const v11 = await openMemoryDbAtVersion(11)
    await new Promise<void>((resolve, reject) => {
      const tx = v11.transaction([MEMORY_ITEM_STORE, MEMORY_PAGE_PREVIEW_STORE], 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('v11 seed 失败'))
      tx.objectStore(MEMORY_ITEM_STORE).put(legacyExcerpt)
      tx.objectStore(MEMORY_PAGE_PREVIEW_STORE).put({
        id: previewId,
        ownerId,
        urlKey,
        byteSize: 64,
        width: 320,
        height: 100,
        capturedAt: '2026-01-01T00:00:00.000Z',
        lastShownAt: '2026-01-01T00:00:00.000Z',
        source: 'capture',
        bytes,
        mimeType: 'image/jpeg'
      })
    })
    v11.close()
    resetMemoryDatabaseInitializationForTests()

    // 升到 v12
    await initializeMemoryDatabase()
    expect(indexedDBManager.isOpen()).toBe(true)
    await indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_META_STORE, EXCERPT_DEDUPE_META_STORE, MEMORY_PAGE_PREVIEW_STORE],
      'readonly',
      async transaction => {
        expect(transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE)).toBeTruthy()
        expect(transaction.objectStore(EXCERPT_DEDUPE_META_STORE)).toBeTruthy()
        const previewStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        expect(previewStore.indexNames.contains(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU)).toBe(
          true
        )
        // 升库本身不建 meta 行
        const previewMeta = await requestToPromise(
          transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE).get(ownerId)
        )
        expect(previewMeta).toBeUndefined()
      }
    )

    // 缺键摘录：createTextExcerpt 回填 + 去重命中
    const dup = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'v11 legacy excerpt without dedupe key',
        sourceUrl: 'https://example.com/v11-legacy',
        pageTitle: 'V11'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(dup.duplicate).toBe(true)
    expect(dup.item.id).toBe(legacyExcerpt.id)
    const healed = await memoryItemRepository.getById(legacyExcerpt.id)
    expect(healed?.type).toBe('text_excerpt')
    if (healed?.type === 'text_excerpt') {
      expect(healed.payload.dedupeSourceKey).toBe('https://example.com/v11-legacy')
    }

    // 无 meta 预览：读 totalBytes 自愈
    expect(await pagePreviewRepository.getTotalBytesForOwner(ownerId)).toBe(64)

    await purgeOwnerLocalData(ownerId, { clearGlobalPrivacyCaches: false })
    const metaCounts = await indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_META_STORE, EXCERPT_DEDUPE_META_STORE],
      'readonly',
      async transaction => {
        const previewMeta = await requestToPromise(
          transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE).get(ownerId)
        )
        const excerptMeta = await requestToPromise(
          transaction.objectStore(EXCERPT_DEDUPE_META_STORE).get(ownerId)
        )
        return { previewMeta, excerptMeta }
      }
    )
    expect(metaCounts.previewMeta).toBeUndefined()
    expect(metaCounts.excerptMeta).toBeUndefined()
  })
})
