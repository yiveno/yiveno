/**
 * Batch B2：第三方导入映射复合键 + 并发软删/编辑复读 + 跨桶隔离。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import {
  buildThirdPartyCorpusImportMapKey,
  memoryItemRepository
} from '@/infrastructure/indexeddb/memory-item-repository'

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

describe('Batch B2 · 第三方导入复合键与复读合并', () => {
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

  it('同 remoteId 跨 corpusSource 隔离；存量重复最新优先', async () => {
    const ownerId = localProfile.localProfileId
    const older = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        title: 'Older raindrop',
        url: 'https://raindrop.example.com/dup-old',
        corpusSource: 'raindrop',
        remoteId: 'shared-remote'
      },
      captureEntry: 'import',
      now: () => '2026-01-01T00:00:00.000Z'
    })
    const newer = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        title: 'Newer raindrop',
        url: 'https://raindrop.example.com/dup-new',
        corpusSource: 'raindrop',
        remoteId: 'shared-remote'
      },
      captureEntry: 'import',
      now: () => '2026-06-01T00:00:00.000Z'
    })
    const pocket = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        title: 'Pocket same remoteId',
        url: 'https://pocket.example.com/shared',
        corpusSource: 'pocket',
        remoteId: 'shared-remote'
      },
      captureEntry: 'import',
      now: () => '2026-03-01T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([older, newer, pocket])

    const raindropMap = await memoryItemRepository.buildThirdPartyCorpusRemoteIdMap('raindrop')
    const key = buildThirdPartyCorpusImportMapKey(ownerId, 'raindrop', 'shared-remote')
    expect(raindropMap.get(key)?.id).toBe(newer.id)

    const pocketMap = await memoryItemRepository.buildThirdPartyCorpusRemoteIdMap('pocket')
    const pocketKey = buildThirdPartyCorpusImportMapKey(ownerId, 'pocket', 'shared-remote')
    expect(pocketMap.get(pocketKey)?.id).toBe(pocket.id)
    expect(pocketMap.has(key)).toBe(false)

    const upserted = await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
      {
        payload: {
          title: 'Raindrop updated via map',
          url: 'https://raindrop.example.com/dup-updated',
          corpusSource: 'raindrop',
          remoteId: 'shared-remote'
        },
        captureEntry: 'import'
      },
      raindropMap
    )
    expect(upserted.id).toBe(newer.id)
    if (upserted.type === 'bookmark') {
      expect(upserted.payload.title).toBe('Raindrop updated via map')
    }
  })

  it('导入期间并发软删按未命中新建；并发编辑 note 不被覆盖', async () => {
    const ownerId = localProfile.localProfileId
    const existing = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        title: 'Concurrent base',
        url: 'https://raindrop.example.com/concurrent',
        corpusSource: 'raindrop',
        remoteId: 'rd-concurrent'
      },
      captureEntry: 'import',
      now: () => '2026-01-01T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([existing])
    const map = await memoryItemRepository.buildThirdPartyCorpusRemoteIdMap('raindrop')

    await memoryItemRepository.updateNote(existing.id, 'user note during import')
    const withNote = await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
      {
        payload: {
          title: 'Import title wins url',
          url: 'https://raindrop.example.com/concurrent-new',
          corpusSource: 'raindrop',
          remoteId: 'rd-concurrent'
        },
        captureEntry: 'import'
      },
      map
    )
    expect(withNote.id).toBe(existing.id)
    expect(withNote.clues.note).toBe('user note during import')
    if (withNote.type === 'bookmark') {
      expect(withNote.payload.title).toBe('Import title wins url')
    }

    await memoryItemRepository.softDelete(existing.id)
    const afterSoft = await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
      {
        payload: {
          title: 'After soft delete',
          url: 'https://raindrop.example.com/concurrent-revive',
          corpusSource: 'raindrop',
          remoteId: 'rd-concurrent'
        },
        captureEntry: 'import'
      },
      map
    )
    expect(afterSoft.id).not.toBe(existing.id)
    expect(afterSoft.deletedAt).toBeNull()
  })

  it('切换 owner 不跨桶覆写', async () => {
    const ownerA = localProfile.localProfileId
    const ownerB = '22222222-2222-4222-8222-222222222222'
    const aItem = createBookmarkMemoryItem({
      ownerId: ownerA,
      sourceLocalProfileId: ownerA,
      payload: {
        title: 'Owner A',
        url: 'https://raindrop.example.com/owner-a',
        corpusSource: 'raindrop',
        remoteId: 'rd-cross-owner'
      },
      captureEntry: 'import',
      now: () => '2026-01-01T00:00:00.000Z'
    })
    const bItem = createBookmarkMemoryItem({
      ownerId: ownerB,
      sourceLocalProfileId: ownerA,
      payload: {
        title: 'Owner B',
        url: 'https://raindrop.example.com/owner-b',
        corpusSource: 'raindrop',
        remoteId: 'rd-cross-owner'
      },
      captureEntry: 'import',
      now: () => '2026-01-02T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([aItem, bItem])

    const map = await memoryItemRepository.buildThirdPartyCorpusRemoteIdMap('raindrop')
    const keyA = buildThirdPartyCorpusImportMapKey(ownerA, 'raindrop', 'rd-cross-owner')
    const keyB = buildThirdPartyCorpusImportMapKey(ownerB, 'raindrop', 'rd-cross-owner')
    // 建表只扫当前 owner 活跃书签
    expect(map.get(keyA)?.id).toBe(aItem.id)
    expect(map.has(keyB)).toBe(false)

    const upserted = await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
      {
        payload: {
          title: 'Still owner A',
          url: 'https://raindrop.example.com/owner-a-updated',
          corpusSource: 'raindrop',
          remoteId: 'rd-cross-owner'
        },
        captureEntry: 'import'
      },
      map
    )
    expect(upserted.id).toBe(aItem.id)
    expect(upserted.ownerId).toBe(ownerA)

    const stillB = await memoryItemRepository.getById(bItem.id, ownerB)
    expect(stillB?.id).toBe(bItem.id)
    if (stillB?.type === 'bookmark') {
      expect(stillB.payload.title).toBe('Owner B')
    }
  })
})
