/**
 * AG-OPT-01 Batch 3：不可重建用户资产表 ownerId 迁移。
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
  MEMORY_PAGE_PREVIEW_STORE,
  MEMORY_REGION_PREVIEW_STORE,
  PORTRAIT_FACTS_STORE
} from '@/infrastructure/indexeddb/constants'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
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

describe('remapOwnerBucket / 不可重建资产', () => {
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
      updatedAt: nowIso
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
      updatedAt: nowIso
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
      updatedAt: olderIso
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

  it('仅 bookmark 类型不迁资产表', async () => {
    const bookmark = createBookmarkMemoryItem({
      ownerId: fromOwnerId,
      sourceLocalProfileId: fromOwnerId,
      payload: { title: 'Only bookmark', url: 'https://bm.example/only' },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([{ ...bookmark, id: BOOKMARK_ID }])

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

    const result = await remapOwnerBucket(fromOwnerId, toOwnerId, {
      memoryItemType: 'bookmark'
    })
    expect(result.remappedItems).toBe(1)
    expect(result.remappedRegionPreviews).toBe(0)
    expect(result.remappedBehaviorStats).toBe(0)
    expect(await countByOwner(MEMORY_REGION_PREVIEW_STORE, fromOwnerId)).toBe(1)
    expect(await countByOwner(BEHAVIOR_STATS_STORE, fromOwnerId)).toBe(1)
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
      updatedAt: olderIso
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
      updatedAt: nowIso
    }
    const merged = mergePortraitFactsForOwnerRemap(toOwnerId, existing, incoming)
    expect(merged.state).toBe('invalid')
    expect(merged.inPortrait).toBe(false)
    expect(merged.sources).toHaveLength(2)
    expect(merged.id).toBe(buildPortraitFactId(toOwnerId, 'contentTerm', 'x'))
  })
})
