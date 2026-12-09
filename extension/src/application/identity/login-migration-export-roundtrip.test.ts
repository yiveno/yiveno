/**
 * 登录迁移 Export → 统一信封 → parse → import 往返（单桶 + 多桶）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  listOwnerBucketSummariesMock,
  listAllByOwnerIdMock,
  countByOwnerMock,
  listByOwnerUpdatedMock,
  getMetaMock,
  getCurrentOwnerIdMock,
  putManyMock,
  getByIdMock,
  putNoteRecordMock,
  putMetaMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  bumpMemoryVaultRevisionMock,
  listPreferencesByOwnerMock,
  listPortraitFactsByOwnerMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  listOwnerBucketSummariesMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  countByOwnerMock: vi.fn(),
  listByOwnerUpdatedMock: vi.fn(),
  getMetaMock: vi.fn(),
  getCurrentOwnerIdMock: vi.fn(),
  putManyMock: vi.fn(),
  getByIdMock: vi.fn(),
  putNoteRecordMock: vi.fn(),
  putMetaMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  bumpMemoryVaultRevisionMock: vi.fn(),
  listPreferencesByOwnerMock: vi.fn(),
  listPortraitFactsByOwnerMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listOwnerBucketSummaries: listOwnerBucketSummariesMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    putMany: putManyMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    countByOwner: countByOwnerMock,
    listByOwnerUpdated: listByOwnerUpdatedMock,
    getById: getByIdMock,
    putNoteRecord: putNoteRecordMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    getMeta: getMetaMock,
    putMeta: putMetaMock
  }
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: vi.fn(async () => ({})),
  clearResidualProvenanceForOwners: vi.fn(),
  clearSignOutRemapMarker: vi.fn(),
  getSignOutRemapMarker: vi.fn(async () => null)
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: bumpMemoryVaultRevisionMock
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: listPreferencesByOwnerMock,
    getById: vi.fn(async () => null),
    put: vi.fn(async (row: unknown) => row),
    putMany: vi.fn(async (rows: unknown[]) => rows.length)
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: listPortraitFactsByOwnerMock,
    getById: vi.fn(async () => null),
    put: vi.fn(async (row: unknown) => row),
    putMany: vi.fn(async (rows: unknown[]) => rows.length)
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { exportLoginMigrationBackup } from '@/application/identity/login-migration'
import { importLocalMemoryBackup } from '@/application/capture/import-local-memory-service'
import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import { parseLocalMemoryBackup } from '@/core/memory/parse-local-memory-export'
import { buildMemoryNoteId } from '@/infrastructure/indexeddb/memory-notes-types'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'
const orphanId = '33333333-3333-4333-8333-333333333333'
const itemLocal = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const itemOrphan = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeItem(ownerId: string, id: string) {
  return {
    id,
    ownerId,
    sourceLocalProfileId: localProfileId,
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
    deletedAt: null
  }
}

function makeNote(ownerId: string, sourceMemoryItemId: string) {
  return {
    id: buildMemoryNoteId(ownerId, sourceMemoryItemId, 0),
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
    updatedAt: '2026-01-03T00:00:00.000Z'
  }
}

function makeMeta(ownerId: string, noteId: string, hits: number, prompt: number) {
  return {
    ownerId,
    schemaVersion: 1,
    builtAt: '2026-01-04T00:00:00.000Z',
    itemCount: 1,
    dirty: false,
    lastDreamRunId: 'dream_1',
    lastCursor: 'cursor-old',
    lastRunAt: '2026-01-04T00:00:00.000Z',
    noteHitCounts: { [noteId]: hits },
    compilePromptTokensTotal: prompt,
    compileCompletionTokensTotal: 1,
    compileTotalTokensTotal: prompt + 1,
    compileUsageCallCount: 1,
    emptyCompileSourceUpdatedAt: {}
  }
}

describe('login-migration Export 往返', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getCurrentOwnerIdMock.mockResolvedValue(accountId)
    listOwnerBucketSummariesMock.mockResolvedValue([])
    putManyMock.mockResolvedValue(undefined)
    getByIdMock.mockResolvedValue(null)
    putNoteRecordMock.mockImplementation(async (record: unknown) => record)
    putMetaMock.mockResolvedValue(undefined)
    bumpMemoryVaultRevisionMock.mockResolvedValue(1)
    listPreferencesByOwnerMock.mockResolvedValue([])
    listPortraitFactsByOwnerMock.mockResolvedValue([])
  })

  it('单桶：信封可 parse，import 恢复条目/命题/meta', async () => {
    const item = makeItem(localProfileId, itemLocal)
    const note = makeNote(localProfileId, itemLocal)
    const meta = makeMeta(localProfileId, note.id, 3, 10)

    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return [item]
      return []
    })
    countByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId ? 1 : 0
    )
    listByOwnerUpdatedMock.mockImplementation(async (input: { ownerId: string }) =>
      input.ownerId === localProfileId ? [note] : []
    )
    getMetaMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId ? meta : null
    )

    listPreferencesByOwnerMock.mockResolvedValue([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        ownerId: localProfileId,
        kind: 'statement',
        text: 'Topics\n- rag',
        source: 'imported',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }
    ])
    listPortraitFactsByOwnerMock.mockResolvedValue([
      {
        id: `${localProfileId}\0contentTerm\0rag`,
        ownerId: localProfileId,
        slot: 'contentTerm',
        value: 'rag',
        credibility: 0.7,
        state: 'corroborated',
        sources: [
          {
            type: 'imported',
            ref: 'preference:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            score: 0.7,
            observedAt: '2026-12-01T00:00:00.000Z'
          }
        ],
        inPortrait: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }
    ])

    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.preferences).toHaveLength(1)
    expect(payload.portraitFacts).toHaveLength(1)
    const envelope = buildLocalMemoryBackupEnvelope({
      ...payload,
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(envelope.formatVersion).toBe(2)
    expect(envelope.ownerId).toBe(localProfileId)
    expect(envelope.sourceOwnerIds).toBeUndefined()
    expect(envelope.preferences).toHaveLength(1)
    expect(envelope.portraitFacts).toHaveLength(1)

    const content = JSON.stringify(envelope)
    const parsed = parseLocalMemoryBackup(content)
    expect(parsed.formatVersion).toBe(2)
    expect(parsed.ownerId).toBe(localProfileId)
    expect(parsed.items).toHaveLength(1)
    expect(parsed.memoryNotes).toHaveLength(1)
    expect(parsed.memoryNotesMeta).toMatchObject({ ownerId: localProfileId })
    expect(parsed.preferences).toHaveLength(1)
    expect(parsed.portraitFacts).toHaveLength(1)

    // import 恢复 meta 时会再 countByOwner(当前 owner)
    countByOwnerMock.mockResolvedValue(1)

    const result = await importLocalMemoryBackup({ content })
    expect(result.restoredItems).toBe(1)
    expect(result.restoredNotes).toBe(1)
    expect(putManyMock).toHaveBeenCalled()
    expect(putNoteRecordMock).toHaveBeenCalled()
    expect(putMetaMock).toHaveBeenCalled()
    const putMeta = putMetaMock.mock.calls[0]![0] as {
      ownerId: string
      noteHitCounts: Record<string, number>
      lastCursor: string
      compilePromptTokensTotal: number
    }
    expect(putMeta.ownerId).toBe(accountId)
    expect(putMeta.lastCursor).toBe('')
    expect(putMeta.compilePromptTokensTotal).toBe(10)
    // 跨 owner 重归属后命中键映射到当前 account
    expect(Object.values(putMeta.noteHitCounts)).toContain(3)
  })

  it('多桶：信封含 sourceOwnerIds，import 恢复合并后的条目/命题/meta', async () => {
    const itemA = makeItem(localProfileId, itemLocal)
    const itemB = makeItem(orphanId, itemOrphan)
    const noteA = makeNote(localProfileId, itemLocal)
    const noteB = makeNote(orphanId, itemOrphan)
    const metaA = makeMeta(localProfileId, noteA.id, 2, 10)
    const metaB = makeMeta(orphanId, noteB.id, 5, 20)

    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return [itemA]
      if (ownerId === orphanId) return [itemB]
      return []
    })
    countByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId || ownerId === orphanId ? 1 : 0
    )
    listByOwnerUpdatedMock.mockImplementation(async (input: { ownerId: string }) => {
      if (input.ownerId === localProfileId) return [noteA]
      if (input.ownerId === orphanId) return [noteB]
      return []
    })
    getMetaMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return metaA
      if (ownerId === orphanId) return metaB
      return null
    })

    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.sourceOwnerIds).toEqual([localProfileId, orphanId])
    expect(payload.memoryNotesMeta).toMatchObject({
      ownerId: localProfileId,
      noteHitCounts: { [noteA.id]: 2, [noteB.id]: 5 },
      compilePromptTokensTotal: 30,
      lastCursor: ''
    })

    const envelope = buildLocalMemoryBackupEnvelope({
      ...payload,
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(envelope.formatVersion).toBe(2)
    expect(envelope.ownerId).toBe(localProfileId)
    expect(envelope.sourceOwnerIds).toEqual([localProfileId, orphanId])

    const content = JSON.stringify(envelope)
    const parsed = parseLocalMemoryBackup(content)
    expect(parsed.formatVersion).toBe(2)
    expect(parsed.items).toHaveLength(2)
    expect(parsed.memoryNotes).toHaveLength(2)

    countByOwnerMock.mockResolvedValue(2)
    const result = await importLocalMemoryBackup({ content })
    expect(result.restoredItems).toBe(2)
    expect(result.restoredNotes).toBe(2)
    expect(putMetaMock).toHaveBeenCalled()
    const putMeta = putMetaMock.mock.calls[0]![0] as {
      compilePromptTokensTotal: number
      compileUsageCallCount: number
      emptyCompileSourceUpdatedAt?: Record<string, string>
      lastDreamRunId: string | null
    }
    expect(putMeta.compilePromptTokensTotal).toBe(30)
    expect(putMeta.compileUsageCallCount).toBe(2)
    expect(putMeta.lastDreamRunId).toBeNull()
  })
})
