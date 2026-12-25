import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import { loadExcerptMediaDisplaySnapshot } from '@/application/memory/load-excerpt-media-display'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import type { MemoryMediaRefRecord } from '@/infrastructure/indexeddb/memory-media-types'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = '2026-12-14T10:00:00.000Z'
const SHA = 'a'.repeat(64)

const localProfile: LocalProfile = {
  localProfileId: OWNER,
  createdAt: NOW,
  schemaVersion: 1
}

describe('loadExcerptMediaDisplaySnapshot', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({ [LOCAL_PROFILE_STORAGE_KEY]: localProfile })),
          set: vi.fn(async () => undefined),
          remove: vi.fn(async () => undefined)
        }
      }
    })
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    await initializeMemoryDatabase()
  })

  it('ready 缺 blob → 展示 failed/decode_failed 死态', async () => {
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](https://cdn.example.com/a.png)',
      nowIso: NOW
    })
    const readyMissingBlob: MemoryMediaRefRecord = {
      ...refs[0]!,
      status: 'ready',
      blobSha256: SHA,
      failureCode: null,
      nextRetryAt: null
    }
    await memoryMediaRepository.putRefsMany([readyMissingBlob])

    const snap = await loadExcerptMediaDisplaySnapshot(OWNER, ITEM)
    expect(snap.entries).toHaveLength(1)
    expect(snap.entries[0]?.status).toBe('failed')
    expect(snap.entries[0]?.failureCode).toBe('decode_failed')
    expect(snap.entries[0]?.objectUrl).toBeNull()
    snap.revokeAll()
  })
})
