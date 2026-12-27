/**
 * 画像批 D-b：导出 → 清空 → 回导入往返；墓碑抑制；争议往返。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getCurrentOwnerIdMock,
  listPrefsByOwnerMock,
  getPrefByIdMock,
  putPrefsManyMock,
  listFactsByOwnerMock,
  getFactByIdMock,
  putFactsManyMock,
  listTombsByOwnerMock,
  getTombByIdMock,
  putTombsManyMock,
  deleteTombByIdMock,
  ensureCanonicalMock
} = vi.hoisted(() => ({
  getCurrentOwnerIdMock: vi.fn(),
  listPrefsByOwnerMock: vi.fn(),
  getPrefByIdMock: vi.fn(),
  putPrefsManyMock: vi.fn(),
  listFactsByOwnerMock: vi.fn(),
  getFactByIdMock: vi.fn(),
  putFactsManyMock: vi.fn(),
  listTombsByOwnerMock: vi.fn(),
  getTombByIdMock: vi.fn(),
  putTombsManyMock: vi.fn(),
  deleteTombByIdMock: vi.fn(),
  ensureCanonicalMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: vi.fn(async () => []),
    putMany: vi.fn(async () => undefined)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    getById: vi.fn(async () => null),
    putNoteRecord: vi.fn(async (r: unknown) => r),
    countByOwner: vi.fn(async () => 0)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: { putMeta: vi.fn(async () => undefined) }
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

vi.mock('@/application/sync/rollback-sync-push-watermarks-after-import', () => ({
  rollbackSyncPushWatermarksAfterImport: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => 1)
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: listPrefsByOwnerMock,
    getById: getPrefByIdMock,
    putMany: putPrefsManyMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: listFactsByOwnerMock,
    getById: getFactByIdMock,
    putMany: putFactsManyMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    listByOwner: listTombsByOwnerMock,
    getById: getTombByIdMock,
    putMany: putTombsManyMock,
    deleteById: deleteTombByIdMock
  }
}))

vi.mock('@/application/preferences/ensure-canonical-user-preference', () => ({
  ensureCanonicalUserPreference: ensureCanonicalMock
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { importLocalMemoryBackup } from '@/application/capture/import-local-memory-service'
import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import { parseLocalMemoryBackup } from '@/core/memory/parse-local-memory-export'
import { buildPersonalizationExport } from '@/core/preferences/build-personalization-export'
import {
  buildPortraitFactId,
  PortraitFactRecordSchema,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'
import { extractPortraitDenialEvidence } from '@/core/portrait/portrait-user-write-contradiction'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'
import { restorePortraitFactsOnImport } from '@/application/portrait/restore-portrait-facts-on-import'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PREF_ID = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-06-01T00:00:00.000Z'
const NOW_MS = Date.parse(NOW)

function fact(
  partial: Pick<PortraitFactRecord, 'value' | 'state' | 'sources' | 'credibility'> &
    Partial<Pick<PortraitFactRecord, 'validTo' | 'validFrom' | 'learnedAt' | 'updatedAt'>>
): PortraitFactRecord {
  const id = buildPortraitFactId(OWNER, 'contentTerm', partial.value)
  return PortraitFactRecordSchema.parse({
    id,
    ownerId: OWNER,
    slot: 'contentTerm',
    inPortrait: partial.credibility >= 0.6 && partial.state !== 'contested',
    createdAt: NOW,
    updatedAt: partial.updatedAt ?? NOW,
    validFrom: partial.validFrom ?? NOW,
    validTo: partial.validTo ?? null,
    learnedAt: partial.learnedAt ?? NOW,
    lastDecayAt: null,
    ...partial
  })
}

function preference(text: string): UserPreferenceRecord {
  return {
    id: PREF_ID,
    ownerId: OWNER,
    kind: 'statement',
    text,
    source: 'manual',
    createdAt: NOW,
    updatedAt: NOW
  }
}

/** 内存清库模拟：回导入前 facts/tombs/prefs 空。 */
function mockClearedStore() {
  listPrefsByOwnerMock.mockResolvedValue([])
  getPrefByIdMock.mockResolvedValue(null)
  listFactsByOwnerMock.mockResolvedValue([])
  getFactByIdMock.mockResolvedValue(null)
  listTombsByOwnerMock.mockResolvedValue([])
  getTombByIdMock.mockResolvedValue(null)
  putPrefsManyMock.mockImplementation(async (rows: UserPreferenceRecord[]) => {
    listPrefsByOwnerMock.mockResolvedValue([...rows])
    return rows.length
  })
  putTombsManyMock.mockImplementation(async (rows: PortraitTombstoneRecord[]) => {
    const written = [...rows]
    listTombsByOwnerMock.mockResolvedValue(written)
    getTombByIdMock.mockImplementation(async (id: string) => written.find(t => t.id === id) ?? null)
    return rows.length
  })
  putFactsManyMock.mockImplementation(async (rows: PortraitFactRecord[]) => {
    const written = [...rows]
    listFactsByOwnerMock.mockResolvedValue(written)
    getFactByIdMock.mockImplementation(async (id: string) => written.find(f => f.id === id) ?? null)
    return rows.length
  })
  ensureCanonicalMock.mockImplementation(async () => {
    const rows = (await listPrefsByOwnerMock(OWNER)) as UserPreferenceRecord[]
    return rows[0] ?? null
  })
}

describe('画像批 D-b 回导入往返', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCurrentOwnerIdMock.mockResolvedValue(OWNER)
    deleteTombByIdMock.mockResolvedValue(true)
    mockClearedStore()
  })

  it('导出→清空→回导入：亲写、清单双时间、墓碑、否定证据一致', async () => {
    const pref = preference("I care about RAG.\nI don't like spam.")
    const rag = fact({
      value: 'RAG',
      state: 'verified',
      credibility: 0.8,
      sources: [{ type: 'manual', ref: `preference:${PREF_ID}`, score: 0.8, observedAt: NOW }],
      validFrom: '2026-01-15T00:00:00.000Z',
      learnedAt: '2026-01-20T00:00:00.000Z'
    })
    const spam = fact({
      value: 'spam',
      state: 'contested',
      credibility: 0.5,
      sources: [{ type: 'inference', ref: 'note:9', score: 0.5, observedAt: NOW }]
    })
    const tombstone: PortraitTombstoneRecord = {
      id: buildPortraitFactId(OWNER, 'contentTerm', 'old-theme'),
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'old-theme',
      preferenceTextVersion: 't1',
      themeInTextAtDelete: false,
      clearedFromText: false,
      deletedAt: NOW
    }

    const built = buildPersonalizationExport({
      preference: pref,
      facts: [rag, spam],
      tombstones: [tombstone],
      nowMs: NOW_MS
    })
    const envelope = buildLocalMemoryBackupEnvelope({
      ownerId: OWNER,
      items: [],
      preferences: [pref],
      portraitFacts: built.portraitFacts,
      portraitTombstones: built.portraitTombstones,
      portraitDenialEvidence: built.portraitDenialEvidence,
      exportedAt: NOW
    })

    const parsed = parseLocalMemoryBackup(JSON.stringify(envelope))
    expect(parsed.preferences).toHaveLength(1)
    expect(parsed.portraitFacts.length).toBeGreaterThanOrEqual(2)
    expect(parsed.portraitTombstones).toHaveLength(1)
    expect(parsed.portraitDenialEvidence.length).toBeGreaterThan(0)

    // 清空后回导入
    mockClearedStore()
    await importLocalMemoryBackup({ content: JSON.stringify(envelope) })

    expect(putPrefsManyMock).toHaveBeenCalled()
    expect(putTombsManyMock).toHaveBeenCalled()
    expect(putFactsManyMock).toHaveBeenCalled()

    const restoredPrefs = putPrefsManyMock.mock.calls[0]![0] as UserPreferenceRecord[]
    expect(restoredPrefs[0]?.text).toBe(pref.text)

    const restoredTombs = putTombsManyMock.mock.calls[0]![0] as PortraitTombstoneRecord[]
    expect(restoredTombs.some(t => t.value === 'old-theme')).toBe(true)

    const restoredFacts = putFactsManyMock.mock.calls.flatMap(c => c[0] as PortraitFactRecord[])
    const restoredRag = restoredFacts.find(f => f.value === 'RAG' || f.value === 'rag')
    expect(restoredRag?.validFrom).toBe('2026-01-15T00:00:00.000Z')
    expect(restoredRag?.learnedAt).toBe('2026-01-20T00:00:00.000Z')

    const denials = extractPortraitDenialEvidence(restoredPrefs[0]!.text)
    expect(denials.some(d => d.themeSurface.toLowerCase().includes('spam'))).toBe(true)
  })

  it('墓碑往返：抑制主题回导入不复活', async () => {
    const tombValue = 'deleted-topic'
    const tombstone: PortraitTombstoneRecord = {
      id: buildPortraitFactId(OWNER, 'contentTerm', tombValue),
      ownerId: OWNER,
      slot: 'contentTerm',
      value: tombValue,
      preferenceTextVersion: 't1',
      themeInTextAtDelete: false,
      clearedFromText: false,
      deletedAt: NOW
    }
    const zombie = fact({
      value: tombValue,
      state: 'unconfirmed',
      credibility: 0.4,
      sources: [{ type: 'inference', ref: 'note:1', score: 0.4, observedAt: NOW }]
    })

    // 先落墓碑到工作集（模拟导入顺序）
    listTombsByOwnerMock.mockResolvedValue([tombstone])
    getTombByIdMock.mockResolvedValue(tombstone)
    listFactsByOwnerMock.mockResolvedValue([])

    const result = await restorePortraitFactsOnImport({
      ownerId: OWNER,
      facts: [zombie],
      preferenceText: 'I like tea.',
      nowIso: NOW
    })
    expect(result.skipped).toBe(1)
    expect(result.restored).toBe(0)
    expect(putFactsManyMock).not.toHaveBeenCalled()
  })

  it('争议往返：亲写否定 → contested 落库', async () => {
    const spam = fact({
      value: 'spam',
      state: 'corroborated',
      credibility: 0.7,
      sources: [{ type: 'inference', ref: 'note:9', score: 0.7, observedAt: NOW }]
    })
    listFactsByOwnerMock.mockResolvedValue([])
    listTombsByOwnerMock.mockResolvedValue([])

    const result = await restorePortraitFactsOnImport({
      ownerId: OWNER,
      facts: [spam],
      preferenceText: "I don't like spam.",
      nowIso: NOW
    })
    expect(result.restored).toBe(1)
    expect(result.contested).toBeGreaterThanOrEqual(1)
    expect(putFactsManyMock).toHaveBeenCalled()
    const written = putFactsManyMock.mock.calls[0]![0] as PortraitFactRecord[]
    expect(written.some(f => f.state === 'contested')).toBe(true)
  })

  it('冲突亲写赢：本地 manual 不被文件 inference 覆盖', async () => {
    const local = fact({
      value: 'React',
      state: 'verified',
      credibility: 0.8,
      sources: [{ type: 'manual', ref: 'preference:1', score: 0.8, observedAt: NOW }],
      updatedAt: '2026-01-01T00:00:00.000Z'
    })
    const fileNewer = fact({
      value: 'React',
      state: 'unconfirmed',
      credibility: 0.4,
      sources: [{ type: 'inference', ref: 'note:2', score: 0.4, observedAt: NOW }],
      updatedAt: '2026-12-01T00:00:00.000Z'
    })
    listFactsByOwnerMock.mockResolvedValue([local])
    listTombsByOwnerMock.mockResolvedValue([])

    const result = await restorePortraitFactsOnImport({
      ownerId: OWNER,
      facts: [fileNewer],
      preferenceText: 'I care about React.',
      nowIso: NOW
    })
    expect(result.skipped).toBe(1)
    expect(putFactsManyMock).not.toHaveBeenCalled()
  })
})
