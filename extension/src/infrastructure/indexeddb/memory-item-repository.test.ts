import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { EXCERPT_DEDUPE_META_STORE } from '@/infrastructure/indexeddb/constants'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP } from '@/infrastructure/indexeddb/memory-owner-type-scan'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }

  const local = {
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
      const keyList = Array.isArray(keys) ? keys : [keys]
      for (const key of keyList) {
        delete store[key]
      }
    })
  }

  return { storage: { local }, store }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

describe('memory-item-repository', () => {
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

  it('createBookmark 写入并可按 owner 读取', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: {
        title: 'Yiveno Docs',
        url: 'https://yiveno.com/docs'
      },
      captureEntry: 'popup',
      now: () => '2026-07-22T06:00:00.000Z'
    })

    const fetched = await memoryItemRepository.getById(created.id)
    expect(fetched).toEqual(created)

    const list = await memoryItemRepository.listByOwner({ type: 'bookmark' })
    expect(list).toHaveLength(1)
    expect(list[0]?.id).toBe(created.id)
  })

  it('createTextExcerpt 与其他 owner 隔离', async () => {
    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: '一段文字',
        sourceUrl: 'https://example.com/article',
        pageTitle: '文章'
      },
      now: () => '2026-07-22T06:00:00.000Z'
    })

    const otherOwner = await memoryItemRepository.getById(
      item.id,
      '99999999-9999-4999-8999-999999999999'
    )
    expect(otherOwner).toBeNull()

    await memoryItemRepository.softDelete(item.id)
    const active = await memoryItemRepository.listByOwner({ type: 'text_excerpt' })
    expect(active).toHaveLength(0)

    const includingDeleted = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      includeDeleted: true
    })
    expect(includingDeleted).toHaveLength(1)
    expect(includingDeleted[0]?.deletedAt).toBeTruthy()
  })

  it('countActiveByOwner 只统计未删除项', async () => {
    const first = await memoryItemRepository.createBookmark({
      payload: { title: 'A', url: 'https://a.example.com' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    await memoryItemRepository.createBookmark({
      payload: { title: 'B', url: 'https://b.example.com' },
      now: () => '2026-07-22T06:01:00.000Z'
    })

    expect(await memoryItemRepository.countActiveByOwner('bookmark')).toBe(2)

    await memoryItemRepository.softDelete(first.id)
    expect(await memoryItemRepository.countActiveByOwner('bookmark')).toBe(1)
  })

  it('recordDismiss 递增 dismissCount 且不改 updatedAt', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: { title: '可否定项', url: 'https://dismiss.example.com/item' },
      now: () => '2026-07-22T06:00:00.000Z'
    })

    const dismissedAt = '2026-07-25T12:00:00.000Z'
    const updated = await memoryItemRepository.recordDismiss([created.id], dismissedAt)
    expect(updated).toBe(1)

    const fetched = await memoryItemRepository.getById(created.id)
    expect(fetched?.clues.dismissCount).toBe(1)
    expect(fetched?.clues.lastDismissedAt).toBe(dismissedAt)
    expect(fetched?.updatedAt).toBe(created.updatedAt)

    await memoryItemRepository.recordDismiss([created.id], '2026-07-26T12:00:00.000Z')
    const again = await memoryItemRepository.getById(created.id)
    expect(again?.clues.dismissCount).toBe(2)
    expect(again?.updatedAt).toBe(created.updatedAt)
  })

  it('recordDismiss 忽略不存在 id 并去重', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: { title: '唯一项', url: 'https://unique.example.com' },
      now: () => '2026-07-22T06:00:00.000Z'
    })

    const updated = await memoryItemRepository.recordDismiss([
      created.id,
      created.id,
      '00000000-0000-4000-8000-000000000099'
    ])
    expect(updated).toBe(1)
  })

  it('upsertBookmarkFromChrome 字段未变则跳过 put 且不刷新 updatedAt', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: {
        title: 'Stable',
        url: 'https://stable.example.com/a',
        chromeBookmarkId: 'chrome-stable-1',
        parentFolderId: '1',
        chromeCreatedAt: '2026-07-20T00:00:00.000Z'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const updatedAtBefore = created.updatedAt

    const again = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: 'Stable',
        url: 'https://stable.example.com/a',
        chromeBookmarkId: 'chrome-stable-1',
        parentFolderId: '1',
        chromeCreatedAt: '2026-07-20T00:00:00.000Z'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T09:00:00.000Z'
    })

    expect(again.wrote).toBe(false)
    expect(again.item.id).toBe(created.id)
    expect(again.item.updatedAt).toBe(updatedAtBefore)

    const changed = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: 'Renamed',
        url: 'https://stable.example.com/a',
        chromeBookmarkId: 'chrome-stable-1',
        parentFolderId: '1',
        chromeCreatedAt: '2026-07-20T00:00:00.000Z'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T10:00:00.000Z'
    })
    expect(changed.wrote).toBe(true)
    expect(changed.item.updatedAt).not.toBe(updatedAtBefore)
    expect(changed.item.type === 'bookmark' && changed.item.payload.title).toBe('Renamed')
  })

  it('upsertBookmarkFromChrome 仅 clues 补丁仍写入；仅 favicon 变更写入', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: {
        title: 'PatchMe',
        url: 'https://patch.example.com/a',
        chromeBookmarkId: 'chrome-patch-1',
        parentFolderId: '1',
        faviconUrl: 'https://patch.example.com/old.ico'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const updatedAtBefore = created.updatedAt

    const withClues = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: 'PatchMe',
        url: 'https://patch.example.com/a',
        chromeBookmarkId: 'chrome-patch-1',
        parentFolderId: '1',
        faviconUrl: 'https://patch.example.com/old.ico'
      },
      clues: { keywords: ['alpha'] },
      captureEntry: 'sync',
      now: () => '2026-07-22T07:00:00.000Z'
    })
    expect(withClues.wrote).toBe(true)
    expect(withClues.item.updatedAt).not.toBe(updatedAtBefore)
    expect(withClues.item.clues.keywords).toEqual(expect.arrayContaining(['alpha']))

    const afterCluesAt = withClues.item.updatedAt
    const withFavicon = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: 'PatchMe',
        url: 'https://patch.example.com/a',
        chromeBookmarkId: 'chrome-patch-1',
        parentFolderId: '1',
        faviconUrl: 'https://patch.example.com/new.ico'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T08:00:00.000Z'
    })
    expect(withFavicon.wrote).toBe(true)
    expect(withFavicon.item.updatedAt).not.toBe(afterCluesAt)
    expect(withFavicon.item.type === 'bookmark' && withFavicon.item.payload.faviconUrl).toBe(
      'https://patch.example.com/new.ico'
    )
  })

  it('upsertBookmarkFromChrome 复活同 chromeBookmarkId 软删行且保留附注', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: {
        title: '旧标题',
        url: 'https://revive.example.com/old',
        chromeBookmarkId: 'chrome-revive-1'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T06:00:00.000Z'
    })
    await memoryItemRepository.updateNote(created.id, '私人附注')
    await memoryItemRepository.softDelete(created.id)

    expect(await memoryItemRepository.getByChromeBookmarkId('chrome-revive-1')).toBeNull()

    const revived = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: '新标题',
        url: 'https://revive.example.com/new',
        chromeBookmarkId: 'chrome-revive-1'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T07:00:00.000Z'
    })

    expect(revived.wrote).toBe(true)
    expect(revived.item.id).toBe(created.id)
    expect(revived.item.deletedAt).toBeNull()
    expect(revived.item.type).toBe('bookmark')
    if (revived.item.type !== 'bookmark') {
      throw new Error('expected bookmark')
    }
    expect(revived.item.payload.title).toBe('新标题')
    expect(revived.item.payload.url).toBe('https://revive.example.com/new')
    expect(revived.item.clues.note).toBe('私人附注')

    const listed = await memoryItemRepository.listByOwner({
      type: 'bookmark',
      includeDeleted: true
    })
    expect(
      listed.filter(
        item => item.type === 'bookmark' && item.payload.chromeBookmarkId === 'chrome-revive-1'
      )
    ).toHaveLength(1)
  })

  it('upsertBookmarkFromChrome 墓碑 id 跳过复活且不清 deletedAt', async () => {
    const { addChromeBookmarkDeleteTombstone } =
      await import('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage')
    const created = await memoryItemRepository.createBookmark({
      payload: {
        title: '墓碑书签',
        url: 'https://tomb.example.com/a',
        chromeBookmarkId: 'chrome-tomb-1'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T06:00:00.000Z'
    })
    await memoryItemRepository.softDelete(created.id)
    await addChromeBookmarkDeleteTombstone('chrome-tomb-1')

    const skipped = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: '应被挡',
        url: 'https://tomb.example.com/a',
        chromeBookmarkId: 'chrome-tomb-1'
      },
      captureEntry: 'sync',
      now: () => '2026-07-22T07:00:00.000Z'
    })

    expect(skipped.wrote).toBe(false)
    expect(skipped.item.id).toBe(created.id)
    expect(skipped.item.deletedAt).toBeTruthy()
    expect(await memoryItemRepository.getByChromeBookmarkId('chrome-tomb-1')).toBeNull()
  })

  it('remapOwnerId 迁移归属并保留 sourceLocalProfileId', async () => {
    const created = await memoryItemRepository.createBookmark({
      payload: { title: 'Remap', url: 'https://remap.example.com' },
      now: () => '2026-08-03T06:00:00.000Z'
    })
    expect(created.ownerId).toBe(localProfile.localProfileId)

    const accountId = '22222222-2222-4222-8222-222222222222'
    const remapped = await memoryItemRepository.remapOwnerId(localProfile.localProfileId, accountId)
    expect(remapped).toBe(1)

    const underOld = await memoryItemRepository.listAllByOwnerId(localProfile.localProfileId)
    expect(underOld).toHaveLength(0)

    const underNew = await memoryItemRepository.listAllByOwnerId(accountId)
    expect(underNew).toHaveLength(1)
    expect(underNew[0]?.id).toBe(created.id)
    expect(underNew[0]?.sourceLocalProfileId).toBe(localProfile.localProfileId)
  })

  it('upsertAutoExtractExcerpt 新建 / 更新并刷新 updatedAt', async () => {
    const sourceUrl = 'https://example.com/extract-upsert'
    const first = await memoryItemRepository.upsertAutoExtractExcerpt({
      sourceUrl,
      pageTitle: 'Page',
      summary: 'First summary body for auto extract.'
    })
    expect(first.created).toBe(true)
    expect(first.item.type).toBe('text_excerpt')
    if (first.item.type !== 'text_excerpt') {
      return
    }
    expect(first.item.payload.origin).toBe('auto_extract')
    expect(first.item.payload.selectedText).toBe('First summary body for auto extract.')

    const beforeUpdatedAt = first.item.updatedAt
    await new Promise(resolve => setTimeout(resolve, 5))

    const second = await memoryItemRepository.upsertAutoExtractExcerpt({
      sourceUrl,
      pageTitle: 'Page',
      summary: 'Second summary body after refresh.'
    })
    expect(second.created).toBe(false)
    expect(second.item.id).toBe(first.item.id)
    if (second.item.type !== 'text_excerpt') {
      return
    }
    expect(second.item.payload.selectedText).toBe('Second summary body after refresh.')
    expect(second.item.updatedAt > beforeUpdatedAt).toBe(true)

    const listed = await memoryItemRepository.listAutoExtractExcerpts()
    expect(listed).toHaveLength(1)
  })

  it('createTextExcerpt 同页同文重复返回已有条目且不新增行', async () => {
    const payload = {
      selectedText: '  same excerpt body for dedupe  ',
      sourceUrl: 'https://example.com/dedupe',
      pageTitle: 'Dedupe'
    }
    const first = await memoryItemRepository.createTextExcerpt({
      payload,
      captureEntry: 'selection_toolbar'
    })
    expect(first.duplicate).toBe(false)

    const second = await memoryItemRepository.createTextExcerpt({
      payload,
      captureEntry: 'selection_toolbar'
    })
    expect(second.duplicate).toBe(true)
    expect(second.item.id).toBe(first.item.id)

    const listed = await memoryItemRepository.listByOwner({ type: 'text_excerpt' })
    expect(listed).toHaveLength(1)
  })

  it('createTextExcerpt >10k 浮层全文与右键截断跨路径去重命中', async () => {
    const sourceUrl = 'https://example.com/over-10k-cross-path'
    const fullText = `${'A'.repeat(10_000)}X`
    expect(fullText.length).toBe(10_001)
    const truncated = fullText.trim().slice(0, 10_000)
    expect(truncated.length).toBe(10_000)

    // 浮层路径：不经 normalizeTextExcerptSelection，正文可超 10_000
    const first = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: fullText,
        sourceUrl,
        pageTitle: 'Over 10k'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(first.duplicate).toBe(false)
    if (first.item.type === 'text_excerpt') {
      expect(first.item.payload.selectedText.length).toBe(10_001)
    }

    // 右键路径：上游已 trim + 10_000 截断
    const second = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: truncated,
        sourceUrl,
        pageTitle: 'Over 10k'
      },
      captureEntry: 'context_menu'
    })
    expect(second.duplicate).toBe(true)
    expect(second.item.id).toBe(first.item.id)
    expect(await memoryItemRepository.listByOwner({ type: 'text_excerpt' })).toHaveLength(1)
  })

  it('createTextExcerpt 不同 sourceUrl 建新条', async () => {
    const text = 'shared body across pages for save dedupe'
    const a = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        sourceUrl: 'https://example.com/a',
        pageTitle: 'A'
      },
      captureEntry: 'selection_toolbar'
    })
    const b = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        sourceUrl: 'https://example.com/b',
        pageTitle: 'B'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(a.duplicate).toBe(false)
    expect(b.duplicate).toBe(false)
    expect(a.item.id).not.toBe(b.item.id)
    expect(await memoryItemRepository.listByOwner({ type: 'text_excerpt' })).toHaveLength(2)
  })

  it('createTextExcerpt 手动无来源可存；同正文同来源身份 duplicate；不同来源说明新建', async () => {
    const text = 'manual excerpt shared body'
    const first = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        pageTitle: ''
      },
      clues: { title: 'manual excerpt shared body' },
      captureEntry: 'manual'
    })
    expect(first.duplicate).toBe(false)
    if (first.item.type === 'text_excerpt') {
      expect(first.item.payload.sourceUrl).toBeUndefined()
      expect(first.item.payload.domain).toBeUndefined()
    }

    const dupNone = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        pageTitle: ''
      },
      captureEntry: 'manual'
    })
    expect(dupNone.duplicate).toBe(true)
    expect(dupNone.item.id).toBe(first.item.id)

    const withLabel = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        pageTitle: '',
        sourceLabel: 'meeting notes'
      },
      captureEntry: 'manual'
    })
    expect(withLabel.duplicate).toBe(false)
    expect(withLabel.item.id).not.toBe(first.item.id)

    const urlA = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        pageTitle: '',
        sourceUrl: 'https://example.com/manual',
        domain: 'example.com'
      },
      captureEntry: 'manual'
    })
    expect(urlA.duplicate).toBe(false)
    const urlDup = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: text,
        pageTitle: '',
        sourceUrl: 'https://example.com/manual',
        domain: 'example.com'
      },
      captureEntry: 'manual'
    })
    expect(urlDup.duplicate).toBe(true)
    expect(urlDup.item.id).toBe(urlA.item.id)
  })

  it('listByOwner query 可命中 sourceLabel 与 clues.title', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'unique body token alphabravo',
        pageTitle: '',
        sourceLabel: 'orchid journal'
      },
      clues: { title: 'Manual Title Zeta' },
      captureEntry: 'manual'
    })
    const byLabel = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'orchid'
    })
    expect(byLabel).toHaveLength(1)
    const byTitle = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'Zeta'
    })
    expect(byTitle).toHaveLength(1)
    const byBody = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'alphabravo'
    })
    expect(byBody).toHaveLength(1)
  })

  it('createTextExcerpt 软删行不匹配，重存建新条', async () => {
    const payload = {
      selectedText: 'soft-deleted then re-saved excerpt',
      sourceUrl: 'https://example.com/soft',
      pageTitle: 'Soft'
    }
    const first = await memoryItemRepository.createTextExcerpt({
      payload,
      captureEntry: 'selection_toolbar'
    })
    await memoryItemRepository.softDelete(first.item.id)

    const again = await memoryItemRepository.createTextExcerpt({
      payload,
      captureEntry: 'selection_toolbar'
    })
    expect(again.duplicate).toBe(false)
    expect(again.item.id).not.toBe(first.item.id)
    expect(await memoryItemRepository.listByOwner({ type: 'text_excerpt' })).toHaveLength(1)
  })

  it('createTextExcerpt 去重索引：同文不同源新建；同源不同文新建；软删不参与；候选不扫全库', async () => {
    const sharedText = 'indexed dedupe shared body'
    // 噪声：其它来源大量摘录（若全类型扫描会扫到）
    for (let index = 0; index < 40; index += 1) {
      await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `noise body ${index}`,
          sourceUrl: `https://noise.example.com/${index}`,
          pageTitle: `Noise ${index}`
        },
        captureEntry: 'selection_toolbar'
      })
    }

    const a = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: sharedText,
        sourceUrl: 'https://example.com/a',
        pageTitle: 'A'
      },
      captureEntry: 'selection_toolbar'
    })
    const b = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: sharedText,
        sourceUrl: 'https://example.com/b',
        pageTitle: 'B'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(a.duplicate).toBe(false)
    expect(b.duplicate).toBe(false)
    expect(a.item.id).not.toBe(b.item.id)

    const sameSourceDifferentText = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'indexed dedupe other body',
        sourceUrl: 'https://example.com/a',
        pageTitle: 'A'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(sameSourceDifferentText.duplicate).toBe(false)

    const getAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll')
    const dup = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: sharedText,
        sourceUrl: 'https://example.com/a',
        pageTitle: 'A'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(dup.duplicate).toBe(true)
    expect(dup.item.id).toBe(a.item.id)

    // 去重查找走 by_owner_type_dedupe_source.getAll；候选应远小于全库 40+ 条
    const dedupeGets = getAllSpy.mock.calls.filter(call => {
      const key = call[0]
      return Array.isArray(key) && key[1] === 'text_excerpt' && key[2] === 'https://example.com/a'
    })
    expect(dedupeGets.length).toBeGreaterThanOrEqual(1)
    getAllSpy.mockRestore()

    await memoryItemRepository.softDelete(a.item.id)
    const afterSoft = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: sharedText,
        sourceUrl: 'https://example.com/a',
        pageTitle: 'A'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(afterSoft.duplicate).toBe(false)
    expect(afterSoft.item.id).not.toBe(a.item.id)
  })

  it('countActiveByCorpusSource：0 / 部分来源 / 硬删后归零', async () => {
    expect(await memoryItemRepository.countActiveByCorpusSource('raindrop')).toBe(0)

    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus({
      payload: {
        title: 'RD 1',
        url: 'https://raindrop.example/1',
        corpusSource: 'raindrop',
        remoteId: 'rd-1'
      },
      captureEntry: 'import'
    })
    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus({
      payload: {
        title: 'RD 2',
        url: 'https://raindrop.example/2',
        corpusSource: 'raindrop',
        remoteId: 'rd-2'
      },
      captureEntry: 'import'
    })
    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus({
      payload: {
        title: 'PK 1',
        url: 'https://pocket.example/1',
        corpusSource: 'pocket',
        remoteId: 'pk-1'
      },
      captureEntry: 'import'
    })
    await memoryItemRepository.createBookmark({
      payload: { title: 'Chrome-ish', url: 'https://chrome.example/b' },
      captureEntry: 'sync'
    })

    expect(await memoryItemRepository.countActiveByCorpusSource('raindrop')).toBe(2)
    expect(await memoryItemRepository.countActiveByCorpusSource('pocket')).toBe(1)

    const deleted = await memoryItemRepository.hardDeleteByCorpusSource('raindrop')
    expect(deleted).toBe(2)
    expect(await memoryItemRepository.countActiveByCorpusSource('raindrop')).toBe(0)
    expect(await memoryItemRepository.countActiveByCorpusSource('pocket')).toBe(1)
    expect(await memoryItemRepository.countActiveByOwner('bookmark')).toBe(2)
  })

  it('hardDeleteByCorpusSource 只删该来源，不动其他来源与无 corpusSource 书签', async () => {
    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus({
      payload: {
        title: 'PK keep',
        url: 'https://pocket.example/keep',
        corpusSource: 'pocket',
        remoteId: 'pk-keep'
      },
      captureEntry: 'import'
    })
    const chromeLike = await memoryItemRepository.createBookmark({
      payload: {
        title: 'Local bookmark',
        url: 'https://local.example/b',
        chromeBookmarkId: 'chrome-keep-1'
      },
      captureEntry: 'sync'
    })
    await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus({
      payload: {
        title: 'RD drop',
        url: 'https://raindrop.example/drop',
        corpusSource: 'raindrop',
        remoteId: 'rd-drop'
      },
      captureEntry: 'import'
    })

    expect(await memoryItemRepository.hardDeleteByCorpusSource('raindrop')).toBe(1)
    expect(await memoryItemRepository.countActiveByCorpusSource('raindrop')).toBe(0)
    expect(await memoryItemRepository.countActiveByCorpusSource('pocket')).toBe(1)
    expect(await memoryItemRepository.getById(chromeLike.id)).not.toBeNull()
  })

  it('listByOwner offset 2 + limit 2 返回倒序第 3–4 条', async () => {
    const ids: string[] = []
    for (let index = 0; index < 5; index += 1) {
      const { item } = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `offset page excerpt ${index}`,
          sourceUrl: `https://offset.example.com/${index}`,
          pageTitle: `O${index}`
        },
        now: () => `2026-07-22T0${index}:00:00.000Z`
      })
      ids.push(item.id)
    }

    const page = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 2,
      offset: 2
    })
    expect(page).toHaveLength(2)
    // updatedAt 倒序：index 4,3,2,1,0 → offset 2 起为 index 2,1
    expect(page[0]?.id).toBe(ids[2])
    expect(page[1]?.id).toBe(ids[1])
  })

  it('listByOwner offset ≥ 总数返回空数组', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'only one',
        sourceUrl: 'https://offset-empty.example.com/1',
        pageTitle: 'One'
      }
    })
    const page = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 10,
      offset: 5
    })
    expect(page).toEqual([])
  })

  it('listByOwner offset 0 等价于不传', async () => {
    for (let index = 0; index < 3; index += 1) {
      await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `offset zero ${index}`,
          sourceUrl: `https://offset-zero.example.com/${index}`,
          pageTitle: `Z${index}`
        },
        now: () => `2026-07-22T1${index}:00:00.000Z`
      })
    }
    const withZero = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 2,
      offset: 0
    })
    const without = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 2
    })
    expect(withZero.map(item => item.id)).toEqual(without.map(item => item.id))
  })

  it('listByOwner 软删行不占 offset 名额', async () => {
    const created: string[] = []
    for (let index = 0; index < 4; index += 1) {
      const { item } = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `offset soft ${index}`,
          sourceUrl: `https://offset-soft.example.com/${index}`,
          pageTitle: `S${index}`
        },
        now: () => `2026-07-22T2${index}:00:00.000Z`
      })
      created.push(item.id)
    }
    // 倒序活条目：3,2,1,0；删掉窗口内第 2 条（index 2）后：3,1,0
    await memoryItemRepository.softDelete(created[2]!)
    const beforeDeleteWindow = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 1,
      offset: 1
    })
    // 软删后 offset 1 仍应落在原「跳过最新 1 条后的下一条」口径：最新为 3，下一条为 1
    expect(beforeDeleteWindow).toHaveLength(1)
    expect(beforeDeleteWindow[0]?.id).toBe(created[1])
  })

  it('listByOwner query 命中标题', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'body alpha',
        sourceUrl: 'https://query-title.example.com/a',
        pageTitle: 'UniqueTitleNeedle'
      },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'body beta',
        sourceUrl: 'https://query-title.example.com/b',
        pageTitle: 'Other'
      },
      now: () => '2026-07-22T06:01:00.000Z'
    })

    const listed = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'uniquetitleneedle'
    })
    expect(listed).toHaveLength(1)
    expect(listed[0]?.type === 'text_excerpt' && listed[0].payload.pageTitle).toBe(
      'UniqueTitleNeedle'
    )
  })

  it('listByOwner query 命中正文 selectedText', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'the secret body phrase',
        sourceUrl: 'https://query-body.example.com/a',
        pageTitle: 'A'
      }
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'unrelated',
        sourceUrl: 'https://query-body.example.com/b',
        pageTitle: 'B'
      }
    })

    const listed = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'secret body'
    })
    expect(listed).toHaveLength(1)
    expect(listed[0]?.type === 'text_excerpt' && listed[0].payload.selectedText).toBe(
      'the secret body phrase'
    )
  })

  it('listByOwner query 命中附注 clues.note', async () => {
    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'plain body',
        sourceUrl: 'https://query-note.example.com/a',
        pageTitle: 'Note host'
      },
      clues: { note: 'shelf for quarterly review' }
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'other',
        sourceUrl: 'https://query-note.example.com/b',
        pageTitle: 'Other'
      }
    })

    const listed = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'quarterly review'
    })
    expect(listed).toHaveLength(1)
    expect(listed[0]?.id).toBe(item.id)
  })

  it('listByOwner query 命中 URL 全文', async () => {
    await memoryItemRepository.createBookmark({
      payload: {
        title: 'Docs',
        url: 'https://docs.yiveno.example/path/retention'
      }
    })
    await memoryItemRepository.createBookmark({
      payload: {
        title: 'Other',
        url: 'https://other.example.com/'
      }
    })

    const listed = await memoryItemRepository.listByOwner({
      type: 'bookmark',
      query: 'yiveno.example/path'
    })
    expect(listed).toHaveLength(1)
    expect(listed[0]?.type === 'bookmark' && listed[0].payload.url).toContain('retention')
  })

  it('listByOwner 空 query 不过滤', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'one',
        sourceUrl: 'https://query-empty.example.com/1',
        pageTitle: 'One'
      }
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'two',
        sourceUrl: 'https://query-empty.example.com/2',
        pageTitle: 'Two'
      }
    })

    const blank = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: '   '
    })
    const omitted = await memoryItemRepository.listByOwner({ type: 'text_excerpt' })
    expect(blank).toHaveLength(2)
    expect(blank.map(item => item.id).sort()).toEqual(omitted.map(item => item.id).sort())
  })

  it('listByOwner sort oldest 顺序与 newest 相反', async () => {
    const ids: string[] = []
    for (let index = 0; index < 3; index += 1) {
      const { item } = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `sort order ${index}`,
          sourceUrl: `https://sort-order.example.com/${index}`,
          pageTitle: `S${index}`
        },
        now: () => `2026-07-22T1${index}:00:00.000Z`
      })
      ids.push(item.id)
    }

    const newest = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      sort: 'newest'
    })
    const oldest = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      sort: 'oldest'
    })
    expect(newest.map(item => item.id)).toEqual([ids[2], ids[1], ids[0]])
    expect(oldest.map(item => item.id)).toEqual([ids[0], ids[1], ids[2]])
  })

  it('listByOwner query + offset/limit 先过滤再分页', async () => {
    const matchingIds: string[] = []
    for (let index = 0; index < 4; index += 1) {
      const { item } = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `filter page keep ${index}`,
          sourceUrl: `https://filter-page.example.com/keep/${index}`,
          pageTitle: `Keep${index}`
        },
        now: () => `2026-07-22T2${index}:00:00.000Z`
      })
      matchingIds.push(item.id)
    }
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'noise',
        sourceUrl: 'https://filter-page.example.com/noise',
        pageTitle: 'Noise'
      },
      now: () => '2026-07-22T23:00:00.000Z'
    })

    const page = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      query: 'filter page keep',
      limit: 2,
      offset: 1,
      sort: 'newest'
    })
    // 命中倒序 keep3,2,1,0 → offset 1 limit 2 → keep2, keep1
    expect(page.map(item => item.id)).toEqual([matchingIds[2], matchingIds[1]])
  })

  it('countActiveByOwner 带 query 返回过滤后总数', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'count match alpha',
        sourceUrl: 'https://count-query.example.com/a',
        pageTitle: 'A'
      }
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'count match beta',
        sourceUrl: 'https://count-query.example.com/b',
        pageTitle: 'B'
      }
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'other',
        sourceUrl: 'https://count-query.example.com/c',
        pageTitle: 'C'
      }
    })

    expect(await memoryItemRepository.countActiveByOwner('text_excerpt', 'count match')).toBe(2)
    expect(await memoryItemRepository.countActiveByOwner('text_excerpt')).toBe(3)
  })

  it('listAllActiveByOwner：>1000 混合 type/软删时结果完整、排序正确、软删不入', async () => {
    const PAGE = 500
    const bookmarkCount = PAGE + 50
    const excerptCount = PAGE + 20
    const softDeleteCount = 30
    const ownerId = localProfile.localProfileId

    const liveBookmarks = Array.from({ length: bookmarkCount }, (_, index) =>
      createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: `Bulk bookmark ${index}`,
          url: `https://bulk-all.example.com/b/${index}`
        },
        now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()
      })
    )
    const liveExcerpts = Array.from({ length: excerptCount }, (_, index) =>
      createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: `bulk excerpt body ${index}`,
          sourceUrl: `https://bulk-all.example.com/e/${index}`,
          pageTitle: `E${index}`
        },
        now: () => new Date(Date.UTC(2026, 1, 1, 0, 0, index)).toISOString()
      })
    )
    const softDeleted = Array.from({ length: softDeleteCount }, (_, index) => {
      const item = createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: `Soft-deleted ${index}`,
          url: `https://bulk-all.example.com/soft/${index}`
        },
        now: () => new Date(Date.UTC(2026, 2, 1, 0, 0, index)).toISOString()
      })
      return {
        ...item,
        deletedAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z'
      }
    })

    await memoryItemRepository.putMany([...liveBookmarks, ...liveExcerpts, ...softDeleted])

    const all = await memoryItemRepository.listAllActiveByOwner({ sort: 'newest' })
    expect(all.length).toBe(bookmarkCount + excerptCount)
    expect(all.length).toBeGreaterThan(PAGE * 2)
    expect(all.every(item => item.deletedAt == null)).toBe(true)
    for (let index = 1; index < all.length; index += 1) {
      expect(all[index - 1]!.updatedAt >= all[index]!.updatedAt).toBe(true)
    }

    const onlyBookmarks = await memoryItemRepository.listAllActiveByOwner({
      type: 'bookmark',
      sort: 'oldest'
    })
    expect(onlyBookmarks).toHaveLength(bookmarkCount)
    expect(onlyBookmarks.every(item => item.type === 'bookmark')).toBe(true)
    for (let index = 1; index < onlyBookmarks.length; index += 1) {
      expect(onlyBookmarks[index - 1]!.updatedAt <= onlyBookmarks[index]!.updatedAt).toBe(true)
    }
  })

  it('hasAnyActiveByOwner：空库 false、有活行 true、只有软删 false', async () => {
    expect(await memoryItemRepository.hasAnyActiveByOwner()).toBe(false)

    const live = await memoryItemRepository.createBookmark({
      payload: { title: 'Live', url: 'https://has-any.example.com/live' }
    })
    expect(await memoryItemRepository.hasAnyActiveByOwner()).toBe(true)
    expect(await memoryItemRepository.hasAnyActiveByOwner('bookmark')).toBe(true)
    expect(await memoryItemRepository.hasAnyActiveByOwner('text_excerpt')).toBe(false)

    await memoryItemRepository.softDelete(live.id)
    expect(await memoryItemRepository.hasAnyActiveByOwner()).toBe(false)
  })

  it('listAll/hasAny/count：owner 隔离；仅软删时为空；type+query+sort 组合', async () => {
    const otherOwnerId = '99999999-9999-4999-8999-999999999999'
    const mine = await memoryItemRepository.createBookmark({
      payload: { title: 'Mine needle', url: 'https://owner-iso.example.com/mine' },
      now: () => '2026-06-01T00:00:00.000Z'
    })
    const other = createBookmarkMemoryItem({
      ownerId: otherOwnerId,
      sourceLocalProfileId: otherOwnerId,
      payload: { title: 'Other live', url: 'https://owner-iso.example.com/other' },
      now: () => '2026-06-02T00:00:00.000Z'
    })
    const softOnly = createBookmarkMemoryItem({
      ownerId: localProfile.localProfileId,
      sourceLocalProfileId: localProfile.localProfileId,
      payload: { title: 'Soft only', url: 'https://owner-iso.example.com/soft' },
      now: () => '2026-06-03T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([
      other,
      { ...softOnly, deletedAt: '2026-06-04T00:00:00.000Z', updatedAt: '2026-06-04T00:00:00.000Z' }
    ])

    const listed = await memoryItemRepository.listAllActiveByOwner({ sort: 'newest' })
    expect(listed.map(item => item.id)).toEqual([mine.id])
    expect(listed.every(item => item.ownerId === localProfile.localProfileId)).toBe(true)
    expect(await memoryItemRepository.hasAnyActiveByOwner()).toBe(true)
    expect(await memoryItemRepository.countActiveByOwner()).toBe(1)

    await memoryItemRepository.softDelete(mine.id)
    expect(await memoryItemRepository.hasAnyActiveByOwner()).toBe(false)
    expect(await memoryItemRepository.countActiveByOwner()).toBe(0)
    expect(await memoryItemRepository.listAllActiveByOwner()).toEqual([])

    const a = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'combo alpha',
        sourceUrl: 'https://combo.example.com/a',
        pageTitle: 'A'
      },
      now: () => '2026-07-01T00:00:00.000Z'
    })
    const b = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'combo beta',
        sourceUrl: 'https://combo.example.com/b',
        pageTitle: 'B'
      },
      now: () => '2026-07-02T00:00:00.000Z'
    })
    await memoryItemRepository.createBookmark({
      payload: { title: 'combo bookmark', url: 'https://combo.example.com/bm' }
    })

    const filtered = await memoryItemRepository.listAllActiveByOwner({
      type: 'text_excerpt',
      query: 'combo',
      sort: 'oldest'
    })
    expect(filtered.map(item => item.id)).toEqual([a.item.id, b.item.id])
    expect(await memoryItemRepository.countActiveByOwner('text_excerpt', 'combo')).toBe(2)
  })

  describe('AG-OPT-04 owner 类型扫描越过历史 5000 硬窗', () => {
    /**
     * 用内存集 + spy 模拟 >5000 条（避免真写入 5k+ IDB 拖垮单测）。
     * listByOwner：分页路径（findAutoExtract）；listAllActiveByOwner：单遍 exhaustive。
     * 排序口径与生产一致：updatedAt 倒序。
     */
    function stubListByOwnerPages(universe: readonly MemoryItem[]): void {
      const sorted = [...universe].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      vi.spyOn(memoryItemRepository, 'listByOwner').mockImplementation(async (options = {}) => {
        const offset = options.offset ?? 0
        const limit = options.limit ?? 100
        return sorted.slice(offset, offset + limit)
      })
      vi.spyOn(memoryItemRepository, 'listAllActiveByOwner').mockImplementation(
        async (options = {}) => {
          let items = sorted
          if (options.type) {
            items = items.filter(item => item.type === options.type)
          }
          if (options.sort === 'oldest') {
            items = [...items].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
          }
          return items
        }
      )
    }

    it('findAutoExtract / listAutoExtract：目标在最新 5000 之外仍命中且 beyondLegacyScanCap', async () => {
      const targetUrl = 'https://legacy-cap.example.com/cold-auto-extract'
      const cold = createTextExcerptMemoryItem({
        ownerId: localProfile.localProfileId,
        sourceLocalProfileId: localProfile.localProfileId,
        payload: {
          selectedText: 'cold auto extract summary body for legacy cap test',
          sourceUrl: targetUrl,
          pageTitle: 'Cold',
          origin: 'auto_extract'
        },
        now: () => '2020-01-01T00:00:00.000Z'
      })

      const fillers = Array.from({ length: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP }, (_, index) =>
        createTextExcerptMemoryItem({
          ownerId: localProfile.localProfileId,
          sourceLocalProfileId: localProfile.localProfileId,
          payload: {
            selectedText: `filler excerpt body ${index}`,
            sourceUrl: `https://legacy-cap.example.com/filler/${index}`,
            pageTitle: `F${index}`,
            origin: 'user'
          },
          now: () => new Date(Date.UTC(2026, 5, 1, 0, 0, 0, index)).toISOString()
        })
      )

      const universe: MemoryItem[] = [cold, ...fillers]
      expect(universe.length).toBe(MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP + 1)
      stubListByOwnerPages(universe)

      const capped = await memoryItemRepository.listByOwner({
        type: 'text_excerpt',
        limit: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
      })
      expect(capped).toHaveLength(MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP)
      expect(capped.some(item => item.id === cold.id)).toBe(false)

      const lookup = await memoryItemRepository.findAutoExtractBySourceUrl(targetUrl)
      expect(lookup.item?.id).toBe(cold.id)
      expect(lookup.beyondLegacyScanCap).toBe(true)
      expect(lookup.scannedCount).toBeGreaterThan(MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP)

      const listed = await memoryItemRepository.listAutoExtractExcerpts()
      expect(listed.map(item => item.id)).toContain(cold.id)
    })

    it('第三方 corpus：count / upsert 查找 / hardDelete 在 >5000 书签下读全不丢', async () => {
      const targetRemoteId = 'rd-beyond-cap'
      const target = createBookmarkMemoryItem({
        ownerId: localProfile.localProfileId,
        sourceLocalProfileId: localProfile.localProfileId,
        payload: {
          title: 'Beyond cap raindrop',
          url: 'https://raindrop.example.com/beyond-cap',
          corpusSource: 'raindrop',
          remoteId: targetRemoteId
        },
        captureEntry: 'import',
        now: () => '2020-01-01T00:00:00.000Z'
      })

      const fillers = Array.from({ length: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP }, (_, index) =>
        createBookmarkMemoryItem({
          ownerId: localProfile.localProfileId,
          sourceLocalProfileId: localProfile.localProfileId,
          payload: {
            title: `Filler ${index}`,
            url: `https://raindrop.example.com/filler/${index}`,
            corpusSource: 'raindrop',
            remoteId: `rd-filler-${index}`
          },
          captureEntry: 'import',
          now: () => new Date(Date.UTC(2026, 5, 1, 0, 0, 0, index)).toISOString()
        })
      )

      const universe: MemoryItem[] = [target, ...fillers]
      stubListByOwnerPages(universe)

      const capped = await memoryItemRepository.listByOwner({
        type: 'bookmark',
        limit: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
      })
      expect(capped.some(item => item.id === target.id)).toBe(false)

      expect(await memoryItemRepository.countActiveByCorpusSource('raindrop')).toBe(
        MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP + 1
      )

      // upsert 查找靠单遍读全命中 target；写路径改真实 IDB（先 put 目标行）
      vi.mocked(memoryItemRepository.listByOwner).mockRestore()
      vi.mocked(memoryItemRepository.listAllActiveByOwner).mockRestore()
      await memoryItemRepository.putMany([target])
      stubListByOwnerPages(universe)

      const upserted = await memoryItemRepository.upsertBookmarkFromThirdPartyCorpus({
        payload: {
          title: 'Beyond cap raindrop updated',
          url: 'https://raindrop.example.com/beyond-cap',
          corpusSource: 'raindrop',
          remoteId: targetRemoteId
        },
        captureEntry: 'import'
      })
      expect(upserted.id).toBe(target.id)
      expect(upserted.type).toBe('bookmark')
      if (upserted.type === 'bookmark') {
        expect(upserted.payload.title).toBe('Beyond cap raindrop updated')
      }

      // hardDelete：断言分页读全后把全集 id 交给 hardDeleteMany（不真删 5k 行）
      const hardDeleteMany = vi
        .spyOn(memoryItemRepository, 'hardDeleteMany')
        .mockResolvedValue(MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP + 1)
      const deleted = await memoryItemRepository.hardDeleteByCorpusSource('raindrop')
      expect(deleted).toBe(MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP + 1)
      expect(hardDeleteMany).toHaveBeenCalledTimes(1)
      const deletedIds = hardDeleteMany.mock.calls[0]?.[0] ?? []
      expect(deletedIds).toHaveLength(MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP + 1)
      expect(deletedIds).toContain(target.id)
    })
  })

  describe('Batch B2 · 缺键摘录落盘补键与去重', () => {
    function stripDedupeKey(item: MemoryItem): MemoryItem {
      if (item.type !== 'text_excerpt') {
        return item
      }
      const payload = { ...item.payload }
      delete payload.dedupeSourceKey
      return { ...item, payload }
    }

    it('缺键摘录经 putMany / replaceOwnerItems / remap 写入后去重仍命中', async () => {
      const ownerId = localProfile.localProfileId
      const base = createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: 'missing key body for persist paths',
          sourceUrl: 'https://example.com/missing-key',
          pageTitle: 'Missing'
        },
        now: () => '2026-07-22T08:00:00.000Z'
      })
      const missing = stripDedupeKey(base)
      expect(missing.type).toBe('text_excerpt')
      if (missing.type === 'text_excerpt') {
        expect(missing.payload.dedupeSourceKey).toBeUndefined()
      }

      await memoryItemRepository.putMany([missing])
      const stored = await memoryItemRepository.getById(missing.id)
      expect(stored?.type).toBe('text_excerpt')
      if (stored?.type === 'text_excerpt') {
        expect(stored.payload.dedupeSourceKey).toBe('https://example.com/missing-key')
      }

      const dup = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: 'missing key body for persist paths',
          sourceUrl: 'https://example.com/missing-key',
          pageTitle: 'Missing'
        },
        captureEntry: 'selection_toolbar'
      })
      expect(dup.duplicate).toBe(true)
      expect(dup.item.id).toBe(missing.id)

      // replaceOwnerItems 同样补键
      const other = stripDedupeKey(
        createTextExcerptMemoryItem({
          ownerId,
          sourceLocalProfileId: ownerId,
          payload: {
            selectedText: 'replace path body',
            sourceUrl: 'https://example.com/replace-key',
            pageTitle: 'Replace'
          },
          now: () => '2026-07-22T08:01:00.000Z'
        })
      )
      await memoryItemRepository.replaceOwnerItems(ownerId, [other])
      const replaced = await memoryItemRepository.getById(other.id)
      expect(replaced?.type).toBe('text_excerpt')
      if (replaced?.type === 'text_excerpt') {
        expect(replaced.payload.dedupeSourceKey).toBe('https://example.com/replace-key')
      }
      const dupReplace = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: 'replace path body',
          sourceUrl: 'https://example.com/replace-key',
          pageTitle: 'Replace'
        },
        captureEntry: 'selection_toolbar'
      })
      expect(dupReplace.duplicate).toBe(true)
      expect(dupReplace.item.id).toBe(other.id)

      // remap 后仍命中；fromOwner excerpt_dedupe_meta 被清
      await indexedDBManager.withTransaction(
        EXCERPT_DEDUPE_META_STORE,
        'readwrite',
        async transaction => {
          await requestToPromise(
            transaction.objectStore(EXCERPT_DEDUPE_META_STORE).put({
              ownerId,
              backfilledAt: '2026-01-01T00:00:00.000Z'
            })
          )
        }
      )
      const accountId = '22222222-2222-4222-8222-222222222222'
      await memoryItemRepository.remapOwnerId(ownerId, accountId)
      const metaGone = await indexedDBManager.withTransaction(
        EXCERPT_DEDUPE_META_STORE,
        'readonly',
        async transaction =>
          requestToPromise(transaction.objectStore(EXCERPT_DEDUPE_META_STORE).get(ownerId))
      )
      expect(metaGone).toBeUndefined()

      // 切 chrome storage 到账号 owner 再去重
      vi.stubGlobal(
        'chrome',
        createChromeStorageMock({
          [LOCAL_PROFILE_STORAGE_KEY]: { ...localProfile, localProfileId: accountId }
        })
      )
      // getCurrentOwnerId 读 local profile；账号桶条目 owner 已是 accountId
      // 但 LocalProfile 换成 accountId 后 create 会写到同桶
      const remapped = await memoryItemRepository.getById(other.id, accountId)
      expect(remapped?.ownerId).toBe(accountId)
      const dupRemap = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: 'replace path body',
          sourceUrl: 'https://example.com/replace-key',
          pageTitle: 'Replace'
        },
        captureEntry: 'selection_toolbar'
      })
      expect(dupRemap.duplicate).toBe(true)
      expect(dupRemap.item.id).toBe(other.id)
    })

    it('已打 backfilledAt 后再 putMany 缺键条目仍去重命中（写入口补键）', async () => {
      const ownerId = localProfile.localProfileId
      await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: 'seed for backfill meta',
          sourceUrl: 'https://example.com/seed-backfill',
          pageTitle: 'Seed'
        },
        captureEntry: 'selection_toolbar'
      })
      const meta = await indexedDBManager.withTransaction(
        EXCERPT_DEDUPE_META_STORE,
        'readonly',
        async transaction =>
          requestToPromise(transaction.objectStore(EXCERPT_DEDUPE_META_STORE).get(ownerId))
      )
      expect(meta && typeof meta === 'object' && 'backfilledAt' in meta).toBe(true)

      const late = stripDedupeKey(
        createTextExcerptMemoryItem({
          ownerId,
          sourceLocalProfileId: ownerId,
          payload: {
            selectedText: 'late missing key after backfill',
            sourceUrl: 'https://example.com/late-missing',
            pageTitle: 'Late'
          },
          now: () => '2026-07-22T09:00:00.000Z'
        })
      )
      await memoryItemRepository.putMany([late])
      const stored = await memoryItemRepository.getById(late.id)
      expect(stored?.type).toBe('text_excerpt')
      if (stored?.type === 'text_excerpt') {
        expect(stored.payload.dedupeSourceKey).toBe('https://example.com/late-missing')
      }
      const dup = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: 'late missing key after backfill',
          sourceUrl: 'https://example.com/late-missing',
          pageTitle: 'Late'
        },
        captureEntry: 'selection_toolbar'
      })
      expect(dup.duplicate).toBe(true)
      expect(dup.item.id).toBe(late.id)
    })

    it('去重多候选按 updatedAt 降序选最新', async () => {
      const ownerId = localProfile.localProfileId
      const older = createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: 'multi candidate same body',
          sourceUrl: 'https://example.com/multi-cand',
          pageTitle: 'Old'
        },
        now: () => '2026-01-01T00:00:00.000Z'
      })
      const newer = createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: 'multi candidate same body',
          sourceUrl: 'https://example.com/multi-cand',
          pageTitle: 'New'
        },
        now: () => '2026-06-01T00:00:00.000Z'
      })
      // 故意写两条同键活跃行（模拟历史脏数据）
      await memoryItemRepository.putMany([older, newer])
      const dup = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: 'multi candidate same body',
          sourceUrl: 'https://example.com/multi-cand',
          pageTitle: 'Ask'
        },
        captureEntry: 'selection_toolbar'
      })
      expect(dup.duplicate).toBe(true)
      expect(dup.item.id).toBe(newer.id)
    })
  })
})
