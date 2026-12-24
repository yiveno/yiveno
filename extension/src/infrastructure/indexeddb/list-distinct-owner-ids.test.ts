/**
 * listDistinctOwnerIdsFromStore：行内 ownerId 优先于主键；
 * MEMORY_REGION_PREVIEW 形态（keyPath=id=memoryItemId）不得把条目 UUID 当 ownerId。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { MEMORY_REGION_PREVIEW_STORE } from '@/infrastructure/indexeddb/constants'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'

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

const ownerId = '22222222-2222-4222-8222-222222222222'
const memoryItemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('listDistinctOwnerIdsFromStore', () => {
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

  it('MEMORY_REGION_PREVIEW 形态：keyPath=id 时返回行内 ownerId，不把 memoryItemId 当桶', async () => {
    await initializeMemoryDatabase()
    await indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(
          transaction.objectStore(MEMORY_REGION_PREVIEW_STORE).put({
            id: memoryItemId,
            ownerId,
            memoryItemId,
            mimeType: 'image/jpeg',
            byteSize: 8,
            width: 10,
            height: 10,
            capturedAt: '2026-12-01T00:00:00.000Z',
            rectCss: { x: 0, y: 0, width: 10, height: 10 },
            viewport: { width: 800, height: 600 },
            devicePixelRatio: 1,
            bytes: new Uint8Array(8).buffer
          })
        )
      }
    )

    const owners = await listDistinctOwnerIdsFromStore(MEMORY_REGION_PREVIEW_STORE)
    expect(owners).toEqual([ownerId])
    expect(owners).not.toContain(memoryItemId)
  })
})
