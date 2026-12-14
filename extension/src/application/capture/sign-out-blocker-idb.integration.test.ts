/**
 * 退出复审阻断：真实 IDB / 真实水位回写。
 * - 多桶 backup 三路径恢复 memory_notes 主键与 noteHitCounts
 * - 删云端 / 清本机水位复位后 pending 非零
 * - 空库 recount 不留空 meta；两桶同图 distinct=1
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { importLocalMemoryBackup } from '@/application/capture/import-local-memory-service'
import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { SYNC_PREFS_STORAGE_KEY } from '@/core/identity/sync-prefs'
import {
  MEMORY_MEDIA_BLOB_STORE,
  MEMORY_MEDIA_META_STORE
} from '@/infrastructure/indexeddb/constants'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import {
  buildMemoryNoteId,
  createEmptyMemoryNotesMeta,
  type MemoryNoteRecord
} from '@/infrastructure/indexeddb/memory-notes-types'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  getSyncPrefs,
  resetSyncPrefsToDefault,
  setSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'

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
    },
    runtime: { id: 'ext-sign-out-blocker-idb' }
  }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const ACCOUNT_A = '22222222-2222-4222-8222-222222222222'
const ACCOUNT_B = '33333333-3333-4333-8333-333333333333'
const ITEM_LOCAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM_ACCT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SHA = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'
const NOW = '2026-06-01T00:00:00.000Z'

function makeExcerpt(ownerId: string, id: string, updatedAt = NOW) {
  return createTextExcerptMemoryItem({
    ownerId,
    sourceLocalProfileId: localProfile.localProfileId,
    payload: {
      selectedText: `text-${id.slice(0, 8)}`,
      sourceUrl: `https://example.com/${id}`,
      pageTitle: `t-${id.slice(0, 8)}`,
      domain: 'example.com'
    },
    now: () => updatedAt
  })
}

function makeNote(ownerId: string, sourceMemoryItemId: string, text: string): MemoryNoteRecord {
  return {
    id: buildMemoryNoteId(ownerId, sourceMemoryItemId, 0),
    ownerId,
    sourceMemoryItemId,
    sourceType: 'text_excerpt',
    text,
    sourceQuote: text.slice(0, 8),
    topicAnchor: [],
    dreamRunId: 'dream_1',
    version: 1,
    schemaVersion: 1,
    sourceUpdatedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW
  }
}

function makeBlob(owner: string, sha256: string, byteSize = 16): MemoryMediaBlobRecord {
  return {
    id: buildMemoryMediaBlobId(owner, sha256),
    ownerId: owner,
    sha256,
    mimeType: 'image/webp',
    byteSize,
    width: 8,
    height: 8,
    originalByteSize: byteSize + 4,
    originalMimeType: 'image/png',
    encodedKind: 'webp',
    isAnimated: false,
    hasAlpha: true,
    thumbByteSize: 0,
    thumbWidth: 0,
    thumbHeight: 0,
    thumbMimeType: null,
    createdAt: NOW,
    lastAccessedAt: NOW,
    bytes: new ArrayBuffer(byteSize),
    thumbBytes: null
  }
}

function makeRef(
  owner: string,
  itemId: string,
  refKey: string,
  sha256: string
): MemoryMediaRefRecord {
  return {
    id: buildMemoryMediaRefId(owner, itemId, refKey),
    ownerId: owner,
    memoryItemId: itemId,
    refKey,
    sourceKind: 'markdown_image',
    sourceUrl: `https://cdn.example/${refKey}.png`,
    sourceUrlHash: refKey,
    urlLooksSigned: false,
    alt: 'alt',
    status: 'ready',
    blobSha256: sha256,
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: NOW,
    updatedAt: NOW
  }
}

describe('退出复审阻断 · 真实 IDB', () => {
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

  it('空库 recountMeta 不留空 meta 行', async () => {
    await initializeMemoryDatabase()
    await indexedDBManager.withTransaction(MEMORY_MEDIA_META_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(MEMORY_MEDIA_META_STORE).put({
          ownerId: localProfile.localProfileId,
          totalBytes: 0,
          blobCount: 0,
          updatedAt: NOW,
          softQuotaWarnedAt: null
        })
      )
    })
    await memoryMediaRepository.recountMeta(localProfile.localProfileId)
    expect(await memoryMediaRepository.getMeta(localProfile.localProfileId)).toBeNull()
  })

  it('两桶同图 ready distinct sha = 1', async () => {
    await initializeMemoryDatabase()
    const localItem = makeExcerpt(localProfile.localProfileId, ITEM_LOCAL)
    const acctItem = makeExcerpt(ACCOUNT_A, ITEM_ACCT)
    await memoryItemRepository.putMany([localItem, acctItem])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(localProfile.localProfileId, SHA),
      refs: [makeRef(localProfile.localProfileId, ITEM_LOCAL, 'l', SHA)]
    })
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ACCOUNT_A, SHA),
      refs: [makeRef(ACCOUNT_A, ITEM_ACCT, 'a', SHA)]
    })
    // 零引用 blob 不计
    await indexedDBManager.withTransaction(MEMORY_MEDIA_BLOB_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx
          .objectStore(MEMORY_MEDIA_BLOB_STORE)
          .put(
            makeBlob(
              localProfile.localProfileId,
              'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd'
            )
          )
      )
    })

    const count = await memoryMediaRepository.countDistinctReadySha256ForItems([
      { ownerId: localProfile.localProfileId, id: ITEM_LOCAL },
      { ownerId: ACCOUNT_A, id: ITEM_ACCT }
    ])
    expect(count).toBe(1)
  })

  it.each([
    {
      label: '退出态 → localProfile',
      currentOwnerId: localProfile.localProfileId
    },
    {
      label: '已登录原号',
      currentOwnerId: ACCOUNT_A
    },
    {
      label: '已登录新号',
      currentOwnerId: ACCOUNT_B
    }
  ] as const)('多桶 backup 恢复命题：$label', async ({ currentOwnerId }) => {
    // getCurrentOwnerId = binding ?? localProfile；此处直接 stub storage + mock binding 面
    // import 走 getCurrentOwnerId：写入 localProfile + 可选 binding
    const chrome = createChromeStorageMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile
    })
    vi.stubGlobal('chrome', chrome)

    // 通过 vi.spy 固定当前 owner（避免再 mock 整模块）
    const localProfileService = await import('@/infrastructure/identity/local-profile-service')
    const spy = vi.spyOn(localProfileService, 'getCurrentOwnerId').mockResolvedValue(currentOwnerId)

    try {
      const localExcerpt = {
        ...makeExcerpt(localProfile.localProfileId, ITEM_LOCAL),
        id: ITEM_LOCAL
      }
      const acctExcerpt = { ...makeExcerpt(ACCOUNT_A, ITEM_ACCT), id: ITEM_ACCT }
      const noteLocal = makeNote(localProfile.localProfileId, ITEM_LOCAL, 'local proposition text')
      const noteAcct = makeNote(ACCOUNT_A, ITEM_ACCT, 'account proposition text')
      const meta = {
        ...createEmptyMemoryNotesMeta(localProfile.localProfileId),
        noteHitCounts: {
          [`${noteLocal.id}#literal`]: 3,
          [`${noteAcct.id}#semantic`]: 5
        },
        dirty: false,
        lastCursor: 'old-cursor'
      }

      const envelope = buildLocalMemoryBackupEnvelope({
        ownerId: localProfile.localProfileId,
        sourceOwnerIds: [localProfile.localProfileId, ACCOUNT_A],
        items: [localExcerpt, acctExcerpt],
        memoryNotes: [noteLocal, noteAcct],
        memoryNotesMeta: meta,
        exportedAt: NOW
      })

      const result = await importLocalMemoryBackup({ content: JSON.stringify(envelope) })
      expect(result.restoredNotes).toBe(2)

      const expectedLocalNoteId = buildMemoryNoteId(currentOwnerId, ITEM_LOCAL, 0)
      const expectedAcctNoteId = buildMemoryNoteId(currentOwnerId, ITEM_ACCT, 0)

      const storedLocal = await memoryNotesRepository.getById(expectedLocalNoteId)
      const storedAcct = await memoryNotesRepository.getById(expectedAcctNoteId)
      expect(storedLocal?.ownerId).toBe(currentOwnerId)
      expect(storedAcct?.ownerId).toBe(currentOwnerId)
      expect(storedLocal?.text).toContain('local proposition')
      expect(storedAcct?.text).toContain('account proposition')

      // 同账号且源 owner 已是当前：主键可保持原样；否则应 remap
      if (currentOwnerId === ACCOUNT_A) {
        // ACCOUNT_A 源 note 可不 remap；localProfile 源 note 须 remap
        expect(storedAcct?.id).toBe(buildMemoryNoteId(ACCOUNT_A, ITEM_ACCT, 0))
        expect(storedLocal?.id).toBe(expectedLocalNoteId)
      } else if (currentOwnerId === localProfile.localProfileId) {
        expect(storedLocal?.id).toBe(noteLocal.id)
        expect(storedAcct?.id).toBe(expectedAcctNoteId)
      } else {
        expect(storedLocal?.id).toBe(expectedLocalNoteId)
        expect(storedAcct?.id).toBe(expectedAcctNoteId)
      }

      const restoredMeta = await memoryNotesMetaRepository.getMeta(currentOwnerId)
      expect(restoredMeta).not.toBeNull()
      expect(restoredMeta!.noteHitCounts[`${expectedLocalNoteId}#literal`]).toBe(3)
      expect(restoredMeta!.noteHitCounts[`${expectedAcctNoteId}#semantic`]).toBe(5)
      expect(restoredMeta!.dirty).toBe(true)
      expect(restoredMeta!.lastCursor).toBe('')
    } finally {
      spy.mockRestore()
    }
  })

  it('删云端水位复位后本机摘录 pending 非零', async () => {
    await initializeMemoryDatabase()
    await setSyncPrefs({
      enabled: true,
      lastPushedAt: '2026-05-01T00:00:00.000Z',
      lastPulledAt: '2026-05-01T00:00:00.000Z'
    })
    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'keep',
        sourceUrl: 'https://example.com/keep',
        pageTitle: 'keep',
        domain: 'example.com'
      },
      now: () => '2026-04-01T00:00:00.000Z'
    })

    // 模拟 DELETE_CLOUD_MEMORY 成功后的水位复位
    await resetSyncPrefsToDefault()
    const prefs = await getSyncPrefs()
    expect(prefs.lastPushedAt).toBeUndefined()
    expect(prefs.lastPulledAt).toBeUndefined()
    expect(chrome.storage.local.set).toHaveBeenCalled()

    const agg = await memoryItemRepository.aggregateOwnerSyncCounts(item.ownerId)
    expect(agg.pendingPush).toBe(1)
    expect(agg.syncable).toBe(1)
  })

  it('清本机水位复位后恢复旧备份水位 → pending 非零', async () => {
    await initializeMemoryDatabase()
    await setSyncPrefs({
      enabled: true,
      lastPushedAt: '2026-05-01T00:00:00.000Z',
      lastPulledAt: '2026-05-01T00:00:00.000Z'
    })
    // finalizeDeviceLocalVaultPurge 同款复位
    await resetSyncPrefsToDefault()
    expect((await getSyncPrefs()).lastPushedAt).toBeUndefined()

    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'restored',
        sourceUrl: 'https://example.com/restored',
        pageTitle: 'restored',
        domain: 'example.com'
      },
      now: () => '2026-06-01T12:00:00.000Z'
    })

    // 恢复旧备份水位（旧于条目）
    await setSyncPrefs({
      enabled: false,
      lastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    const bag = (await chrome.storage.local.get(SYNC_PREFS_STORAGE_KEY)) as StorageMap
    expect(bag[SYNC_PREFS_STORAGE_KEY]).toMatchObject({
      lastPushedAt: '2026-01-01T00:00:00.000Z'
    })

    const agg = await memoryItemRepository.aggregateOwnerSyncCounts(item.ownerId, {
      lastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    expect(agg.pendingPush).toBe(1)
  })
})
