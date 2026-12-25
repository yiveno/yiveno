/**
 * 附注时间轴行为不变量（先红后绿）。
 * 覆盖：追加 / duplicate 不覆盖 / 迁移幂等与删除不复活 / 旧客户端合成 / 投影不回环。
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  appendNoteEntry,
  attachCaptureNote,
  deleteNoteEntry,
  ensureNoteEntriesBackfill,
  listAliveNoteEntriesForAnchor,
  refreshNoteProjectionForAnchor,
  remapCloudUnsafeNoteEntryIds,
  synthesizeFromLegacyProjection,
  updateNoteEntryBody
} from '@/application/memory/note-timeline-service'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { buildLegacyExcerptNoteEntryId } from '@/core/memory/note-entry'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  const local = {
    get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
      if (typeof keys === 'string') return { [keys]: store[keys] }
      if (Array.isArray(keys)) return Object.fromEntries(keys.map(key => [key, store[key]]))
      return { ...store, ...keys }
    }),
    set: vi.fn(async (items: StorageMap) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key]
    })
  }
  return { storage: { local }, store }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const OWNER = localProfile.localProfileId

describe('note-timeline-service', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    for (const database of await indexedDB.databases()) {
      if (database.name) indexedDB.deleteDatabase(database.name)
    }
  })

  it('空附注 / 纯空白不建节点；非空追加并投影 clues.note', async () => {
    const created = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'body text', pageTitle: '' },
      captureEntry: 'manual'
    })
    expect(
      await attachCaptureNote({ item: created.item, note: '   ', duplicate: false })
    ).toBeNull()
    expect(
      await listAliveNoteEntriesForAnchor({
        ownerId: OWNER,
        anchor: { kind: 'memory_item', memoryItemId: created.item.id }
      })
    ).toHaveLength(0)

    const entry = await attachCaptureNote({
      item: created.item,
      note: 'first insight',
      duplicate: false
    })
    expect(entry?.body).toBe('first insight')
    const reread = await memoryItemRepository.getById(created.item.id)
    expect(reread?.clues.note).toBe('first insight')
  })

  it('duplicate 追加新节点，不覆盖已有附注', async () => {
    const first = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'same excerpt', pageTitle: '' },
      captureEntry: 'manual'
    })
    await attachCaptureNote({ item: first.item, note: 'original', duplicate: false })

    const dup = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'same excerpt', pageTitle: '' },
      captureEntry: 'manual'
    })
    expect(dup.duplicate).toBe(true)
    await attachCaptureNote({ item: dup.item, note: 'second look', duplicate: true })

    const alive = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: dup.item.id }
    })
    expect(alive.map(e => e.body).sort()).toEqual(['original', 'second look'].sort())
    const projected = await memoryItemRepository.getById(dup.item.id)
    expect(projected?.clues.note).toBe('second look')
  })

  it('编辑只改 body/updatedAt，不改 createdAt 时间位置；删除单条写墓碑', async () => {
    const created = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'x', pageTitle: '' },
      captureEntry: 'manual'
    })
    const a = await appendNoteEntry({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id },
      body: 'old',
      origin: 'user_detail',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
    const b = await appendNoteEntry({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id },
      body: 'new',
      origin: 'user_detail',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z'
    })
    expect(a && b).toBeTruthy()
    const edited = await updateNoteEntryBody({
      ownerId: OWNER,
      id: a!.id,
      body: 'old edited'
    })
    expect(edited?.createdAt).toBe('2026-01-01T00:00:00.000Z')
    expect(edited?.body).toBe('old edited')

    const aliveBefore = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id }
    })
    expect(aliveBefore[0]?.id).toBe(b!.id)

    await deleteNoteEntry({ ownerId: OWNER, id: b!.id })
    const aliveAfter = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id }
    })
    expect(aliveAfter).toHaveLength(1)
    expect(aliveAfter[0]?.body).toBe('old edited')
    const projected = await memoryItemRepository.getById(created.item.id)
    expect(projected?.clues.note).toBe('old edited')
  })

  it('存量迁移幂等；用户删除迁移节点后旧投影不得复活', async () => {
    const created = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'legacy body', pageTitle: '' },
      captureEntry: 'manual'
    })
    await memoryItemRepository.updateNote(created.item.id, 'legacy note', created.item.updatedAt)

    const first = await ensureNoteEntriesBackfill([OWNER])
    expect(first.written).toBeGreaterThanOrEqual(1)
    const id = await buildLegacyExcerptNoteEntryId(OWNER, created.item.id)
    expect(await noteEntryRepository.getById(id)).toBeTruthy()

    const second = await ensureNoteEntriesBackfill([OWNER])
    expect(second.written).toBe(0)

    await deleteNoteEntry({ ownerId: OWNER, id })
    await refreshNoteProjectionForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id }
    })
    await ensureNoteEntriesBackfill([OWNER])
    const after = await noteEntryRepository.getById(id)
    expect(after?.deletedAt).toBeTruthy()
    const alive = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id }
    })
    expect(alive).toHaveLength(0)
  })

  it('旧 NUL id 在 meta done 后仍 remap；墓碑不复活；只剩新 id', async () => {
    const created = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'remap body', pageTitle: '' },
      captureEntry: 'manual'
    })
    const newId = await buildLegacyExcerptNoteEntryId(OWNER, created.item.id)
    const oldId = `${OWNER}\0ne_legacy_excerpt\0${created.item.id}`

    await noteEntryRepository.put({
      id: oldId,
      ownerId: OWNER,
      anchorKind: 'memory_item',
      memoryItemId: created.item.id,
      urlKey: null,
      url: null,
      body: 'legacy note',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      origin: 'legacy_excerpt_migration',
      backfillPendingPush: true
    })
    // 目标侧已有更新的墓碑 → remap 后不得复活
    await noteEntryRepository.put({
      id: newId,
      ownerId: OWNER,
      anchorKind: 'memory_item',
      memoryItemId: created.item.id,
      urlKey: null,
      url: null,
      body: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
      deletedAt: '2026-02-01T00:00:00.000Z',
      origin: 'legacy_excerpt_migration'
    })
    await noteEntryRepository.putBackfillMeta({
      ownerId: OWNER,
      excerptDone: true,
      bookmarkDone: true,
      updatedAt: '2026-02-01T00:00:00.000Z'
    })

    const result = await remapCloudUnsafeNoteEntryIds(OWNER)
    expect(result.remapped).toBeGreaterThanOrEqual(1)
    expect(await noteEntryRepository.getById(oldId)).toBeNull()
    const kept = await noteEntryRepository.getById(newId)
    expect(kept?.deletedAt).toBeTruthy()
    expect(kept?.body).toBeNull()
  })

  it('旧客户端改投影 → 合成新节点；清空只墓碑最新节点；重复 pull 不复制', async () => {
    const created = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'x', pageTitle: '' },
      captureEntry: 'manual'
    })
    await appendNoteEntry({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id },
      body: 'v1',
      origin: 'user_detail',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    })

    const synth1 = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id },
      legacyBody: 'v2 from old client',
      legacyUpdatedAt: '2026-02-01T00:00:00.000Z'
    })
    expect(synth1.action).toBe('appended')

    const synth2 = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id },
      legacyBody: 'v2 from old client',
      legacyUpdatedAt: '2026-02-01T00:00:00.000Z'
    })
    expect(synth2.action).toBe('noop')

    const alive = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id }
    })
    expect(alive).toHaveLength(2)

    const cleared = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id },
      legacyBody: null,
      legacyUpdatedAt: '2026-03-01T00:00:00.000Z',
      legacyNoteClearedAt: '2026-03-01T00:00:00.000Z'
    })
    expect(cleared.action).toBe('tombstoned_latest')
    const afterClear = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: created.item.id }
    })
    expect(afterClear).toHaveLength(1)
    expect(afterClear[0]?.body).toBe('v1')
  })

  it('P1-5：改标题不误判附注墓碑', async () => {
    const excerpt = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 't', pageTitle: '' },
      captureEntry: 'manual'
    })
    await appendNoteEntry({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      body: 'keep',
      origin: 'user_detail',
      createdAt: '2026-05-01T00:00:00.000Z',
      updatedAt: '2026-05-01T00:00:00.000Z'
    })
    await memoryItemRepository.updateTitle(excerpt.item.id, 'renamed')
    const item = await memoryItemRepository.getById(excerpt.item.id)
    const synth = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      legacyBody: null,
      legacyUpdatedAt: item!.updatedAt
    })
    expect(synth.action).toBe('noop')
  })

  it('摘录投影合成：新增 / 改写 / 清空 / 重复 pull 不复制；与书签互不干扰', async () => {
    const excerpt = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'excerpt synth', pageTitle: '' },
      captureEntry: 'manual'
    })
    // 旧客户端写入投影（条目 updatedAt 可信戳，非墙钟）
    await memoryItemRepository.updateNote(
      excerpt.item.id,
      'excerpt note v1',
      '2026-04-01T00:00:00.000Z'
    )
    const added = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      legacyBody: 'excerpt note v1',
      legacyUpdatedAt: '2026-04-01T00:00:00.000Z'
    })
    expect(added.action).toBe('appended')

    const rewritten = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      legacyBody: 'excerpt note v2',
      legacyUpdatedAt: '2026-04-02T00:00:00.000Z'
    })
    expect(rewritten.action).toBe('appended')

    const dup = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      legacyBody: 'excerpt note v2',
      legacyUpdatedAt: '2026-04-02T00:00:00.000Z'
    })
    expect(dup.action).toBe('noop')

    const alive = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id }
    })
    expect(alive).toHaveLength(2)

    const cleared = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      legacyBody: null,
      legacyUpdatedAt: '2026-04-03T00:00:00.000Z',
      legacyNoteClearedAt: '2026-04-03T00:00:00.000Z'
    })
    expect(cleared.action).toBe('tombstoned_latest')
    const after = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id }
    })
    expect(after).toHaveLength(1)
    expect(after[0]?.body).toBe('excerpt note v1')

    // 删除后同 synth id 不得复活
    const again = await synthesizeFromLegacyProjection({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: excerpt.item.id },
      legacyBody: 'excerpt note v2',
      legacyUpdatedAt: '2026-04-02T00:00:00.000Z'
    })
    expect(again.action).toBe('noop')
  })
})
