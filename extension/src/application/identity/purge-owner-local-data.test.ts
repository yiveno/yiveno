/**
 * AG-OPT-01 Batch 2：purge 整桶清零 + replace 保留不可重建资产。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY } from '@/core/behavior/behavior-history-import-state'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { buildPortraitFactId } from '@/core/portrait/portrait-facts'
import { RECALL_TELEMETRY_LOCAL_KEY } from '@/infrastructure/analytics/recall-telemetry-store'
import {
  BEHAVIOR_STATS_STORE,
  DREAMING_DUPLICATE_GROUP_STORE,
  KEYWORD_INDEX_META_STORE,
  KEYWORD_POSTING_STORE,
  MEMORY_ITEM_STORE,
  MEMORY_LINK_STATUS_STORE,
  MEMORY_NOTE_EMBEDDING_STORE,
  MEMORY_NOTES_META_STORE,
  MEMORY_NOTES_STORE,
  MEMORY_PAGE_PREVIEW_STORE,
  MEMORY_REGION_PREVIEW_STORE,
  BOOKMARK_NOTE_ANNOTATIONS_STORE,
  PORTRAIT_FACTS_STORE,
  USER_PREFERENCES_STORE
} from '@/infrastructure/indexeddb/constants'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { dreamingDuplicateGroupRepository } from '@/infrastructure/indexeddb/dreaming-duplicate-group-repository'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryLinkStatusRepository } from '@/infrastructure/indexeddb/memory-link-status-repository'
import { buildMemoryLinkStatusId } from '@/infrastructure/indexeddb/memory-link-status-types'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { buildMemoryNoteId } from '@/core/dreaming/memory-notes-types'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import {
  buildPagePreviewId,
  normalizePagePreviewUrlKey
} from '@/infrastructure/indexeddb/page-preview-types'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import { PORTRAIT_CLUSTER_CACHE_STORAGE_KEY } from '@/infrastructure/storage/portrait-cluster-cache-storage'
import { PORTRAIT_NARRATIVE_CACHE_STORAGE_KEY } from '@/infrastructure/storage/portrait-narrative-cache-storage'
import { RECALL_OUTCOME_PAIRS_LOCAL_KEY } from '@/infrastructure/storage/recall-outcome-pairs-storage'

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
    _store: store
  }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const accountId = '22222222-2222-4222-8222-222222222222'
const nowIso = '2026-12-05T12:00:00.000Z'

const KEEP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DROP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const LOCAL_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

/** 14 表：按 owner 统计行数（含 user_preferences + bookmark_note_annotations）。 */
async function countOwnerRows(ownerId: string): Promise<Record<string, number>> {
  await initializeMemoryDatabase()
  return indexedDBManager.withTransaction(
    [
      MEMORY_ITEM_STORE,
      KEYWORD_POSTING_STORE,
      KEYWORD_INDEX_META_STORE,
      MEMORY_NOTES_STORE,
      MEMORY_NOTES_META_STORE,
      DREAMING_DUPLICATE_GROUP_STORE,
      MEMORY_LINK_STATUS_STORE,
      MEMORY_NOTE_EMBEDDING_STORE,
      MEMORY_PAGE_PREVIEW_STORE,
      BEHAVIOR_STATS_STORE,
      PORTRAIT_FACTS_STORE,
      USER_PREFERENCES_STORE,
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      MEMORY_REGION_PREVIEW_STORE
    ],
    'readonly',
    async transaction => {
      const countByOwnerField = async (storeName: string): Promise<number> => {
        const all = (await requestToPromise(transaction.objectStore(storeName).getAll())) as Array<{
          ownerId?: string
        }>
        return all.filter(row => row?.ownerId === ownerId).length
      }

      const postings = (await requestToPromise(
        transaction.objectStore(KEYWORD_POSTING_STORE).getAllKeys()
      )) as IDBValidKey[]
      const postingCount = postings.filter(key => String(key).startsWith(`${ownerId}\0`)).length
      const metaRaw = await requestToPromise(
        transaction.objectStore(KEYWORD_INDEX_META_STORE).get(ownerId)
      )

      return {
        memory_items: await countByOwnerField(MEMORY_ITEM_STORE),
        keyword_postings: postingCount,
        keyword_index_meta: metaRaw == null ? 0 : 1,
        memory_notes: await countByOwnerField(MEMORY_NOTES_STORE),
        memory_notes_meta: await countByOwnerField(MEMORY_NOTES_META_STORE),
        dreaming_duplicate_groups: await countByOwnerField(DREAMING_DUPLICATE_GROUP_STORE),
        memory_link_status: await countByOwnerField(MEMORY_LINK_STATUS_STORE),
        memory_note_embeddings: await countByOwnerField(MEMORY_NOTE_EMBEDDING_STORE),
        memory_page_previews: await countByOwnerField(MEMORY_PAGE_PREVIEW_STORE),
        behavior_stats: await countByOwnerField(BEHAVIOR_STATS_STORE),
        portrait_facts: await countByOwnerField(PORTRAIT_FACTS_STORE),
        user_preferences: await countByOwnerField(USER_PREFERENCES_STORE),
        bookmark_note_annotations: await countByOwnerField(BOOKMARK_NOTE_ANNOTATIONS_STORE),
        memory_region_previews: await countByOwnerField(MEMORY_REGION_PREVIEW_STORE)
      }
    }
  )
}

async function seedOwnerDerived(ownerId: string, keepId: string, dropId: string): Promise<void> {
  const keepUrl = `https://keep.example/${ownerId}`
  const dropUrl = `https://drop.example/${ownerId}`

  await memoryNotesRepository.putProposition({
    ownerId,
    sourceMemoryItemId: keepId,
    sourceType: 'bookmark',
    text: 'Keep proposition with enough content.',
    sourceQuote: 'Keep',
    dreamRunId: 'dream_test_keep',
    sourceUpdatedAt: nowIso,
    propositionIndex: 0
  })
  await memoryNotesRepository.putProposition({
    ownerId,
    sourceMemoryItemId: dropId,
    sourceType: 'bookmark',
    text: 'Drop proposition with enough content.',
    sourceQuote: 'Drop',
    dreamRunId: 'dream_test_drop',
    sourceUpdatedAt: nowIso,
    propositionIndex: 0
  })
  await memoryNotesMetaRepository.getOrCreateMeta(ownerId)

  const noteId = buildMemoryNoteId(ownerId, keepId, 0)
  await memoryNoteEmbeddingRepository.putRecord({
    id: noteId,
    ownerId,
    sourceMemoryItemId: keepId,
    inputText: 'Keep proposition with enough content.',
    embedding: [0.1, 0.2, 0.3],
    embeddingModel: 'test-embed',
    embeddingDim: 3,
    createdAt: nowIso,
    updatedAt: nowIso
  })

  await memoryLinkStatusRepository.putRecord({
    id: buildMemoryLinkStatusId(ownerId, keepId),
    ownerId,
    sourceMemoryItemId: keepId,
    linkStatus: 'ok',
    lastCheckedAt: nowIso,
    consecutiveFailures: 0
  })
  await memoryLinkStatusRepository.putRecord({
    id: buildMemoryLinkStatusId(ownerId, dropId),
    ownerId,
    sourceMemoryItemId: dropId,
    linkStatus: 'ok',
    lastCheckedAt: nowIso,
    consecutiveFailures: 0
  })

  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer
  await regionPreviewRepository.put({
    id: keepId,
    ownerId,
    memoryItemId: keepId,
    mimeType: 'image/jpeg',
    byteSize: jpeg.byteLength,
    width: 10,
    height: 10,
    capturedAt: nowIso,
    rectCss: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 },
    devicePixelRatio: 1,
    bytes: jpeg
  })
  await regionPreviewRepository.put({
    id: dropId,
    ownerId,
    memoryItemId: dropId,
    mimeType: 'image/jpeg',
    byteSize: jpeg.byteLength,
    width: 10,
    height: 10,
    capturedAt: nowIso,
    rectCss: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 },
    devicePixelRatio: 1,
    bytes: jpeg
  })

  const keepKey = normalizePagePreviewUrlKey(keepUrl)!
  const dropKey = normalizePagePreviewUrlKey(dropUrl)!
  await pagePreviewRepository.putRecord({
    id: buildPagePreviewId(ownerId, keepKey),
    ownerId,
    urlKey: keepKey,
    byteSize: 4,
    width: 10,
    height: 10,
    capturedAt: nowIso,
    lastShownAt: nowIso,
    source: 'capture',
    blob: new Blob([jpeg], { type: 'image/jpeg' })
  })
  await pagePreviewRepository.putRecord({
    id: buildPagePreviewId(ownerId, dropKey),
    ownerId,
    urlKey: dropKey,
    byteSize: 4,
    width: 10,
    height: 10,
    capturedAt: nowIso,
    lastShownAt: nowIso,
    source: 'capture',
    blob: new Blob([jpeg], { type: 'image/jpeg' })
  })

  await portraitFactsRepository.put({
    id: buildPortraitFactId(ownerId, 'contentTerm', 'coffee'),
    ownerId,
    slot: 'contentTerm',
    value: 'coffee',
    credibility: 0.7,
    state: 'corroborated',
    sources: [{ type: 'behavior', ref: 'example.com', score: 0.7, observedAt: nowIso }],
    inPortrait: true,
    createdAt: nowIso,
    updatedAt: nowIso,
    validFrom: nowIso,
    validTo: null,
    learnedAt: nowIso,
    lastDecayAt: null
  })

  await bookmarkNoteAnnotationRepository.put({
    id: `${ownerId}\0https://keep.example/${ownerId}`,
    ownerId,
    urlKey: `https://keep.example/${ownerId}`,
    url: `https://keep.example/${ownerId}`,
    note: 'seed bookmark note for purge',
    createdAt: nowIso,
    updatedAt: nowIso
  })

  await userPreferencesRepository.create({
    id: crypto.randomUUID(),
    ownerId,
    text: 'seed preference for purge',
    source: 'manual',
    nowIso
  })

  await behaviorStatsRepository.upsert({
    ownerId,
    url: `https://stats.example/${ownerId}`,
    visitCount: 3,
    lastVisitTime: Date.parse(nowIso),
    totalDwellMs: 0
  })

  await dreamingDuplicateGroupRepository.upsertLink({
    id: `${ownerId}\0fold-test`,
    ownerId,
    foldKey: 'fold-test',
    enrichmentReuseKey: null,
    embedReuseKey: null,
    sourceMemoryItemId: keepId
  })
  await dreamingDuplicateGroupRepository.upsertLink({
    id: `${ownerId}\0fold-test`,
    ownerId,
    foldKey: 'fold-test',
    enrichmentReuseKey: null,
    embedReuseKey: null,
    sourceMemoryItemId: dropId
  })

  await keywordIndexRepository.ensureReadyForOwner(ownerId)
}

describe('purgeOwnerLocalData / replaceOwnerItems 边界', () => {
  let chromeMock: ReturnType<typeof createChromeStorageMock>

  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    chromeMock = createChromeStorageMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
      [BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]: {
        status: 'completed',
        importedCount: 1,
        skippedCount: 0,
        startedAt: nowIso,
        completedAt: nowIso
      },
      [RECALL_OUTCOME_PAIRS_LOCAL_KEY]: { pairs: [] },
      [RECALL_TELEMETRY_LOCAL_KEY]: { events: [] },
      [PORTRAIT_CLUSTER_CACHE_STORAGE_KEY]: {
        entries: { sig: { clusters: [{ label: 'a', items: ['x'] }], locale: 'en' } }
      },
      [PORTRAIT_NARRATIVE_CACHE_STORAGE_KEY]: {
        entries: { sig: { text: 'hello', locale: 'en' } }
      }
    })
    vi.stubGlobal('chrome', chromeMock)

    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('三删除路径共用 purge：目标 owner 13 表归零；不动 localProfile 桶；清全局隐私缓存', async () => {
    const keep = createBookmarkMemoryItem({
      ownerId: accountId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Keep', url: `https://keep.example/${accountId}` },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const drop = createBookmarkMemoryItem({
      ownerId: accountId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Drop', url: `https://drop.example/${accountId}` },
      captureEntry: 'popup',
      now: () => nowIso
    })
    // 固定 id 便于派生行对齐
    const keepFixed = { ...keep, id: KEEP_ID }
    const dropFixed = { ...drop, id: DROP_ID }
    await memoryItemRepository.putMany([keepFixed, dropFixed])
    await seedOwnerDerived(accountId, KEEP_ID, DROP_ID)

    const localOnly = createBookmarkMemoryItem({
      ownerId: localProfile.localProfileId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Local', url: 'https://local.example/keep' },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([{ ...localOnly, id: LOCAL_ID }])

    const before = await countOwnerRows(accountId)
    expect(before.memory_items).toBe(2)
    expect(before.portrait_facts).toBe(1)
    expect(before.user_preferences).toBe(1)
    expect(before.bookmark_note_annotations).toBe(1)
    expect(before.behavior_stats).toBe(1)
    expect(before.memory_region_previews).toBe(2)
    expect(before.memory_page_previews).toBe(2)

    // DELETE_ACCOUNT / CLEAR_LOCAL_MEMORY / AUTH_SIGN_OUT clear_local 同走此编排
    await purgeOwnerLocalData(accountId, { clearGlobalPrivacyCaches: true })

    const after = await countOwnerRows(accountId)
    for (const [store, count] of Object.entries(after)) {
      expect(count, store).toBe(0)
    }

    const localRows = await countOwnerRows(localProfile.localProfileId)
    expect(localRows.memory_items).toBe(1)

    expect(chromeMock._store[BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY]).toBeUndefined()
    expect(chromeMock._store[RECALL_OUTCOME_PAIRS_LOCAL_KEY]).toBeUndefined()
    expect(chromeMock._store[RECALL_TELEMETRY_LOCAL_KEY]).toBeUndefined()
    expect(chromeMock._store[PORTRAIT_CLUSTER_CACHE_STORAGE_KEY]).toBeUndefined()
    expect(chromeMock._store[PORTRAIT_NARRATIVE_CACHE_STORAGE_KEY]).toBeUndefined()
  })

  it('replaceOwnerItems：同步合并后裁剪图 / 页预览 / 画像仍在；仅联动清被删条目派生', async () => {
    const keep = createBookmarkMemoryItem({
      ownerId: accountId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Keep', url: `https://keep.example/${accountId}` },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const drop = createBookmarkMemoryItem({
      ownerId: accountId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Drop', url: `https://drop.example/${accountId}` },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const keepFixed = { ...keep, id: KEEP_ID }
    const dropFixed = { ...drop, id: DROP_ID }
    await memoryItemRepository.putMany([keepFixed, dropFixed])
    await seedOwnerDerived(accountId, KEEP_ID, DROP_ID)

    await memoryItemRepository.replaceOwnerItems(accountId, [keepFixed])

    const rows = await countOwnerRows(accountId)
    expect(rows.memory_items).toBe(1)
    expect(rows.portrait_facts).toBe(1)
    expect(rows.memory_region_previews).toBe(1)
    expect(rows.memory_page_previews).toBe(1)
    expect(rows.behavior_stats).toBe(1)

    expect(await regionPreviewRepository.getByMemoryItemId(accountId, KEEP_ID)).not.toBeNull()
    expect(await regionPreviewRepository.getByMemoryItemId(accountId, DROP_ID)).toBeNull()
    const keepKey = normalizePagePreviewUrlKey(`https://keep.example/${accountId}`)!
    expect(await pagePreviewRepository.getByUrl(accountId, keepKey)).not.toBeNull()
    expect(await memoryLinkStatusRepository.getBySource(accountId, DROP_ID)).toBeNull()
    expect(
      await memoryNotesRepository.listBySource({
        ownerId: accountId,
        sourceMemoryItemId: DROP_ID
      })
    ).toEqual([])
  })

  it('P0-17：第 k 表抛错仍续清其余表并落盘 pending_vault_purge', async () => {
    const drop = createBookmarkMemoryItem({
      ownerId: accountId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Drop', url: `https://drop.example/${accountId}` },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([{ ...drop, id: DROP_ID }])
    await seedOwnerDerived(accountId, KEEP_ID, DROP_ID)

    const clearOwnerSpy = vi
      .spyOn(pagePreviewRepository, 'clearOwner')
      .mockRejectedValueOnce(new Error('inject_page_preview_boom'))

    await expect(
      purgeOwnerLocalData(accountId, { clearGlobalPrivacyCaches: false })
    ).rejects.toThrow(/purge_owner_partial_failure/)

    clearOwnerSpy.mockRestore()

    const after = await countOwnerRows(accountId)
    // 条目与其它表仍应被清；page_previews 因注入失败可能残留
    expect(after.memory_items).toBe(0)
    expect(after.portrait_facts).toBe(0)
    expect(after.user_preferences).toBe(0)
    expect(chromeMock._store['yiveno:pending_vault_purge']).toMatchObject({
      ownerIds: [accountId],
      clearGlobalPrivacyCaches: false
    })
  })

  it('清库成功：pending 按 canonicalOwnerId 差集移除，不整键清空其它 owner', async () => {
    const otherOwner = '33333333-3333-4333-8333-333333333333'
    chromeMock._store['yiveno:pending_vault_purge'] = {
      ownerIds: [accountId, otherOwner],
      clearGlobalPrivacyCaches: true,
      setAt: '2026-12-01T00:00:00.000Z'
    }

    await purgeOwnerLocalData(accountId, { clearGlobalPrivacyCaches: false })

    expect(chromeMock._store['yiveno:pending_vault_purge']).toMatchObject({
      ownerIds: [otherOwner],
      clearGlobalPrivacyCaches: true
    })
  })
})
