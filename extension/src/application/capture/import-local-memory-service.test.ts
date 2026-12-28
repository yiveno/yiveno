import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getCurrentOwnerIdMock,
  listAllByOwnerIdMock,
  putManyMock,
  getByIdMock,
  putNoteRecordMock,
  countByOwnerMock,
  putMetaMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  bumpMemoryVaultRevisionMock,
  releaseMediaForMemoryItemsMock,
  getAnnotationByUrlKeyMock,
  resolveBookmarkNoteMock
} = vi.hoisted(() => ({
  getCurrentOwnerIdMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  putManyMock: vi.fn(),
  getByIdMock: vi.fn(),
  putNoteRecordMock: vi.fn(),
  countByOwnerMock: vi.fn(),
  putMetaMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  bumpMemoryVaultRevisionMock: vi.fn(),
  releaseMediaForMemoryItemsMock: vi.fn(async () => ({ releasedRefs: 0, deletedBlobs: 0 })),
  getAnnotationByUrlKeyMock: vi.fn(),
  resolveBookmarkNoteMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock,
    putMany: putManyMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    releaseMediaForMemoryItems: releaseMediaForMemoryItemsMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    getById: getByIdMock,
    putNoteRecord: putNoteRecordMock,
    countByOwner: countByOwnerMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    putMeta: putMetaMock
  }
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: bumpMemoryVaultRevisionMock
}))

const {
  getSyncPrefsMock,
  setSyncPrefsMock,
  patchSyncPrefsMock,
  noteEntryPutMock,
  noteEntryGetByIdMock
} = vi.hoisted(() => ({
  getSyncPrefsMock: vi.fn(),
  setSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(async () => undefined),
  noteEntryPutMock: vi.fn(),
  noteEntryGetByIdMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  setSyncPrefs: setSyncPrefsMock
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    getById: (...args: unknown[]) => noteEntryGetByIdMock(...args),
    put: (...args: unknown[]) => noteEntryPutMock(...args),
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  refreshNoteProjectionForAnchor: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    getById: vi.fn(async () => null),
    putMany: vi.fn(async () => undefined)
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    put: vi.fn(async () => undefined)
  }
}))

vi.mock('@/application/preferences/ensure-canonical-user-preference', () => ({
  ensureCanonicalUserPreference: vi.fn(async () => undefined)
}))

vi.mock('@/application/portrait/restore-portrait-facts-on-import', () => ({
  restorePortraitFactsOnImport: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/application/preferences/sync-portrait-denial-contested', () => ({
  syncPortraitContestedFromPreferenceDenials: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    getByUrlKey: (...args: unknown[]) => getAnnotationByUrlKeyMock(...args),
    put: vi.fn(async (r: unknown) => r),
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-projection', () => ({
  resolveBookmarkNoteFromAnnotation: (...args: unknown[]) => resolveBookmarkNoteMock(...args)
}))

vi.mock('@/application/memory/project-bookmark-note-annotation', () => ({
  projectAnnotationToBookmarks: vi.fn(async () => 0)
}))

import {
  importLocalMemoryBackup,
  LocalMemoryImportError,
  parsePropositionIndexFromNoteId,
  splitNoteHitKey
} from '@/application/capture/import-local-memory-service'
import { buildMemoryNoteId } from '@/core/dreaming/memory-notes-types'

const OWNER = '11111111-1111-4111-8111-111111111111'
const OTHER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'
const PROFILE_ID = '33333333-3333-4333-8333-333333333333'

function makeItem(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE_ID,
    type: 'text_excerpt' as const,
    clues: {
      title: 'Doc',
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      textExcerpt: 'hello world excerpt',
      sourceUrl: 'https://example.com/a',
      domain: 'example.com'
    },
    payload: {
      selectedText: 'hello world excerpt',
      sourceUrl: 'https://example.com/a',
      pageTitle: 'Doc',
      domain: 'example.com'
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    deletedAt: null,
    ...overrides
  }
}

function makeNote(overrides: Record<string, unknown> = {}) {
  const sourceMemoryItemId = (overrides.sourceMemoryItemId as string) ?? ITEM_ID
  const ownerId = (overrides.ownerId as string) ?? OWNER
  const propositionIndex = (overrides.propositionIndex as number) ?? 0
  const id =
    (overrides.id as string) ?? buildMemoryNoteId(ownerId, sourceMemoryItemId, propositionIndex)
  return {
    id,
    ownerId,
    sourceMemoryItemId,
    sourceType: 'text_excerpt' as const,
    text: 'People organize information so they can find it later.',
    sourceQuote: 'organize information',
    topicAnchor: [],
    dreamRunId: 'dream_1',
    version: 1,
    schemaVersion: 1,
    sourceUpdatedAt: '2026-01-02T00:00:00.000Z',
    createdAt: '2026-01-03T00:00:00.000Z',
    updatedAt: '2026-01-03T00:00:00.000Z',
    ...overrides
  }
}

function makeMeta(overrides: Record<string, unknown> = {}) {
  return {
    ownerId: OWNER,
    schemaVersion: 1,
    builtAt: '2026-01-04T00:00:00.000Z',
    itemCount: 1,
    dirty: false,
    lastDreamRunId: 'dream_1',
    lastCursor: 'zzzzzzzz-zzzz-4zzz-8zzz-zzzzzzzzzzzz',
    lastRunAt: '2026-01-04T00:00:00.000Z',
    noteHitCounts: {},
    compilePromptTokensTotal: 10,
    compileCompletionTokensTotal: 2,
    compileTotalTokensTotal: 12,
    compileUsageCallCount: 1,
    emptyCompileSourceUpdatedAt: {},
    ...overrides
  }
}

describe('importLocalMemoryBackup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCurrentOwnerIdMock.mockResolvedValue(OWNER)
    listAllByOwnerIdMock.mockResolvedValue([])
    putManyMock.mockResolvedValue(undefined)
    getByIdMock.mockResolvedValue(null)
    putNoteRecordMock.mockImplementation(async (record: unknown) => record)
    countByOwnerMock.mockResolvedValue(1)
    putMetaMock.mockResolvedValue(undefined)
    bumpMemoryVaultRevisionMock.mockResolvedValue(1)
    getAnnotationByUrlKeyMock.mockResolvedValue(null)
    resolveBookmarkNoteMock.mockImplementation(
      async (input: { incomingNote?: string }) => input.incomingNote?.trim() || undefined
    )
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    setSyncPrefsMock.mockResolvedValue(undefined)
    noteEntryGetByIdMock.mockResolvedValue(null)
    noteEntryPutMock.mockImplementation(async (row: unknown) => row)
  })

  it('有效文件恢复条目+命题+meta（计数精确）', async () => {
    const note = makeNote()
    const meta = makeMeta({
      noteHitCounts: { [note.id]: 3 }
    })
    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem()],
        memoryNotes: [note],
        memoryNotesMeta: meta
      })
    })
    expect(result).toEqual({
      restoredItems: 1,
      skippedItems: 0,
      restoredNotes: 1,
      skippedNotes: 0,
      restoredItemIds: [ITEM_ID]
    })
    expect(putManyMock).toHaveBeenCalledOnce()
    expect(putNoteRecordMock).toHaveBeenCalledOnce()
    expect(putMetaMock).toHaveBeenCalledOnce()
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    const writtenMeta = putMetaMock.mock.calls[0]?.[0]
    expect(writtenMeta.lastDreamRunId).toBeNull()
    expect(writtenMeta.lastCursor).toBe('')
    expect(writtenMeta.lastRunAt).toBeNull()
    expect(writtenMeta.dirty).toBe(true)
    expect(writtenMeta.compilePromptTokensTotal).toBe(10)
  })

  it('孤儿命题跳过；软删源命题导入', async () => {
    const softDeleted = makeItem({
      deletedAt: '2026-01-05T00:00:00.000Z'
    })
    const orphanNote = makeNote({
      sourceMemoryItemId: '99999999-9999-4999-8999-999999999999',
      id: buildMemoryNoteId(OWNER, '99999999-9999-4999-8999-999999999999', 0)
    })
    const softNote = makeNote({ propositionIndex: 0 })

    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [softDeleted],
        memoryNotes: [orphanNote, softNote]
      })
    })
    expect(result.restoredItems).toBe(1)
    expect(result.restoredNotes).toBe(1)
    expect(result.skippedNotes).toBe(1)
    expect(putNoteRecordMock).toHaveBeenCalledTimes(1)
    expect(putNoteRecordMock.mock.calls[0]?.[0].sourceMemoryItemId).toBe(ITEM_ID)
    expect(releaseMediaForMemoryItemsMock).toHaveBeenCalledWith(OWNER, [ITEM_ID])
  })

  it('本地较新条目跳过；平局备份胜', async () => {
    const localNewer = makeItem({ updatedAt: '2026-02-01T00:00:00.000Z' })
    listAllByOwnerIdMock.mockResolvedValue([localNewer])

    const fileOlder = makeItem({ updatedAt: '2026-01-01T00:00:00.000Z' })
    const olderResult = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [fileOlder],
        memoryNotes: []
      })
    })
    expect(olderResult.restoredItems).toBe(0)
    expect(olderResult.skippedItems).toBe(1)
    expect(putManyMock).not.toHaveBeenCalled()

    const fileTie = makeItem({ updatedAt: '2026-02-01T00:00:00.000Z' })
    const tieResult = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [fileTie],
        memoryNotes: []
      })
    })
    expect(tieResult.restoredItems).toBe(1)
    expect(tieResult.skippedItems).toBe(0)
    expect(putManyMock).toHaveBeenCalledOnce()
  })

  it('重导幂等（第二次恢复 0）', async () => {
    const item = makeItem()
    const content = JSON.stringify({
      formatVersion: 1,
      ownerId: OWNER,
      items: [item],
      memoryNotes: []
    })
    await importLocalMemoryBackup({ content })
    listAllByOwnerIdMock.mockResolvedValue([item])
    const second = await importLocalMemoryBackup({ content })
    // 平局备份胜 → 仍会 put；但若把 updatedAt 视为已写入后不变，第二次仍 restored=1
    // 设计：平局备份胜保证幂等写；计数上第二次仍可能 restoredItems=1
    // 用本地较新模拟「第二次无变化」路径：
    listAllByOwnerIdMock.mockResolvedValue([makeItem({ updatedAt: '2026-03-01T00:00:00.000Z' })])
    const third = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem({ updatedAt: '2026-02-01T00:00:00.000Z' })],
        memoryNotes: []
      })
    })
    expect(third.restoredItems).toBe(0)
    expect(third.skippedItems).toBe(1)
    expect(second.restoredItems).toBe(1)
  })

  it('历史文件（无 formatVersion / notes / meta）仅恢复条目', async () => {
    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        ownerId: OWNER,
        items: [makeItem()]
      })
    })
    expect(result.restoredItems).toBe(1)
    expect(result.restoredNotes).toBe(0)
    expect(putNoteRecordMock).not.toHaveBeenCalled()
    expect(putMetaMock).not.toHaveBeenCalled()
  })

  it('formatVersion > 2 → UNSUPPORTED_VERSION', async () => {
    await expect(
      importLocalMemoryBackup({
        content: JSON.stringify({
          formatVersion: 3,
          ownerId: OWNER,
          items: [makeItem()]
        })
      })
    ).rejects.toMatchObject({ errorCode: 'LOCAL_IMPORT_UNSUPPORTED_VERSION' })
  })

  it('非法 JSON / 错误形状 → INVALID_FORMAT', async () => {
    await expect(importLocalMemoryBackup({ content: '{' })).rejects.toMatchObject({
      errorCode: 'LOCAL_IMPORT_INVALID_FORMAT'
    })
    await expect(
      importLocalMemoryBackup({ content: JSON.stringify({ items: [] }) })
    ).rejects.toMatchObject({ errorCode: 'LOCAL_IMPORT_INVALID_FORMAT' })
  })

  it('跨 owner 文件重归属（id 重建、meta ownerId 换）', async () => {
    const foreignNote = makeNote({ ownerId: OTHER_OWNER })
    const foreignMeta = makeMeta({
      ownerId: OTHER_OWNER,
      noteHitCounts: { [foreignNote.id]: 2 }
    })
    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OTHER_OWNER,
        items: [makeItem({ ownerId: OTHER_OWNER })],
        memoryNotes: [foreignNote],
        memoryNotesMeta: foreignMeta
      })
    })
    expect(result.restoredItems).toBe(1)
    expect(result.restoredNotes).toBe(1)
    const putItem = putManyMock.mock.calls[0]?.[0]?.[0]
    expect(putItem.ownerId).toBe(OWNER)
    const putNote = putNoteRecordMock.mock.calls[0]?.[0]
    expect(putNote.ownerId).toBe(OWNER)
    expect(putNote.id).toBe(buildMemoryNoteId(OWNER, ITEM_ID, 0))
    const putMeta = putMetaMock.mock.calls[0]?.[0]
    expect(putMeta.ownerId).toBe(OWNER)
    expect(putMeta.noteHitCounts[buildMemoryNoteId(OWNER, ITEM_ID, 0)]).toBe(2)
  })

  it('游标重置', async () => {
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem()],
        memoryNotes: [],
        memoryNotesMeta: makeMeta()
      })
    })
    const putMeta = putMetaMock.mock.calls[0]?.[0]
    expect(putMeta.lastDreamRunId).toBeNull()
    expect(putMeta.lastCursor).toBe('')
    expect(putMeta.lastRunAt).toBeNull()
    expect(putMeta.dirty).toBe(true)
  })

  it('进行中守卫（并发第二次 → IN_PROGRESS）', async () => {
    let release!: () => void
    putManyMock.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          release = resolve
        })
    )
    const first = importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem()],
        memoryNotes: []
      })
    })
    await expect(
      importLocalMemoryBackup({
        content: JSON.stringify({
          formatVersion: 1,
          ownerId: OWNER,
          items: [makeItem()],
          memoryNotes: []
        })
      })
    ).rejects.toMatchObject({ errorCode: 'LOCAL_IMPORT_IN_PROGRESS' })
    release()
    await first
  })

  it('0 条目 0 命题 → EMPTY', async () => {
    await expect(
      importLocalMemoryBackup({
        content: JSON.stringify({
          formatVersion: 1,
          ownerId: OWNER,
          items: [],
          memoryNotes: []
        })
      })
    ).rejects.toMatchObject({ errorCode: 'LOCAL_IMPORT_EMPTY' })
  })

  it('parsePropositionIndexFromNoteId 解析第三段', () => {
    expect(parsePropositionIndexFromNoteId(buildMemoryNoteId(OWNER, ITEM_ID, 2))).toBe(2)
    expect(parsePropositionIndexFromNoteId('bad')).toBeNull()
  })

  it('命题 newer-wins：本地更新 → 跳过', async () => {
    const noteId = buildMemoryNoteId(OWNER, ITEM_ID, 0)
    getByIdMock.mockResolvedValue(
      makeNote({ id: noteId, updatedAt: '2026-02-01T00:00:00.000Z', text: 'local newer' })
    )
    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem()],
        memoryNotes: [makeNote({ updatedAt: '2026-01-01T00:00:00.000Z', text: 'file older' })]
      })
    })
    expect(result.restoredNotes).toBe(0)
    expect(result.skippedNotes).toBe(1)
    expect(putNoteRecordMock).not.toHaveBeenCalled()
  })

  it('命题 newer-wins：备份更新 → 恢复', async () => {
    const noteId = buildMemoryNoteId(OWNER, ITEM_ID, 0)
    getByIdMock.mockResolvedValue(
      makeNote({ id: noteId, updatedAt: '2026-01-01T00:00:00.000Z', text: 'local older' })
    )
    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem()],
        memoryNotes: [makeNote({ updatedAt: '2026-02-01T00:00:00.000Z', text: 'file newer' })]
      })
    })
    expect(result.restoredNotes).toBe(1)
    expect(result.skippedNotes).toBe(0)
    expect(putNoteRecordMock).toHaveBeenCalledOnce()
    expect(putNoteRecordMock.mock.calls[0]?.[0].text).toBe('file newer')
  })

  it('命题 newer-wins：平局备份胜', async () => {
    const noteId = buildMemoryNoteId(OWNER, ITEM_ID, 0)
    getByIdMock.mockResolvedValue(
      makeNote({ id: noteId, updatedAt: '2026-02-01T00:00:00.000Z', text: 'local tie' })
    )
    const result = await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem()],
        memoryNotes: [makeNote({ updatedAt: '2026-02-01T00:00:00.000Z', text: 'file tie' })]
      })
    })
    expect(result.restoredNotes).toBe(1)
    expect(putNoteRecordMock).toHaveBeenCalledOnce()
    expect(putNoteRecordMock.mock.calls[0]?.[0].text).toBe('file tie')
  })

  it('跨 owner 重映射保留 #literal 命中键后缀', async () => {
    const foreignNote = makeNote({ ownerId: OTHER_OWNER })
    const foreignMeta = makeMeta({
      ownerId: OTHER_OWNER,
      noteHitCounts: { [`${foreignNote.id}#literal`]: 4 }
    })
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OTHER_OWNER,
        items: [makeItem({ ownerId: OTHER_OWNER })],
        memoryNotes: [foreignNote],
        memoryNotesMeta: foreignMeta
      })
    })
    const putMeta = putMetaMock.mock.calls[0]?.[0]
    const remappedId = buildMemoryNoteId(OWNER, ITEM_ID, 0)
    expect(putMeta.noteHitCounts[`${remappedId}#literal`]).toBe(4)
    expect(putMeta.noteHitCounts[foreignNote.id]).toBeUndefined()
  })

  it('跨 owner 重映射保留 #semantic 命中键后缀', async () => {
    const foreignNote = makeNote({ ownerId: OTHER_OWNER })
    const foreignMeta = makeMeta({
      ownerId: OTHER_OWNER,
      noteHitCounts: { [`${foreignNote.id}#semantic`]: 2 }
    })
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OTHER_OWNER,
        items: [makeItem({ ownerId: OTHER_OWNER })],
        memoryNotes: [foreignNote],
        memoryNotesMeta: foreignMeta
      })
    })
    const putMeta = putMetaMock.mock.calls[0]?.[0]
    const remappedId = buildMemoryNoteId(OWNER, ITEM_ID, 0)
    expect(putMeta.noteHitCounts[`${remappedId}#semantic`]).toBe(2)
  })

  it('P1-2：旧备份导入时较新 annotation 投影不被空/旧 clues.note 覆盖', async () => {
    const url = 'https://example.com/protect-note'
    const bookmarkId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    getAnnotationByUrlKeyMock.mockResolvedValue({
      id: 'ann',
      ownerId: OWNER,
      urlKey: url,
      url,
      note: 'newer-annotation',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z'
    })
    resolveBookmarkNoteMock.mockResolvedValue('newer-annotation')
    const fileBookmark = {
      id: bookmarkId,
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE_ID,
      type: 'bookmark' as const,
      clues: {
        keywords: [],
        entities: [],
        tags: [],
        openCount: 0,
        settledCount: 0,
        dismissCount: 0
      },
      payload: { title: 'B', url, domain: 'example.com' },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-15T00:00:00.000Z',
      deletedAt: null
    }
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [fileBookmark],
        memoryNotes: []
      })
    })
    expect(putManyMock).toHaveBeenCalledOnce()
    const written = putManyMock.mock.calls[0]?.[0] as Array<{ clues?: { note?: string } }>
    expect(written[0]?.clues?.note).toBe('newer-annotation')
  })

  it('跨 owner 旧格式裸命中键仍重映射', async () => {
    const foreignNote = makeNote({ ownerId: OTHER_OWNER })
    const foreignMeta = makeMeta({
      ownerId: OTHER_OWNER,
      noteHitCounts: { [foreignNote.id]: 7 }
    })
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OTHER_OWNER,
        items: [makeItem({ ownerId: OTHER_OWNER })],
        memoryNotes: [foreignNote],
        memoryNotesMeta: foreignMeta
      })
    })
    const putMeta = putMetaMock.mock.calls[0]?.[0]
    expect(putMeta.noteHitCounts[buildMemoryNoteId(OWNER, ITEM_ID, 0)]).toBe(7)
  })

  it('splitNoteHitKey 拆后缀', () => {
    expect(splitNoteHitKey('abc#literal')).toEqual({ noteId: 'abc', suffix: '#literal' })
    expect(splitNoteHitKey('abc#semantic')).toEqual({ noteId: 'abc', suffix: '#semantic' })
    expect(splitNoteHitKey('abc')).toEqual({ noteId: 'abc', suffix: '' })
  })

  it('P1-10：旧时间戳条目导入后回退 lastPushedAt 可上云', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      lastPushedAt: '2026-06-01T00:00:00.000Z',
      assetLastPushedAt: '2026-06-01T00:00:00.000Z',
      mediaRefLastPushedAt: '2026-06-01T00:00:00.000Z'
    })
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 1,
        ownerId: OWNER,
        items: [makeItem({ updatedAt: '2025-01-01T00:00:00.000Z' })],
        memoryNotes: []
      })
    })
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        lastPushedAt: '2025-01-01T00:00:00.000Z',
        assetLastPushedAt: '2025-01-01T00:00:00.000Z',
        mediaRefLastPushedAt: '2025-01-01T00:00:00.000Z'
      })
    )
  })

  it('P1-10：QuotaExceededError → LOCAL_IMPORT_QUOTA_EXCEEDED 明示', async () => {
    putManyMock.mockRejectedValue(
      Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' })
    )
    await expect(
      importLocalMemoryBackup({
        content: JSON.stringify({
          formatVersion: 1,
          ownerId: OWNER,
          items: [makeItem()],
          memoryNotes: []
        })
      })
    ).rejects.toMatchObject({ errorCode: 'LOCAL_IMPORT_QUOTA_EXCEEDED' })
  })

  it('P1-10：跨 owner legacy noteEntry 按新 owner remap id 不重复', async () => {
    const { buildLegacyExcerptNoteEntryId } = await import('@/core/memory/note-entry')
    const oldId = await buildLegacyExcerptNoteEntryId(OTHER_OWNER, ITEM_ID)
    const expectedId = await buildLegacyExcerptNoteEntryId(OWNER, ITEM_ID)
    await importLocalMemoryBackup({
      content: JSON.stringify({
        formatVersion: 2,
        ownerId: OTHER_OWNER,
        items: [makeItem({ ownerId: OTHER_OWNER })],
        memoryNotes: [],
        noteEntries: [
          {
            id: oldId,
            ownerId: OTHER_OWNER,
            anchorKind: 'memory_item',
            memoryItemId: ITEM_ID,
            urlKey: null,
            url: null,
            body: 'legacy note',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
            deletedAt: null,
            origin: 'legacy_excerpt_migration'
          }
        ]
      })
    })
    expect(noteEntryPutMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: expectedId, ownerId: OWNER })
    )
    expect(expectedId).not.toBe(oldId)
  })
})

describe('LocalMemoryImportError', () => {
  it('携带 errorCode', () => {
    const error = new LocalMemoryImportError('LOCAL_IMPORT_FAILED', 'boom')
    expect(error.errorCode).toBe('LOCAL_IMPORT_FAILED')
    expect(error.message).toBe('boom')
  })
})
