import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  addChromeBookmarkDeleteTombstone,
  addChromeBookmarkDeleteTombstones,
  clearChromeBookmarkDeleteTombstones,
  readChromeBookmarkDeleteTombstoneIds
} from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'
import { CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY } from '@/core/memory/chrome-bookmark-delete-tombstone'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'

type StorageMap = Record<string, unknown>

const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OWNER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const profileA: LocalProfile = {
  localProfileId: OWNER_A,
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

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
    },
    __store: store
  }
}

describe('chrome-bookmark-delete-tombstone-storage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: profileA
      })
    )
  })

  it('写/读往返（按当前 owner 分桶）', async () => {
    expect((await readChromeBookmarkDeleteTombstoneIds()).size).toBe(0)
    await addChromeBookmarkDeleteTombstone('chrome-a')
    await addChromeBookmarkDeleteTombstone('chrome-a')
    await addChromeBookmarkDeleteTombstone('chrome-b')
    const ids = await readChromeBookmarkDeleteTombstoneIds()
    expect(ids.has('chrome-a')).toBe(true)
    expect(ids.has('chrome-b')).toBe(true)
    expect(ids.size).toBe(2)
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      [CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY]: {
        byOwner: { [OWNER_A]: ['chrome-a', 'chrome-b'] }
      }
    })
  })

  it('墓碑按 owner 隔离：A 的墓碑不影响 B', async () => {
    await addChromeBookmarkDeleteTombstone('shared-chrome-id', OWNER_A)
    expect((await readChromeBookmarkDeleteTombstoneIds(OWNER_A)).has('shared-chrome-id')).toBe(true)
    expect((await readChromeBookmarkDeleteTombstoneIds(OWNER_B)).has('shared-chrome-id')).toBe(
      false
    )
    await addChromeBookmarkDeleteTombstone('only-b', OWNER_B)
    expect((await readChromeBookmarkDeleteTombstoneIds(OWNER_A)).has('only-b')).toBe(false)
    expect((await readChromeBookmarkDeleteTombstoneIds(OWNER_B)).has('only-b')).toBe(true)
  })

  it('clear 只清指定 owner；另一 owner 保留', async () => {
    await addChromeBookmarkDeleteTombstone('chrome-a', OWNER_A)
    await addChromeBookmarkDeleteTombstone('chrome-b', OWNER_B)
    await clearChromeBookmarkDeleteTombstones(OWNER_A)
    expect((await readChromeBookmarkDeleteTombstoneIds(OWNER_A)).size).toBe(0)
    expect((await readChromeBookmarkDeleteTombstoneIds(OWNER_B)).has('chrome-b')).toBe(true)
  })

  it('clear 后当前 owner 集合为空', async () => {
    await addChromeBookmarkDeleteTombstone('chrome-a')
    expect((await readChromeBookmarkDeleteTombstoneIds()).size).toBe(1)
    await clearChromeBookmarkDeleteTombstones()
    expect((await readChromeBookmarkDeleteTombstoneIds()).size).toBe(0)
  })

  it('旧扁平 chromeBookmarkIds 迁入当前 owner', async () => {
    const chromeMock = createChromeStorageMock({
      [LOCAL_PROFILE_STORAGE_KEY]: profileA,
      [CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY]: {
        chromeBookmarkIds: ['legacy-1', 'legacy-2']
      }
    })
    vi.stubGlobal('chrome', chromeMock)

    const ids = await readChromeBookmarkDeleteTombstoneIds()
    expect(ids.has('legacy-1')).toBe(true)
    expect(ids.has('legacy-2')).toBe(true)
    expect(chromeMock.__store[CHROME_BOOKMARK_TOMBSTONE_STORAGE_KEY]).toEqual({
      byOwner: { [OWNER_A]: ['legacy-1', 'legacy-2'] }
    })
  })

  it('addChromeBookmarkDeleteTombstones 批量去重单次 RMW 写入', async () => {
    vi.mocked(chrome.storage.local.get).mockClear()
    vi.mocked(chrome.storage.local.set).mockClear()

    await addChromeBookmarkDeleteTombstones(['bm-1', 'bm-2', 'bm-1', '  ', 'bm-3'], OWNER_A)

    expect(chrome.storage.local.get).toHaveBeenCalledTimes(1)
    expect(chrome.storage.local.set).toHaveBeenCalledTimes(1)
    const ids = await readChromeBookmarkDeleteTombstoneIds(OWNER_A)
    expect([...ids].sort()).toEqual(['bm-1', 'bm-2', 'bm-3'])
  })
})
