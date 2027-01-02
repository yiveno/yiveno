import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { DEFAULT_USER_SETTINGS, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import {
  handleCaptureManualTextExcerpt,
  handleCaptureTextExcerpt,
  handleClearPagePreviewCache,
  handleBumpMemoryVaultRevision,
  handleDeleteMemoryItem,
  handleDeleteMemoryItemsBatch,
  handleGetMemoryItem,
  handleGetMemoryMediaUsage,
  handleListAutoExtractIndex,
  handleListMemoryItems,
  handleRecordRecallDismiss,
  handleSearchVaultItems,
  handleUpdateMemoryNote
} from '@/background/handlers/memory-handler'
import * as excerptMediaRepairService from '@/application/memory/excerpt-media-repair-service'
import { memoryItemService } from '@/application/memory/memory-item-service'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { EXCERPT_CAPTURE_COUNT_LOCAL_KEY } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-storage'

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
        remove: vi.fn(async () => undefined)
      }
    },
    tabs: {
      query: vi.fn(async () => [
        {
          title: 'Example Page',
          url: 'https://example.com/article',
          favIconUrl: 'https://example.com/favicon.ico'
        }
      ])
    },
    action: {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined)
    }
  }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

describe('memory-handler', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
        [USER_SETTINGS_STORAGE_KEY]: {
          ...DEFAULT_USER_SETTINGS,
          chromeBookmarkIngestEnabled: true
        }
      })
    )

    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('handleListMemoryItems 返回当前用户条目', async () => {
    await memoryItemService.captureBookmark({
      payload: { title: 'First', url: 'https://first.example.com' },
      captureEntry: 'popup'
    })

    const response = await handleListMemoryItems({ limit: 10 })
    expect(response.ok).toBe(true)
    if (!response.ok || !('items' in response)) {
      return
    }

    expect(response.total).toBe(1)
    expect(response.items[0]?.payload).toMatchObject({ title: 'First' })
  })

  it('handleListMemoryItems 的 total 是活条目全量计数而非 items.length', async () => {
    for (let index = 0; index < 3; index += 1) {
      const captured = await handleCaptureTextExcerpt({
        selectedText: `list total excerpt ${index}`,
        sourceUrl: `https://list-total.example.com/${index}`,
        pageTitle: `T${index}`
      })
      expect(captured.ok).toBe(true)
    }

    const response = await handleListMemoryItems({ type: 'text_excerpt', limit: 2 })
    expect(response.ok).toBe(true)
    if (!response.ok || !('items' in response)) {
      return
    }
    expect(response.items).toHaveLength(2)
    expect(response.total).toBe(3)
    expect(response.total).not.toBe(response.items.length)
  })

  it('handleCaptureTextExcerpt 可写入 clues.note', async () => {
    const response = await handleCaptureTextExcerpt({
      selectedText: 'Clouds stack over distant mountains',
      sourceUrl: 'https://www.gushiwen.cn/shiwenv_demo.aspx',
      pageTitle: 'A quiet line',
      note: 'want to revisit this'
    })
    expect(response.ok).toBe(true)
    if (!response.ok || !('item' in response)) {
      return
    }
    expect(response.item.type).toBe('text_excerpt')
    expect(response.item.clues.note).toBe('want to revisit this')
  })

  it('handleCaptureManualTextExcerpt 非空 note 落到 clues.note；无 note 时 clues 仅 title', async () => {
    const withNote = await handleCaptureManualTextExcerpt({
      text: 'manual excerpt with note body',
      note: '  vault note  '
    })
    expect(withNote.ok).toBe(true)
    if (!withNote.ok || !('item' in withNote)) {
      return
    }
    expect(withNote.item.type).toBe('text_excerpt')
    expect(withNote.item.clues.captureEntry).toBe('manual')
    expect(withNote.item.clues.note).toBe('vault note')
    expect(withNote.item.clues.title).toBeTruthy()

    const withoutNote = await handleCaptureManualTextExcerpt({
      text: 'manual excerpt without note body'
    })
    expect(withoutNote.ok).toBe(true)
    if (!withoutNote.ok || !('item' in withoutNote)) {
      return
    }
    expect(withoutNote.item.clues.note).toBeUndefined()
    expect(withoutNote.item.clues.title).toBeTruthy()
  })

  it('手动路径 duplicate：有附注时追加节点（投影=最新）；无附注时可补写', async () => {
    const first = await handleCaptureManualTextExcerpt({
      text: 'manual dup note body',
      note: 'original note'
    })
    expect(first.ok).toBe(true)
    if (!first.ok || !('item' in first)) {
      return
    }

    const appendAttempt = await handleCaptureManualTextExcerpt({
      text: 'manual dup note body',
      note: 'second look'
    })
    expect(appendAttempt.ok).toBe(true)
    if (!appendAttempt.ok || !('item' in appendAttempt)) {
      return
    }
    expect(appendAttempt.duplicate).toBe(true)
    // 投影 = 最近存活；历史节点仍在时间轴（ADR-034）
    expect(appendAttempt.item.clues.note).toBe('second look')

    const bare = await handleCaptureManualTextExcerpt({
      text: 'manual dup fill note body'
    })
    expect(bare.ok).toBe(true)
    if (!bare.ok || !('item' in bare)) {
      return
    }
    expect(bare.item.clues.note).toBeUndefined()

    const filled = await handleCaptureManualTextExcerpt({
      text: 'manual dup fill note body',
      note: 'filled later'
    })
    expect(filled.ok).toBe(true)
    if (!filled.ok || !('item' in filled)) {
      return
    }
    expect(filled.duplicate).toBe(true)
    expect(filled.item.clues.note).toBe('filled later')
  })

  it('框选 regionCapture：截图失败不挡保存', async () => {
    const crop = await import('@/infrastructure/browser/capture-visible-tab-jpeg')
    const spy = vi.spyOn(crop, 'captureVisibleTabRegionJpeg').mockResolvedValue({
      ok: false,
      reason: 'capture_empty'
    })

    const response = await handleCaptureTextExcerpt({
      selectedText: 'region capture text without crop',
      sourceUrl: 'https://example.com/region-no-crop',
      pageTitle: 'Region',
      captureEntry: 'region_capture',
      regionCapture: {
        rect: { x: 10, y: 20, width: 100, height: 50 },
        viewport: { width: 800, height: 600 },
        devicePixelRatio: 2
      }
    })

    expect(spy).toHaveBeenCalled()
    expect(response.ok).toBe(true)
    if (!response.ok || !('item' in response)) {
      return
    }
    expect(response.item.clues.captureEntry).toBe('region_capture')
    expect(response.regionPreviewDataUrl).toBeUndefined()
    spy.mockRestore()
  })

  it('框选与划词同文本同 URL 命中 duplicate', async () => {
    const crop = await import('@/infrastructure/browser/capture-visible-tab-jpeg')
    const spy = vi.spyOn(crop, 'captureVisibleTabRegionJpeg').mockResolvedValue({
      ok: false,
      reason: 'capture_empty'
    })

    const payload = {
      selectedText: 'same text same url for region dup',
      sourceUrl: 'https://example.com/region-dup',
      pageTitle: 'Dup Region'
    }
    const first = await handleCaptureTextExcerpt({
      ...payload,
      captureEntry: 'selection_toolbar'
    })
    expect(first.ok).toBe(true)

    const second = await handleCaptureTextExcerpt({
      ...payload,
      captureEntry: 'region_capture',
      regionCapture: {
        rect: { x: 1, y: 1, width: 40, height: 40 },
        viewport: { width: 800, height: 600 },
        devicePixelRatio: 1
      }
    })
    expect(second.ok).toBe(true)
    if (!second.ok || !('item' in second)) {
      return
    }
    expect(second.duplicate).toBe(true)
    spy.mockRestore()
  })

  it('handleCaptureTextExcerpt 不可存页返回 CAPTURE_UNSAVABLE_PAGE', async () => {
    const response = await handleCaptureTextExcerpt({
      selectedText: 'cannot save chrome page',
      sourceUrl: 'chrome://extensions',
      pageTitle: 'Extensions'
    })
    expect(response.ok).toBe(false)
    if (response.ok) {
      return
    }
    expect(response.errorCode).toBe('CAPTURE_UNSAVABLE_PAGE')
  })

  it('handleCaptureTextExcerpt 重复响应带 duplicate 且不闪 success badge', async () => {
    const payload = {
      selectedText: 'duplicate capture excerpt for badge skip',
      sourceUrl: 'https://example.com/dup-capture',
      pageTitle: 'Dup'
    }
    const first = await handleCaptureTextExcerpt(payload)
    expect(first.ok).toBe(true)
    expect(chrome.action.setBadgeText).toHaveBeenCalled()
    // 首次写入会异步 bump 计数/修订；等微任务落地后再清 mock
    await vi.waitFor(() => {
      const bumpCalls = vi.mocked(chrome.storage.local.set).mock.calls.filter(([items]) => {
        const record = items as Record<string, unknown>
        return (
          EXCERPT_CAPTURE_COUNT_LOCAL_KEY in record || MEMORY_VAULT_REVISION_LOCAL_KEY in record
        )
      })
      expect(bumpCalls.length).toBeGreaterThan(0)
    })
    vi.mocked(chrome.action.setBadgeText).mockClear()
    vi.mocked(chrome.action.setBadgeBackgroundColor).mockClear()
    vi.mocked(chrome.storage.local.set).mockClear()

    const second = await handleCaptureTextExcerpt(payload)
    expect(second.ok).toBe(true)
    if (!second.ok || !('item' in second)) {
      return
    }
    expect(second.duplicate).toBe(true)
    if (first.ok && 'item' in first) {
      expect(second.item.id).toBe(first.item.id)
    }
    expect(chrome.action.setBadgeText).not.toHaveBeenCalled()
    // 重复路径不 bump 摘录计数 / 库修订信号
    await new Promise<void>(resolve => {
      queueMicrotask(() => resolve())
    })
    const bumpOnDuplicate = vi.mocked(chrome.storage.local.set).mock.calls.filter(([items]) => {
      const record = items as Record<string, unknown>
      return EXCERPT_CAPTURE_COUNT_LOCAL_KEY in record || MEMORY_VAULT_REVISION_LOCAL_KEY in record
    })
    expect(bumpOnDuplicate).toHaveLength(0)
  })

  it('handleUpdateMemoryNote 可为书签事后补注', async () => {
    const captured = await memoryItemService.captureBookmark({
      payload: { title: 'Retention analysis', url: 'https://example.com/retention' },
      captureEntry: 'popup'
    })

    const updated = await handleUpdateMemoryNote({
      id: captured.id,
      note: 'plan for the leadership review'
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok || !('item' in updated)) {
      return
    }
    expect(updated.item.clues.note).toBe('plan for the leadership review')

    // 空串不得清空整轴；须 DELETE_NOTE_ENTRY
    const cleared = await handleUpdateMemoryNote({
      id: captured.id,
      note: ''
    })
    expect(cleared.ok).toBe(false)
    const reread = await memoryItemService.getById(captured.id)
    expect(reread?.clues.note).toBe('plan for the leadership review')
  })

  it('P2-3：直调 wire 超 5000 → MEMORY_NOTE_TOO_LONG 且不落盘', async () => {
    const captured = await memoryItemService.captureBookmark({
      payload: { title: 'Cap', url: 'https://example.com/cap-note' },
      captureEntry: 'popup'
    })
    const tooLong = 'x'.repeat(5001)
    const result = await handleUpdateMemoryNote({
      id: captured.id,
      note: tooLong
    })
    expect(result).toMatchObject({ ok: false, errorCode: 'MEMORY_NOTE_TOO_LONG' })
    const reread = await memoryItemService.getById(captured.id)
    expect(reread?.clues.note).toBeUndefined()
  })

  it('handleDeleteMemoryItem 可软删摘录', async () => {
    const captured = await handleCaptureTextExcerpt({
      selectedText: 'deletable excerpt',
      sourceUrl: 'https://example.com/note',
      pageTitle: 'Note'
    })
    expect(captured.ok).toBe(true)
    if (!captured.ok || !('item' in captured)) {
      return
    }

    const deleted = await handleDeleteMemoryItem({ id: captured.item.id })
    expect(deleted.ok).toBe(true)
    if (!deleted.ok || !('item' in deleted)) {
      return
    }
    expect(deleted.item.deletedAt).toBeTruthy()

    const listed = await handleListMemoryItems({ type: 'text_excerpt', limit: 10 })
    expect(listed.ok).toBe(true)
    if (!listed.ok || !('items' in listed)) {
      return
    }
    expect(listed.items).toHaveLength(0)

    const fetched = await handleGetMemoryItem({ id: captured.item.id })
    expect(fetched.ok).toBe(false)
  })

  it('批删：suppressVaultRevisionBump 不 bump；BUMP_MEMORY_VAULT_REVISION 恰一次', async () => {
    const first = await handleCaptureTextExcerpt({
      selectedText: 'batch suppress a',
      sourceUrl: 'https://example.com/a',
      pageTitle: 'A'
    })
    const second = await handleCaptureTextExcerpt({
      selectedText: 'batch suppress b',
      sourceUrl: 'https://example.com/b',
      pageTitle: 'B'
    })
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !('item' in first) || !second.ok || !('item' in second)) {
      return
    }

    const revisionStorage = await import('@/infrastructure/storage/memory-vault-revision-storage')
    const bumpSpy = vi.spyOn(revisionStorage, 'bumpMemoryVaultRevision')

    const d1 = await handleDeleteMemoryItem({
      id: first.item.id,
      suppressVaultRevisionBump: true
    })
    const d2 = await handleDeleteMemoryItem({
      id: second.item.id,
      suppressVaultRevisionBump: true
    })
    expect(d1.ok && d2.ok).toBe(true)
    expect(bumpSpy).not.toHaveBeenCalled()

    const bumped = await handleBumpMemoryVaultRevision()
    expect(bumped.ok).toBe(true)
    if (!bumped.ok || !('revision' in bumped)) {
      return
    }
    expect(bumpSpy).toHaveBeenCalledOnce()
    expect(bumped.revision).toBeGreaterThan(0)
    bumpSpy.mockRestore()
  })

  it('handleDeleteMemoryItem 允许删书签并写墓碑、失效缓存', async () => {
    const alignmentCache = await import('@/application/memory/bookmark-sync-alignment-cache')
    const importHandler = await import('@/background/handlers/import-handler')
    const alignmentSpy = vi.spyOn(alignmentCache, 'invalidateBookmarkSyncAlignmentCache')
    const treeSpy = vi.spyOn(importHandler, 'invalidateBookmarkVaultTreeOnChromeChange')

    const item = await memoryItemService.upsertBookmarkFromChrome({
      payload: {
        title: 'Keep in Chrome',
        url: 'https://bookmark.example.com',
        chromeBookmarkId: 'chrome-del-1'
      },
      captureEntry: 'sync'
    })

    const deleted = await handleDeleteMemoryItem({ id: item.id })
    expect(deleted.ok).toBe(true)
    if (!deleted.ok || !('item' in deleted)) {
      return
    }
    expect(deleted.item.deletedAt).toBeTruthy()

    const { readChromeBookmarkDeleteTombstoneIds } =
      await import('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage')
    expect((await readChromeBookmarkDeleteTombstoneIds()).has('chrome-del-1')).toBe(true)
    expect(alignmentSpy).toHaveBeenCalled()
    expect(treeSpy).toHaveBeenCalled()
  })

  it('handleDeleteMemoryItem 墓碑写失败时条目未软删', async () => {
    const tombstoneStorage =
      await import('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage')
    const addSpy = vi
      .spyOn(tombstoneStorage, 'addChromeBookmarkDeleteTombstone')
      .mockRejectedValueOnce(new Error('storage full'))

    const item = await memoryItemService.upsertBookmarkFromChrome({
      payload: {
        title: 'Tomb fail',
        url: 'https://bookmark.example.com/tomb-fail',
        chromeBookmarkId: 'chrome-tomb-fail-1'
      },
      captureEntry: 'sync'
    })

    const deleted = await handleDeleteMemoryItem({ id: item.id })
    expect(deleted.ok).toBe(false)
    expect(addSpy).toHaveBeenCalledWith('chrome-tomb-fail-1')

    const fetched = await handleGetMemoryItem({ id: item.id })
    expect(fetched.ok).toBe(true)
    if (!fetched.ok || !('item' in fetched)) {
      return
    }
    expect(fetched.item.deletedAt).toBeNull()
    addSpy.mockRestore()
  })

  it('handleDeleteMemoryItem 书签：先写墓碑再软删', async () => {
    const tombstoneStorage =
      await import('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage')
    const callOrder: string[] = []
    const realAdd = tombstoneStorage.addChromeBookmarkDeleteTombstone
    const wrapAdd = vi
      .spyOn(tombstoneStorage, 'addChromeBookmarkDeleteTombstone')
      .mockImplementation(async chromeBookmarkId => {
        callOrder.push('tombstone')
        await realAdd(chromeBookmarkId)
      })
    const realSoft = memoryItemService.softDelete.bind(memoryItemService)
    const wrapSoft = vi.spyOn(memoryItemService, 'softDelete').mockImplementation(async id => {
      callOrder.push('softDelete')
      return realSoft(id)
    })

    const item = await memoryItemService.upsertBookmarkFromChrome({
      payload: {
        title: 'Order check',
        url: 'https://bookmark.example.com/order',
        chromeBookmarkId: 'chrome-order-1'
      },
      captureEntry: 'sync'
    })

    const deleted = await handleDeleteMemoryItem({ id: item.id })
    expect(deleted.ok).toBe(true)
    expect(callOrder).toEqual(['tombstone', 'softDelete'])
    expect(
      (await tombstoneStorage.readChromeBookmarkDeleteTombstoneIds()).has('chrome-order-1')
    ).toBe(true)
    wrapAdd.mockRestore()
    wrapSoft.mockRestore()
  })

  it('handleDeleteMemoryItemsBatch 批量软删混合条目、批量写墓碑并支持抑制 vaultRevision bump', async () => {
    const excerpt = await handleCaptureTextExcerpt({
      selectedText: 'batch handler excerpt',
      sourceUrl: 'https://example.com/article',
      pageTitle: 'Batch Handler'
    })
    expect(excerpt.ok).toBe(true)
    if (!excerpt.ok || !('item' in excerpt)) return

    const bookmark = await memoryItemService.upsertBookmarkFromChrome({
      payload: {
        title: 'Batch Bookmark',
        url: 'https://bookmark.example.com',
        chromeBookmarkId: 'chrome-batch-handler-1'
      },
      captureEntry: 'sync'
    })
    const missingId = '99999999-9999-4999-8999-999999999999'

    const revisionStorage = await import('@/infrastructure/storage/memory-vault-revision-storage')
    const bumpSpy = vi.spyOn(revisionStorage, 'bumpMemoryVaultRevision')

    const res = await handleDeleteMemoryItemsBatch({
      ids: [excerpt.item.id, bookmark.id, missingId],
      suppressVaultRevisionBump: true,
      totalCountHint: 3
    })
    expect(res.ok).toBe(true)
    if (!res.ok || !('deletedIds' in res)) return
    expect(res.deletedIds.sort()).toEqual([excerpt.item.id, bookmark.id].sort())
    expect(res.notFoundIds).toEqual([missingId])
    expect(res.failedIds).toEqual([])
    expect(bumpSpy).not.toHaveBeenCalled()

    const { readChromeBookmarkDeleteTombstoneIds } =
      await import('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage')
    expect((await readChromeBookmarkDeleteTombstoneIds()).has('chrome-batch-handler-1')).toBe(true)
    bumpSpy.mockRestore()
  })

  it('handleRecordRecallDismiss 写回 dismissCount', async () => {
    const captured = await memoryItemService.captureBookmark({
      payload: { title: 'dismissible bookmark', url: 'https://dismiss-handler.example.com' },
      captureEntry: 'popup'
    })

    const response = await handleRecordRecallDismiss({ ids: [captured.id] })
    expect(response.ok).toBe(true)
    if (!response.ok || !('updated' in response)) {
      return
    }
    expect(response.updated).toBe(1)

    const fetched = await handleGetMemoryItem({ id: captured.id })
    expect(fetched.ok).toBe(true)
    if (!fetched.ok || !('item' in fetched)) {
      return
    }
    expect(fetched.item.clues.dismissCount).toBe(1)
    expect(fetched.item.clues.lastDismissedAt).toBeTruthy()
  })

  it('handleRecordRecallDismiss 接受全池 50 条 ids', async () => {
    const ids = Array.from({ length: 50 }, (_, i) => {
      const hex = i.toString(16).padStart(12, '0')
      return `22222222-2222-4222-8222-${hex}`
    })
    const recordDismissSpy = vi.spyOn(memoryItemService, 'recordDismiss').mockResolvedValue(50)
    try {
      const response = await handleRecordRecallDismiss({ ids })
      expect(response.ok).toBe(true)
      if (!response.ok || !('updated' in response)) {
        return
      }
      expect(response.updated).toBe(50)
      expect(recordDismissSpy).toHaveBeenCalledWith(ids)
      expect(recordDismissSpy.mock.calls[0]?.[0]).toHaveLength(50)
    } finally {
      recordDismissSpy.mockRestore()
    }
  })

  it('handleListMemoryItems 透传 offset 给 service.list', async () => {
    const listSpy = vi.spyOn(memoryItemService, 'list').mockResolvedValue([])
    const countSpy = vi.spyOn(memoryItemService, 'countActive').mockResolvedValue(0)
    try {
      const response = await handleListMemoryItems({
        type: 'text_excerpt',
        limit: 200,
        offset: 200
      })
      expect(response.ok).toBe(true)
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'text_excerpt',
          limit: 200,
          offset: 200
        })
      )
      expect(countSpy).toHaveBeenCalled()
    } finally {
      listSpy.mockRestore()
      countSpy.mockRestore()
    }
  })

  it('handleListMemoryItems 已下线 all=true：传入未知字段 all 仍走分页且不调 listAllActive', async () => {
    const listAllSpy = vi.spyOn(memoryItemService, 'listAllActive').mockResolvedValue([])
    const listSpy = vi.spyOn(memoryItemService, 'list').mockResolvedValue([])
    const countSpy = vi.spyOn(memoryItemService, 'countActive').mockResolvedValue(42)
    try {
      const response = await handleListMemoryItems({
        type: 'bookmark',
        all: true,
        limit: 10,
        offset: 50,
        sort: 'oldest'
      })
      expect(response.ok).toBe(true)
      if (!response.ok || !('items' in response)) {
        return
      }
      expect(response.items).toEqual([])
      expect(response.total).toBe(42)
      expect(listAllSpy).not.toHaveBeenCalled()
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'bookmark',
          limit: 10,
          offset: 50,
          sort: 'oldest'
        })
      )
      expect(countSpy).toHaveBeenCalledWith('bookmark', undefined)
    } finally {
      listAllSpy.mockRestore()
      listSpy.mockRestore()
      countSpy.mockRestore()
    }
  })

  it('handleListMemoryItems 透传 query/sort 且 total 为过滤后总数', async () => {
    const listSpy = vi.spyOn(memoryItemService, 'list').mockResolvedValue([])
    const countSpy = vi.spyOn(memoryItemService, 'countActive').mockResolvedValue(7)
    try {
      const response = await handleListMemoryItems({
        type: 'text_excerpt',
        limit: 50,
        query: 'needle',
        sort: 'oldest'
      })
      expect(response.ok).toBe(true)
      if (!response.ok || !('total' in response)) {
        return
      }
      expect(response.total).toBe(7)
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'text_excerpt',
          limit: 50,
          query: 'needle',
          sort: 'oldest'
        })
      )
      expect(countSpy).toHaveBeenCalledWith('text_excerpt', 'needle')
    } finally {
      listSpy.mockRestore()
      countSpy.mockRestore()
    }
  })

  it('handleListMemoryItems / search 出口剥 embedding 三字段；存储不受影响', async () => {
    const { createTextExcerptMemoryItem } = await import('@/core/memory/create-memory-item')
    const withEmbedding = createTextExcerptMemoryItem({
      ownerId: '11111111-1111-4111-8111-111111111111',
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: {
        selectedText: 'body with vector',
        sourceUrl: 'https://strip.example.com/a',
        pageTitle: 'Strip'
      }
    })
    const stored = {
      ...withEmbedding,
      clues: {
        ...withEmbedding.clues,
        embedding: new Array(8).fill(0.1),
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDim: 8,
        embeddingTextVersion: 1
      }
    }

    const listSpy = vi.spyOn(memoryItemService, 'list').mockResolvedValue([stored])
    const countSpy = vi.spyOn(memoryItemService, 'countActive').mockResolvedValue(1)
    const searchMod = await import('@/application/vault/vault-keyword-search')
    const searchSpy = vi
      .spyOn(searchMod, 'searchVaultByOmniboxKeyword')
      .mockResolvedValue({ items: [stored], total: 1 })

    try {
      const paged = await handleListMemoryItems({ type: 'text_excerpt', limit: 10 })
      expect(paged.ok).toBe(true)
      if (paged.ok && 'items' in paged) {
        expect(paged.items[0]?.clues.embedding).toBeUndefined()
        expect(paged.items[0]?.clues.embeddingModel).toBeUndefined()
        expect(paged.items[0]?.clues.embeddingDim).toBeUndefined()
        expect(paged.items[0]?.payload).toMatchObject({
          selectedText: 'body with vector',
          sourceUrl: 'https://strip.example.com/a'
        })
      }

      const searched = await handleSearchVaultItems({
        query: 'body',
        limit: 10,
        offset: 0
      })
      expect(searched.ok).toBe(true)
      if (searched.ok && 'items' in searched) {
        expect(searched.items[0]?.clues.embedding).toBeUndefined()
        expect(searched.items[0]?.clues.embeddingModel).toBeUndefined()
        expect(searched.items[0]?.clues.embeddingDim).toBeUndefined()
      }

      // service 侧仍持有原向量（剥离只在 handler 出口）
      expect(stored.clues.embedding).toHaveLength(8)
      expect(stored.clues.embeddingModel).toBe('@cf/baai/bge-m3')
    } finally {
      listSpy.mockRestore()
      countSpy.mockRestore()
      searchSpy.mockRestore()
    }
  })

  it('handleListMemoryItems 分页查询抛错返回 MEMORY_OPERATION_FAILED', async () => {
    const listSpy = vi.spyOn(memoryItemService, 'list').mockRejectedValueOnce(new Error('idb boom'))
    const countSpy = vi.spyOn(memoryItemService, 'countActive').mockResolvedValueOnce(0)
    try {
      const failed = await handleListMemoryItems({ limit: 10 })
      expect(failed.ok).toBe(false)
      if (!failed.ok) {
        expect(failed.errorCode).toBe('MEMORY_OPERATION_FAILED')
      }
    } finally {
      listSpy.mockRestore()
      countSpy.mockRestore()
    }
  })

  it('handleListAutoExtractIndex：只返回 auto_extract 且有 sourceUrl 的最小条目', async () => {
    const entriesSpy = vi
      .spyOn(memoryItemService, 'listAutoExtractIndexEntries')
      .mockResolvedValue([
        { id: '11111111-1111-4111-8111-111111111111', sourceUrl: 'https://ae.example.com/a' }
      ])
    try {
      const response = await handleListAutoExtractIndex()
      expect(response.ok).toBe(true)
      if (!response.ok || !('entries' in response)) {
        return
      }
      expect(response.entries).toEqual([
        { id: '11111111-1111-4111-8111-111111111111', sourceUrl: 'https://ae.example.com/a' }
      ])
      expect(entriesSpy).toHaveBeenCalledOnce()
    } finally {
      entriesSpy.mockRestore()
    }
  })

  it('handleGetMemoryMediaUsage：成功返回 totalBytes 与 blobCount', async () => {
    const usageSpy = vi.spyOn(excerptMediaRepairService, 'getMemoryMediaUsage').mockResolvedValue({
      totalBytes: 4096,
      blobCount: 2,
      softQuotaBytes: 500 * 1024 * 1024,
      softQuotaWarnedAt: null,
      overSoftQuota: false
    })
    try {
      const response = await handleGetMemoryMediaUsage()
      expect(response.ok).toBe(true)
      if (!response.ok || !('totalBytes' in response) || !('blobCount' in response)) {
        return
      }
      expect(response.totalBytes).toBe(4096)
      expect(response.blobCount).toBe(2)
      expect(usageSpy).toHaveBeenCalledOnce()
    } finally {
      usageSpy.mockRestore()
    }
  })

  it('handleClearPagePreviewCache：成功返回 cleared', async () => {
    const clearSpy = vi
      .spyOn(excerptMediaRepairService, 'clearPagePreviewCacheForCurrentOwner')
      .mockResolvedValue({ cleared: 3 })
    try {
      const response = await handleClearPagePreviewCache()
      expect(response.ok).toBe(true)
      if (!response.ok || !('cleared' in response)) {
        return
      }
      expect(response.cleared).toBe(3)
      expect(clearSpy).toHaveBeenCalledOnce()
    } finally {
      clearSpy.mockRestore()
    }
  })
})
