/**
 * media-save-local-fetch-fix：保存带图后 pending 走源站队列，金库条不误报「存本机」。
 */

import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getExcerptMediaRepairInventory } from '@/application/memory/excerpt-media-repair-service'
import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import { resolveExcerptMediaRepairBarSurface } from '@/core/memory/excerpt-media-repair-prompt-visibility'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import { clearExcerptMediaRepairInventoryCache } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = '2026-12-26T08:00:00.000Z'

const localProfile: LocalProfile = {
  localProfileId: OWNER,
  createdAt: NOW,
  schemaVersion: 1
}

function createChromeStorageMock() {
  const localStore: Record<string, unknown> = {
    [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
    [MEMORY_VAULT_REVISION_LOCAL_KEY]: 1
  }
  const sessionStore: Record<string, unknown> = {}
  const makeArea = (store: Record<string, unknown>) => ({
    get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
      if (typeof keys === 'string') {
        return { [keys]: store[keys] }
      }
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.map(key => [key, store[key]]))
      }
      const out: Record<string, unknown> = { ...keys }
      for (const key of Object.keys(keys)) {
        if (key in store) {
          out[key] = store[key]
        }
      }
      return out
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        delete store[key]
      }
    })
  })
  return {
    storage: { local: makeArea(localStore), session: makeArea(sessionStore) },
    alarms: {
      create: vi.fn(async () => undefined),
      get: vi.fn(async () => undefined),
      clear: vi.fn(async () => true),
      onAlarm: { addListener: vi.fn() }
    }
  }
}

describe('media-save-local-fetch-fix', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', createChromeStorageMock())
    vi.stubGlobal('crypto', {
      randomUUID: () => '11111111-1111-4111-8111-111111111111',
      subtle: globalThis.crypto.subtle
    })
    await initializeMemoryDatabase()
    await clearExcerptMediaRepairInventoryCache()
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    resetMemoryDatabaseInitializationForTests()
  })

  it('新保存五张 pending：盘点存量缺口为 0，源站剩余 5，条面为 source_fetching', async () => {
    const lines: string[] = []
    for (let i = 0; i < 5; i += 1) {
      lines.push(`![n${i}](https://cdn.example.com/save-${i}.png)`)
    }
    const selectedText = lines.join('\n')

    const item = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: OWNER,
      payload: { selectedText, pageTitle: 'p' },
      captureEntry: 'manual',
      now: () => NOW
    })
    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(MEMORY_ITEM_STORE).put({ ...item, id: ITEM, deletedAt: null })
      )
    })

    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText,
      nowIso: NOW
    })
    expect(refs).toHaveLength(5)
    await memoryMediaRepository.putRefsMany(refs)

    const inv = await getExcerptMediaRepairInventory({ forceRefresh: true })
    expect(inv.excerptCount).toBe(0)
    expect(inv.imageCount).toBe(0)
    expect(inv.sourceFetchQueueRemaining).toBe(5)
    expect(inv.sourceMediaFetchInFlight).toBe(true)
    expect(inv.cloudMediaPullInFlight).toBe(false)

    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: inv.excerptCount,
        cloudMediaPullInFlight: inv.cloudMediaPullInFlight,
        sourceMediaFetchInFlight: inv.sourceMediaFetchInFlight
      })
    ).toBe('source_fetching')
  })

  it('抓取失败终态 failed：计入存量缺口并显示 manual', async () => {
    const selectedText = '![x](https://cdn.example.com/fail.png)'
    const item = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: OWNER,
      payload: { selectedText, pageTitle: 'p' },
      captureEntry: 'manual',
      now: () => NOW
    })
    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(MEMORY_ITEM_STORE).put({ ...item, id: ITEM, deletedAt: null })
      )
    })

    const [ref] = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText,
      nowIso: NOW
    })
    if (!ref) {
      throw new Error('expected media ref')
    }
    await memoryMediaRepository.putRefsMany([
      {
        ...ref,
        status: 'failed',
        failureCode: 'gone'
      }
    ])

    const inv = await getExcerptMediaRepairInventory({ forceRefresh: true })
    expect(inv.excerptCount).toBe(1)
    expect(inv.imageCount).toBe(1)
    expect(inv.sourceFetchQueueRemaining).toBe(0)
    expect(inv.sourceMediaFetchInFlight).toBe(false)

    expect(
      resolveExcerptMediaRepairBarSurface({
        repairPhase: 'idle',
        excerptCount: inv.excerptCount,
        cloudMediaPullInFlight: false,
        sourceMediaFetchInFlight: false
      })
    ).toBe('manual')
  })
})
