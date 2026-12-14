/**
 * 详情媒体快照：ready → ObjectURL；匹配；revoke；轮询门控。
 */
import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  excerptMediaSnapshotNeedsPoll,
  findExcerptMediaDisplayEntry,
  loadExcerptMediaDisplaySnapshot
} from '@/application/memory/load-excerpt-media-display'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { makeTinyPngBytes } from '@/infrastructure/media/image-fixtures'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-12-14T10:00:00.000Z'
const SHA = 'a'.repeat(64)

const localProfile: LocalProfile = {
  localProfileId: OWNER,
  createdAt: NOW,
  schemaVersion: 1
}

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
            const out: StorageMap = {}
            for (const key of keys) {
              out[key] = store[key]
            }
            return out
          }
          return { ...keys, ...store }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        })
      }
    }
  }
}

function makeReadyRef(sourceUrl: string, firstFrameOnly = false): MemoryMediaRefRecord {
  const refKey = 'mdabcd1234abcd12'
  return {
    id: buildMemoryMediaRefId(OWNER, ITEM, refKey),
    ownerId: OWNER,
    memoryItemId: ITEM,
    refKey,
    sourceKind: 'markdown_image',
    sourceUrl,
    sourceUrlHash: 'b'.repeat(64),
    urlLooksSigned: false,
    alt: 'diagram',
    status: 'ready',
    blobSha256: SHA,
    failureCode: null,
    firstFrameOnly,
    attemptCount: 1,
    lastAttemptAt: NOW,
    nextRetryAt: null,
    createdAt: NOW,
    updatedAt: NOW
  }
}

function makeBlob(): MemoryMediaBlobRecord {
  const bytes = Uint8Array.from(makeTinyPngBytes()).buffer
  return {
    id: buildMemoryMediaBlobId(OWNER, SHA),
    ownerId: OWNER,
    sha256: SHA,
    mimeType: 'image/png',
    byteSize: bytes.byteLength,
    width: 40,
    height: 20,
    originalByteSize: bytes.byteLength,
    originalMimeType: 'image/png',
    encodedKind: 'png',
    isAnimated: false,
    hasAlpha: false,
    thumbByteSize: 0,
    thumbWidth: 0,
    thumbHeight: 0,
    thumbMimeType: null,
    createdAt: NOW,
    lastAccessedAt: NOW,
    bytes,
    thumbBytes: null
  }
}

async function putActiveExcerpt(): Promise<void> {
  await initializeMemoryDatabase()
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: OWNER,
    payload: {
      selectedText: '![x](https://cdn.example.com/a.png)',
      pageTitle: ''
    },
    captureEntry: 'manual'
  })
  const toPut = { ...item, id: ITEM, deletedAt: null }
  await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
    await requestToPromise(tx.objectStore(MEMORY_ITEM_STORE).put(toPut))
  })
}

describe('loadExcerptMediaDisplaySnapshot', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', createChromeStorageMock({ [LOCAL_PROFILE_STORAGE_KEY]: localProfile }))
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('ready 图生成 blob ObjectURL，并带回宽高 / firstFrameOnly', async () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-local')
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)

    await putActiveExcerpt()
    const ref = makeReadyRef('https://cdn.example.com/a.png', true)
    const put = await memoryMediaRepository.putBlobWithRefsIfItemAlive({
      blob: makeBlob(),
      refs: [ref],
      memoryItemStoreName: MEMORY_ITEM_STORE
    })
    expect(put.committed).toBe(true)

    const snapshot = await loadExcerptMediaDisplaySnapshot(OWNER, ITEM)
    expect(snapshot.entries).toHaveLength(1)
    const entry = snapshot.entries[0]!
    expect(entry.status).toBe('ready')
    expect(entry.objectUrl).toBe('blob:mock-local')
    expect(entry.width).toBe(40)
    expect(entry.height).toBe(20)
    expect(entry.firstFrameOnly).toBe(true)
    expect(createSpy).toHaveBeenCalled()

    snapshot.revokeAll()
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-local')
    snapshot.revokeAll()
    expect(revokeSpy).toHaveBeenCalledTimes(1)
  })

  it('findExcerptMediaDisplayEntry 按规范化 URL 匹配', () => {
    const entries = [
      {
        refId: 'r1',
        refKey: 'md1',
        sourceUrl: 'https://cdn.example.com/a.png',
        status: 'pending' as const,
        failureCode: null,
        firstFrameOnly: false,
        width: null,
        height: null,
        objectUrl: null
      }
    ]
    expect(findExcerptMediaDisplayEntry(entries, 'https://cdn.example.com/a.png#frag')?.refId).toBe(
      'r1'
    )
    expect(findExcerptMediaDisplayEntry(entries, null)).toBeNull()
  })

  it('未终态需要轮询；全终态停', () => {
    expect(
      excerptMediaSnapshotNeedsPoll([
        {
          refId: '1',
          refKey: 'a',
          sourceUrl: 'https://x/a.png',
          status: 'pending',
          failureCode: null,
          firstFrameOnly: false,
          width: null,
          height: null,
          objectUrl: null
        }
      ])
    ).toBe(true)
    expect(
      excerptMediaSnapshotNeedsPoll([
        {
          refId: '1',
          refKey: 'a',
          sourceUrl: 'https://x/a.png',
          status: 'ready',
          failureCode: null,
          firstFrameOnly: false,
          width: 1,
          height: 1,
          objectUrl: 'blob:x'
        }
      ])
    ).toBe(false)
  })
})
