/**
 * Batch B：框选预览 put 不 getAll；超条数按 capturedAt 淘汰最旧。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import {
  regionPreviewRepository,
  setRegionPreviewMaxEntriesForTests
} from '@/infrastructure/indexeddb/region-preview-repository'
import type { RegionPreviewStoredRow } from '@/infrastructure/indexeddb/region-preview-types'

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

function row(id: string, capturedAt: string, byteSize = 32): RegionPreviewStoredRow {
  return {
    id,
    ownerId,
    memoryItemId: id,
    mimeType: 'image/jpeg',
    byteSize,
    width: 100,
    height: 80,
    capturedAt,
    rectCss: { x: 0, y: 0, width: 100, height: 80 },
    viewport: { width: 1280, height: 720 },
    devicePixelRatio: 2,
    bytes: new Uint8Array(byteSize).buffer
  }
}

describe('regionPreviewRepository · LRU', () => {
  beforeEach(async () => {
    setRegionPreviewMaxEntriesForTests(null)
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

  it('put 不调用 getAll；超条数淘汰最旧且保留刚写入', async () => {
    setRegionPreviewMaxEntriesForTests(2)
    const getAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll')

    const oldId = '11111111-1111-4111-8111-aaaaaaaaaaaa'
    const midId = '11111111-1111-4111-8111-bbbbbbbbbbbb'
    const keepId = '11111111-1111-4111-8111-cccccccccccc'

    await regionPreviewRepository.put(row(oldId, '2026-01-01T00:00:00.000Z'))
    await regionPreviewRepository.put(row(midId, '2026-01-02T00:00:00.000Z'))
    getAllSpy.mockClear()
    await regionPreviewRepository.put(row(keepId, '2026-01-03T00:00:00.000Z'))
    expect(getAllSpy).not.toHaveBeenCalled()

    expect(await regionPreviewRepository.getByMemoryItemId(ownerId, oldId)).toBeNull()
    expect(await regionPreviewRepository.getByMemoryItemId(ownerId, midId)).not.toBeNull()
    expect(await regionPreviewRepository.getByMemoryItemId(ownerId, keepId)).not.toBeNull()
    getAllSpy.mockRestore()
  })
})
