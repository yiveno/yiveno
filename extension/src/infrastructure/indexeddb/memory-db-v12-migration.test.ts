/**
 * IDB v12：页预览 meta / LRU 复合索引 / 框选 by_captured / 摘录去重索引 + meta。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  EXCERPT_DEDUPE_META_STORE,
  MEMORY_DATABASE_VERSION,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE,
  MEMORY_ITEM_STORE,
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU,
  MEMORY_PAGE_PREVIEW_META_STORE,
  MEMORY_PAGE_PREVIEW_STORE,
  MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED,
  MEMORY_REGION_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager } from '@/infrastructure/indexeddb/manager'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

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
})
