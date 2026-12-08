/**
 * Batch B：第三方导入映射 — 大批量只全表扫描一次；更新/新建/文件内重复口径不变。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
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

describe('第三方导入 remoteId 映射', () => {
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

  it('2000 存量 + 500 upsert（更新/新建/文件内重复）全表扫描只一次', async () => {
    const ownerId = localProfile.localProfileId
    const existing = Array.from({ length: 2000 }, (_, index) =>
      createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: `Existing ${index}`,
          url: `https://raindrop.example.com/e/${index}`,
          corpusSource: 'raindrop',
          remoteId: `rd-e-${index}`
        },
        captureEntry: 'import',
        now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, index)).toISOString()
      })
    )
    await memoryItemRepository.putMany(existing)

    const scanSpy = vi.spyOn(memoryItemRepository, 'listAllActiveByOwner')
    const map = await memoryItemRepository.buildThirdPartyCorpusRemoteIdMap('raindrop')
    expect(map.size).toBe(2000)
    expect(scanSpy).toHaveBeenCalledTimes(1)

    // 200 更新 + 298 新建 + 文件内同 remoteId 两条（后者覆盖）
    for (let index = 0; index < 200; index += 1) {
      await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
        {
          payload: {
            title: `Updated ${index}`,
            url: `https://raindrop.example.com/e/${index}`,
            corpusSource: 'raindrop',
            remoteId: `rd-e-${index}`
          },
          captureEntry: 'import'
        },
        map
      )
    }
    for (let index = 0; index < 298; index += 1) {
      await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
        {
          payload: {
            title: `New ${index}`,
            url: `https://raindrop.example.com/n/${index}`,
            corpusSource: 'raindrop',
            remoteId: `rd-n-${index}`
          },
          captureEntry: 'import'
        },
        map
      )
    }
    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
      {
        payload: {
          title: 'Dup first',
          url: 'https://raindrop.example.com/dup',
          corpusSource: 'raindrop',
          remoteId: 'rd-dup'
        },
        captureEntry: 'import'
      },
      map
    )
    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus(
      {
        payload: {
          title: 'Dup second wins',
          url: 'https://raindrop.example.com/dup-final',
          corpusSource: 'raindrop',
          remoteId: 'rd-dup'
        },
        captureEntry: 'import'
      },
      map
    )

    // 映射路径下不应再触发 exhaustive 扫描
    expect(scanSpy).toHaveBeenCalledTimes(1)

    expect(await memoryItemRepository.countActiveByCorpusSource('raindrop')).toBe(2299)

    const updated = (await memoryItemRepository.listAllActiveByOwner({ type: 'bookmark' })).find(
      item =>
        item.type === 'bookmark' &&
        item.payload.corpusSource === 'raindrop' &&
        item.payload.remoteId === 'rd-e-0'
    )
    expect(updated?.type).toBe('bookmark')
    if (updated?.type === 'bookmark') {
      expect(updated.payload.title).toBe('Updated 0')
      expect(updated.id).toBe(existing[0]!.id)
    }

    const dup = (await memoryItemRepository.listAllActiveByOwner({ type: 'bookmark' })).filter(
      item =>
        item.type === 'bookmark' &&
        item.payload.corpusSource === 'raindrop' &&
        item.payload.remoteId === 'rd-dup'
    )
    expect(dup).toHaveLength(1)
    if (dup[0]?.type === 'bookmark') {
      expect(dup[0].payload.title).toBe('Dup second wins')
      expect(dup[0].payload.url).toBe('https://raindrop.example.com/dup-final')
    }
  }, 120_000)
})
