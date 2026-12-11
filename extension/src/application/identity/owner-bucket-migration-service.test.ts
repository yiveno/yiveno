/**
 * AG-OPT-01 Batch 3–4：不可重建资产 + L3 派生 / 可重建旧桶清扫。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getCurrentOwnerIdMock } = vi.hoisted(() => ({
  getCurrentOwnerIdMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock,
  getOrCreateLocalProfile: vi.fn()
}))

import { remapOwnerBucket } from '@/application/identity/owner-bucket-migration-service'
import { handleGetRegionPreview } from '@/background/handlers/memory-handler'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  buildPortraitFactId,
  mergePortraitFactsForOwnerRemap,
  PORTRAIT_DECLINE_SCORE,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import {
  BEHAVIOR_STATS_STORE,
  DREAMING_DUPLICATE_GROUP_STORE,
  MEMORY_LINK_STATUS_STORE,
  MEMORY_NOTE_EMBEDDING_STORE,
  MEMORY_NOTES_META_STORE,
  MEMORY_NOTES_STORE,
  MEMORY_PAGE_PREVIEW_STORE,
  MEMORY_REGION_PREVIEW_STORE,
  PORTRAIT_FACTS_STORE
} from '@/infrastructure/indexeddb/constants'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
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
import { buildMemoryNoteId } from '@/infrastructure/indexeddb/memory-notes-types'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import {
  buildPagePreviewId,
  normalizePagePreviewUrlKey
} from '@/infrastructure/indexeddb/page-preview-types'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'

const fromOwnerId = '11111111-1111-4111-8111-111111111111'
const toOwnerId = '22222222-2222-4222-8222-222222222222'
const nowIso = '2026-12-05T14:00:00.000Z'
const olderIso = '2026-12-01T14:00:00.000Z'
const newerIso = '2026-12-05T18:00:00.000Z'

const EXCERPT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const BOOKMARK_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const localProfile: LocalProfile = {
  localProfileId: fromOwnerId,
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer

async function countByOwner(storeName: string, ownerId: string): Promise<number> {
  await initializeMemoryDatabase()
  return indexedDBManager.withTransaction(storeName, 'readonly', async transaction => {
    const all = (await requestToPromise(transaction.objectStore(storeName).getAll())) as Array<{
      ownerId?: string
    }>
    return all.filter(row => row?.ownerId === ownerId).length
  })
}

describe('remapOwnerBucket / 不可重建资产 + L3', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    getCurrentOwnerIdMock.mockResolvedValue(toOwnerId)
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
            if (typeof keys === 'string') {
              return keys === LOCAL_PROFILE_STORAGE_KEY
                ? { [keys]: localProfile }
                : { [keys]: undefined }
            }
            return {}
          }),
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
  })

  it('全量迁移后四表对新 owner 可读、旧桶残留为 0；裁剪图 handler 返回 dataUrl', async () => {
    const excerpt = createTextExcerptMemoryItem({
      ownerId: fromOwnerId,
      sourceLocalProfileId: fromOwnerId,
      payload: {
        selectedText: 'Region crop excerpt body with enough chars.',
        pageTitle: 'Crop page',
        sourceUrl: 'https://excerpt.example/page'
      },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const bookmark = createBookmarkMemoryItem({
      ownerId: fromOwnerId,
      sourceLocalProfileId: fromOwnerId,
      payload: { title: 'Bookmark', url: 'https://bookmark.example/a' },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([
      { ...excerpt, id: EXCERPT_ID },
      { ...bookmark, id: BOOKMARK_ID }
    ])

    await regionPreviewRepository.put({
      id: EXCERPT_ID,
      ownerId: fromOwnerId,
      memoryItemId: EXCERPT_ID,
      mimeType: 'image/jpeg',
      byteSize: jpeg.byteLength,
      width: 12,
      height: 8,
      capturedAt: nowIso,
      rectCss: { x: 0, y: 0, width: 12, height: 8 },
      viewport: { width: 100, height: 100 },
      devicePixelRatio: 1,
      bytes: jpeg
    })

    const pageKey = normalizePagePreviewUrlKey('https://bookmark.example/a')!
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(fromOwnerId, pageKey),
      ownerId: fromOwnerId,
      urlKey: pageKey,
      byteSize: jpeg.byteLength,
      width: 10,
      height: 10,
      capturedAt: nowIso,
      lastShownAt: nowIso,
      source: 'capture',
      blob: new Blob([jpeg], { type: 'image/jpeg' })
    })

    await portraitFactsRepository.put({
      id: buildPortraitFactId(fromOwnerId, 'contentTerm', 'coffee'),
      ownerId: fromOwnerId,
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

    await behaviorStatsRepository.upsert({
      ownerId: fromOwnerId,
      url: 'https://stats.example/path',
      visitCount: 5,
      lastVisitTime: Date.parse(nowIso),
      totalDwellMs: 0
    })

    const result = await remapOwnerBucket(fromOwnerId, toOwnerId)
    expect(result.remappedItems).toBe(2)
    expect(result.remappedRegionPreviews).toBe(1)
    expect(result.remappedPortraitFacts).toBe(1)
    expect(result.remappedPagePreviews).toBe(1)
    expect(result.remappedBehaviorStats).toBe(1)

    expect(await countByOwner(MEMORY_REGION_PREVIEW_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(MEMORY_PAGE_PREVIEW_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(PORTRAIT_FACTS_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(BEHAVIOR_STATS_STORE, fromOwnerId)).toBe(0)

    expect(await regionPreviewRepository.getByMemoryItemId(toOwnerId, EXCERPT_ID)).not.toBeNull()
    expect(await pagePreviewRepository.getByUrl(toOwnerId, pageKey)).not.toBeNull()
    expect(await portraitFactsRepository.listByOwner(toOwnerId)).toHaveLength(1)
    expect(await behaviorStatsRepository.listByOwner(toOwnerId)).toHaveLength(1)

    const preview = await handleGetRegionPreview({ memoryItemId: EXCERPT_ID })
    expect(preview).toMatchObject({ ok: true })
    expect('dataUrl' in preview && typeof preview.dataUrl === 'string').toBe(true)
    if (preview.ok && 'dataUrl' in preview) {
      expect(preview.dataUrl.length).toBeGreaterThan(0)
      expect(preview.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true)
    }
  })

  it('portrait 冲突：invalid 优先 + sources 并集；page 冲突保留较新 capturedAt；behavior max 合并', async () => {
    const slotValue = 'coffee'
    const incoming: PortraitFactRecord = {
      id: buildPortraitFactId(fromOwnerId, 'contentTerm', slotValue),
      ownerId: fromOwnerId,
      slot: 'contentTerm',
      value: slotValue,
      credibility: 0.75,
      state: 'corroborated',
      sources: [{ type: 'behavior', ref: 'a.com', score: 0.75, observedAt: nowIso }],
      inPortrait: true,
      createdAt: olderIso,
      updatedAt: nowIso,
      validFrom: nowIso,
      validTo: null,
      learnedAt: nowIso,
      lastDecayAt: null
    }
    const existing: PortraitFactRecord = {
      id: buildPortraitFactId(toOwnerId, 'contentTerm', slotValue),
      ownerId: toOwnerId,
      slot: 'contentTerm',
      value: slotValue,
      credibility: PORTRAIT_DECLINE_SCORE,
      state: 'invalid',
      sources: [{ type: 'statement', ref: 'note:1', score: 0.4, observedAt: olderIso }],
      inPortrait: false,
      createdAt: olderIso,
      updatedAt: olderIso,
      validFrom: olderIso,
      validTo: null,
      learnedAt: olderIso,
      lastDecayAt: null
    }
    await portraitFactsRepository.put(existing)
    await portraitFactsRepository.put(incoming)

    const pageKey = normalizePagePreviewUrlKey('https://conflict.example/x')!
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(toOwnerId, pageKey),
      ownerId: toOwnerId,
      urlKey: pageKey,
      byteSize: jpeg.byteLength,
      width: 10,
      height: 10,
      capturedAt: olderIso,
      lastShownAt: olderIso,
      source: 'capture',
      blob: new Blob([jpeg], { type: 'image/jpeg' })
    })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(fromOwnerId, pageKey),
      ownerId: fromOwnerId,
      urlKey: pageKey,
      byteSize: jpeg.byteLength,
      width: 20,
      height: 20,
      capturedAt: newerIso,
      lastShownAt: newerIso,
      source: 'open_backfill',
      blob: new Blob([jpeg], { type: 'image/jpeg' })
    })

    await behaviorStatsRepository.upsert({
      ownerId: toOwnerId,
      url: 'https://stats.example/merge',
      visitCount: 2,
      lastVisitTime: 1000,
      totalDwellMs: 10
    })
    await behaviorStatsRepository.upsert({
      ownerId: fromOwnerId,
      url: 'https://stats.example/merge',
      visitCount: 7,
      lastVisitTime: 9000,
      totalDwellMs: 3
    })

    await remapOwnerBucket(fromOwnerId, toOwnerId)

    const portraits = await portraitFactsRepository.listByOwner(toOwnerId)
    expect(portraits).toHaveLength(1)
    expect(portraits[0]?.state).toBe('invalid')
    expect(portraits[0]?.sources.map(s => s.ref).sort()).toEqual(['a.com', 'note:1'])
    expect(await countByOwner(PORTRAIT_FACTS_STORE, fromOwnerId)).toBe(0)

    const page = await pagePreviewRepository.getByUrl(toOwnerId, pageKey)
    expect(page?.capturedAt).toBe(newerIso)
    expect(page?.width).toBe(20)
    expect(await countByOwner(MEMORY_PAGE_PREVIEW_STORE, fromOwnerId)).toBe(0)

    const stats = await behaviorStatsRepository.getByOwnerUrl(
      toOwnerId,
      'https://stats.example/merge'
    )
    expect(stats?.visitCount).toBe(7)
    expect(stats?.lastVisitTime).toBe(9000)
    expect(stats?.totalDwellMs).toBe(10)
    expect(await countByOwner(BEHAVIOR_STATS_STORE, fromOwnerId)).toBe(0)
  })

  it('仅 bookmark 类型不迁资产表，且不误迁摘录命题', async () => {
    const excerpt = createTextExcerptMemoryItem({
      ownerId: fromOwnerId,
      sourceLocalProfileId: fromOwnerId,
      payload: {
        selectedText: 'Excerpt stays with leftover bucket.',
        pageTitle: 'Excerpt',
        sourceUrl: 'https://excerpt.example/stay'
      },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const bookmark = createBookmarkMemoryItem({
      ownerId: fromOwnerId,
      sourceLocalProfileId: fromOwnerId,
      payload: { title: 'Only bookmark', url: 'https://bm.example/only' },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([
      { ...excerpt, id: EXCERPT_ID },
      { ...bookmark, id: BOOKMARK_ID }
    ])

    await regionPreviewRepository.put({
      id: EXCERPT_ID,
      ownerId: fromOwnerId,
      memoryItemId: EXCERPT_ID,
      mimeType: 'image/jpeg',
      byteSize: jpeg.byteLength,
      width: 4,
      height: 4,
      capturedAt: nowIso,
      rectCss: { x: 0, y: 0, width: 4, height: 4 },
      viewport: { width: 40, height: 40 },
      devicePixelRatio: 1,
      bytes: jpeg
    })
    await behaviorStatsRepository.upsert({
      ownerId: fromOwnerId,
      url: 'https://stats.example/bookmark-only',
      visitCount: 1,
      lastVisitTime: Date.parse(nowIso)
    })

    await memoryNotesRepository.putProposition({
      ownerId: fromOwnerId,
      sourceMemoryItemId: EXCERPT_ID,
      sourceType: 'text_excerpt',
      text: 'Excerpt proposition must stay on from owner.',
      sourceQuote: 'Excerpt stays',
      dreamRunId: 'dream_excerpt',
      sourceUpdatedAt: nowIso,
      propositionIndex: 0
    })
    await memoryNotesRepository.putProposition({
      ownerId: fromOwnerId,
      sourceMemoryItemId: BOOKMARK_ID,
      sourceType: 'bookmark',
      text: 'Bookmark proposition moves with bookmark item.',
      sourceQuote: 'Only bookmark',
      dreamRunId: 'dream_bookmark',
      sourceUpdatedAt: nowIso,
      propositionIndex: 0
    })
    const bookmarkNoteId = buildMemoryNoteId(fromOwnerId, BOOKMARK_ID, 0)
    await memoryNoteEmbeddingRepository.putRecord({
      id: bookmarkNoteId,
      ownerId: fromOwnerId,
      sourceMemoryItemId: BOOKMARK_ID,
      inputText: 'Bookmark proposition moves with bookmark item.',
      embedding: [0.4, 0.5],
      embeddingModel: 'test-embed',
      embeddingDim: 2,
      createdAt: nowIso,
      updatedAt: nowIso
    })
    await memoryNotesMetaRepository.putMeta({
      ownerId: fromOwnerId,
      schemaVersion: 1,
      builtAt: nowIso,
      itemCount: 2,
      dirty: false,
      lastDreamRunId: 'dream_keep',
      lastCursor: EXCERPT_ID,
      lastRunAt: nowIso,
      noteHitCounts: { [buildMemoryNoteId(fromOwnerId, EXCERPT_ID, 0)]: 9 },
      compilePromptTokensTotal: 3,
      compileCompletionTokensTotal: 4,
      compileTotalTokensTotal: 7,
      compileUsageCallCount: 1,
      emptyCompileSourceUpdatedAt: {}
    })

    const result = await remapOwnerBucket(fromOwnerId, toOwnerId, {
      memoryItemType: 'bookmark'
    })
    expect(result.remappedItems).toBe(1)
    expect(result.remappedRegionPreviews).toBe(0)
    expect(result.remappedBehaviorStats).toBe(0)
    expect(result.remappedMemoryNotes).toBe(1)
    expect(result.remappedMemoryNotesMeta).toBe(0)
    expect(result.remappedMemoryNoteEmbeddings).toBe(1)
    expect(await countByOwner(MEMORY_REGION_PREVIEW_STORE, fromOwnerId)).toBe(1)
    expect(await countByOwner(BEHAVIOR_STATS_STORE, fromOwnerId)).toBe(1)

    expect(await memoryNotesRepository.countByOwner(fromOwnerId)).toBe(1)
    expect(await memoryNotesRepository.countByOwner(toOwnerId)).toBe(1)
    expect(
      await memoryNotesRepository.listBySource({
        ownerId: fromOwnerId,
        sourceMemoryItemId: EXCERPT_ID
      })
    ).toHaveLength(1)
    expect(
      await memoryNotesRepository.listBySource({
        ownerId: toOwnerId,
        sourceMemoryItemId: BOOKMARK_ID
      })
    ).toHaveLength(1)
    expect(await memoryNotesMetaRepository.getMeta(fromOwnerId)).not.toBeNull()
    expect(await memoryNotesMetaRepository.getMeta(toOwnerId)).toBeNull()
  })

  it('全量迁移后 notes/meta/embeddings 在新 owner 可检索，旧桶含可重建表为 0', async () => {
    const excerpt = createTextExcerptMemoryItem({
      ownerId: fromOwnerId,
      sourceLocalProfileId: fromOwnerId,
      payload: {
        selectedText: 'L3 migration excerpt body with enough chars.',
        pageTitle: 'L3 page',
        sourceUrl: 'https://l3.example/page'
      },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([{ ...excerpt, id: EXCERPT_ID }])

    const oldNoteId = buildMemoryNoteId(fromOwnerId, EXCERPT_ID, 0)
    const newNoteId = buildMemoryNoteId(toOwnerId, EXCERPT_ID, 0)
    await memoryNotesRepository.putProposition({
      ownerId: fromOwnerId,
      sourceMemoryItemId: EXCERPT_ID,
      sourceType: 'text_excerpt',
      text: 'Atomic proposition for owner remap.',
      sourceQuote: 'L3 migration excerpt',
      dreamRunId: 'dream_l3',
      sourceUpdatedAt: nowIso,
      propositionIndex: 0
    })
    await memoryNotesMetaRepository.putMeta({
      ownerId: fromOwnerId,
      schemaVersion: 1,
      builtAt: olderIso,
      itemCount: 1,
      dirty: false,
      lastDreamRunId: 'dream_l3',
      lastCursor: EXCERPT_ID,
      lastRunAt: olderIso,
      noteHitCounts: {
        [`${oldNoteId}#literal`]: 2,
        [`${oldNoteId}#semantic`]: 1
      },
      compilePromptTokensTotal: 10,
      compileCompletionTokensTotal: 5,
      compileTotalTokensTotal: 15,
      compileUsageCallCount: 2,
      emptyCompileSourceUpdatedAt: {}
    })
    await memoryNotesMetaRepository.putMeta({
      ownerId: toOwnerId,
      schemaVersion: 1,
      builtAt: olderIso,
      itemCount: 0,
      dirty: false,
      lastDreamRunId: 'dream_target',
      lastCursor: 'keep',
      lastRunAt: olderIso,
      noteHitCounts: { [`${newNoteId}#literal`]: 4 },
      compilePromptTokensTotal: 1,
      compileCompletionTokensTotal: 1,
      compileTotalTokensTotal: 2,
      compileUsageCallCount: 1,
      emptyCompileSourceUpdatedAt: {}
    })
    await memoryNoteEmbeddingRepository.putRecord({
      id: oldNoteId,
      ownerId: fromOwnerId,
      sourceMemoryItemId: EXCERPT_ID,
      inputText: 'Atomic proposition for owner remap.',
      embedding: [0.1, 0.2, 0.3],
      embeddingModel: 'test-embed',
      embeddingDim: 3,
      createdAt: nowIso,
      updatedAt: nowIso
    })

    await dreamingDuplicateGroupRepository.upsertLink({
      id: `${fromOwnerId}\0fold-l3`,
      ownerId: fromOwnerId,
      foldKey: 'fold-l3',
      enrichmentReuseKey: null,
      embedReuseKey: null,
      sourceMemoryItemId: EXCERPT_ID
    })
    await memoryLinkStatusRepository.putRecord({
      id: buildMemoryLinkStatusId(fromOwnerId, EXCERPT_ID),
      ownerId: fromOwnerId,
      sourceMemoryItemId: EXCERPT_ID,
      linkStatus: 'ok',
      lastCheckedAt: nowIso,
      consecutiveFailures: 0
    })
    await keywordIndexRepository.markDirty(fromOwnerId)
    expect(await keywordIndexRepository.getMeta(fromOwnerId)).not.toBeNull()

    const result = await remapOwnerBucket(fromOwnerId, toOwnerId)
    expect(result.remappedItems).toBe(1)
    expect(result.remappedMemoryNotes).toBe(1)
    expect(result.remappedMemoryNotesMeta).toBe(1)
    expect(result.remappedMemoryNoteEmbeddings).toBe(1)
    expect(result.clearedDreamingDuplicateGroups).toBe(1)
    expect(result.clearedMemoryLinkStatus).toBe(1)

    expect(await memoryNotesRepository.countByOwner(fromOwnerId)).toBe(0)
    expect(await memoryNotesRepository.countByOwner(toOwnerId)).toBe(1)
    expect(await memoryNotesRepository.getById(newNoteId)).not.toBeNull()
    expect(await countByOwner(MEMORY_NOTES_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(MEMORY_NOTE_EMBEDDING_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(MEMORY_NOTES_META_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(DREAMING_DUPLICATE_GROUP_STORE, fromOwnerId)).toBe(0)
    expect(await countByOwner(MEMORY_LINK_STATUS_STORE, fromOwnerId)).toBe(0)
    expect(await keywordIndexRepository.getMeta(fromOwnerId)).toBeNull()

    const meta = await memoryNotesMetaRepository.getMeta(toOwnerId)
    expect(meta).not.toBeNull()
    expect(meta?.dirty).toBe(true)
    expect(meta?.lastDreamRunId).toBeNull()
    expect(meta?.lastCursor).toBe('')
    expect(meta?.noteHitCounts[`${newNoteId}#literal`]).toBe(6)
    expect(meta?.noteHitCounts[`${newNoteId}#semantic`]).toBe(1)
    expect(meta?.compilePromptTokensTotal).toBe(11)
    expect(meta?.compileCompletionTokensTotal).toBe(6)
    expect(meta?.compileTotalTokensTotal).toBe(17)
    expect(meta?.compileUsageCallCount).toBe(3)
    expect(await memoryNoteEmbeddingRepository.getById(newNoteId)).not.toBeNull()
  })

  it('mergePortraitFactsForOwnerRemap 纯函数：invalid 优先', () => {
    const existing: PortraitFactRecord = {
      id: buildPortraitFactId(toOwnerId, 'contentTerm', 'x'),
      ownerId: toOwnerId,
      slot: 'contentTerm',
      value: 'x',
      credibility: 0.9,
      state: 'verified',
      sources: [{ type: 'statement', ref: 's1', score: 0.9, observedAt: nowIso }],
      inPortrait: true,
      createdAt: olderIso,
      updatedAt: olderIso,
      validFrom: olderIso,
      validTo: null,
      learnedAt: olderIso,
      lastDecayAt: null
    }
    const incoming: PortraitFactRecord = {
      id: buildPortraitFactId(fromOwnerId, 'contentTerm', 'x'),
      ownerId: fromOwnerId,
      slot: 'contentTerm',
      value: 'x',
      credibility: 0.2,
      state: 'invalid',
      sources: [{ type: 'behavior', ref: 'b1', score: 0.2, observedAt: nowIso }],
      inPortrait: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      validFrom: nowIso,
      validTo: null,
      learnedAt: nowIso,
      lastDecayAt: null
    }
    const merged = mergePortraitFactsForOwnerRemap(toOwnerId, existing, incoming)
    expect(merged.state).toBe('invalid')
    expect(merged.inPortrait).toBe(false)
    expect(merged.sources).toHaveLength(2)
    expect(merged.id).toBe(buildPortraitFactId(toOwnerId, 'contentTerm', 'x'))
  })
})
