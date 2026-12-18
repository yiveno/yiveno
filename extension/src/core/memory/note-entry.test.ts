/**
 * NoteEntry 领域不变量：锚点形状、墓碑、确定性哈希 id、LWW、排序、旧 id 解析。
 */
import { describe, expect, it } from 'vitest'
import {
  NoteEntrySchema,
  NOTE_ENTRY_ID_MAX,
  buildLegacyBookmarkNoteEntryId,
  buildLegacyClientSynthNoteEntryId,
  buildLegacyExcerptNoteEntryId,
  compareNoteEntriesByCreatedAtDesc,
  isCloudUnsafeNoteEntryId,
  isNoteEntryAlive,
  isNoteEntryTombstone,
  isNulSeparatedLegacyNoteEntryId,
  parseNulSeparatedLegacyNoteEntryId,
  pickLatestAliveNoteEntry,
  pickNoteEntryLwwWinner,
  resolveRemappedNoteEntryId,
  type NoteEntry
} from '@/core/memory/note-entry'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'

function aliveExcerpt(overrides: Partial<NoteEntry> = {}): NoteEntry {
  return NoteEntrySchema.parse({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ownerId: OWNER,
    anchorKind: 'memory_item',
    memoryItemId: ITEM,
    urlKey: null,
    url: null,
    body: 'hello note',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    origin: 'user_detail',
    ...overrides
  })
}

describe('NoteEntrySchema', () => {
  it('memory_item 禁止带 urlKey/url；bookmark_url 禁止带 memoryItemId', () => {
    expect(() =>
      NoteEntrySchema.parse({
        ...aliveExcerpt(),
        urlKey: 'x'
      })
    ).toThrow()

    expect(() =>
      NoteEntrySchema.parse({
        id: 'x',
        ownerId: OWNER,
        anchorKind: 'bookmark_url',
        memoryItemId: ITEM,
        urlKey: 'https://a.test/',
        url: 'https://a.test/',
        body: 'n',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        deletedAt: null,
        origin: 'user_detail'
      })
    ).toThrow()
  })

  it('墓碑 body 必须 null；存活 body 非空', () => {
    const tomb = NoteEntrySchema.parse({
      ...aliveExcerpt({
        body: null,
        deletedAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z'
      })
    })
    expect(isNoteEntryTombstone(tomb)).toBe(true)
    expect(isNoteEntryAlive(tomb)).toBe(false)

    expect(() =>
      NoteEntrySchema.parse({
        ...aliveExcerpt(),
        body: null,
        deletedAt: null
      })
    ).toThrow()
  })
})

describe('确定性哈希迁移 id', () => {
  it('同输入重复调用得到同一 id；不含 NUL / 原文；长度远低于 512', async () => {
    const excerptId = await buildLegacyExcerptNoteEntryId(OWNER, ITEM)
    expect(excerptId).toBe(await buildLegacyExcerptNoteEntryId(OWNER, ITEM))
    expect(excerptId.startsWith('nle_')).toBe(true)
    expect(excerptId.length).toBeLessThanOrEqual(NOTE_ENTRY_ID_MAX)
    expect(excerptId.includes('\0')).toBe(false)
    expect(excerptId.includes(OWNER)).toBe(false)
    expect(excerptId.includes(ITEM)).toBe(false)

    const longUrl = `https://example.test/${'u'.repeat(4000)}`
    const bookmarkId = await buildLegacyBookmarkNoteEntryId(OWNER, longUrl)
    expect(bookmarkId).toBe(await buildLegacyBookmarkNoteEntryId(OWNER, longUrl))
    expect(bookmarkId.startsWith('nlb_')).toBe(true)
    expect(bookmarkId.length).toBeLessThanOrEqual(NOTE_ENTRY_ID_MAX)
    expect(bookmarkId.includes('\0')).toBe(false)
    expect(bookmarkId.includes(longUrl)).toBe(false)

    const longBody = `${'测'.repeat(10000)}\0special`
    const synth = {
      ownerId: OWNER,
      anchorKind: 'memory_item' as const,
      anchorKey: ITEM,
      legacyUpdatedAt: '2026-03-01T00:00:00.000Z',
      body: longBody
    }
    const synthId = await buildLegacyClientSynthNoteEntryId(synth)
    expect(synthId).toBe(await buildLegacyClientSynthNoteEntryId(synth))
    expect(synthId.startsWith('nls_')).toBe(true)
    expect(synthId.length).toBeLessThanOrEqual(NOTE_ENTRY_ID_MAX)
    expect(synthId.includes('\0')).toBe(false)
    expect(synthId.includes(longBody.slice(0, 20))).toBe(false)
  })

  it('不同字段边界不碰撞（JSON 数组编码）', async () => {
    const a = await buildLegacyClientSynthNoteEntryId({
      ownerId: OWNER,
      anchorKind: 'memory_item',
      anchorKey: 'ab',
      legacyUpdatedAt: 'c',
      body: 'd'
    })
    const b = await buildLegacyClientSynthNoteEntryId({
      ownerId: OWNER,
      anchorKind: 'memory_item',
      anchorKey: 'a',
      legacyUpdatedAt: 'bc',
      body: 'd'
    })
    expect(a).not.toBe(b)
  })

  it('三类确定性 id 均 ≤512 且无 NUL（Worker wire 同口径）', async () => {
    const excerptId = await buildLegacyExcerptNoteEntryId(OWNER, ITEM)
    const bookmarkId = await buildLegacyBookmarkNoteEntryId(
      OWNER,
      `https://a.test/${'x'.repeat(4000)}`
    )
    const synthId = await buildLegacyClientSynthNoteEntryId({
      ownerId: OWNER,
      anchorKind: 'memory_item',
      anchorKey: ITEM,
      legacyUpdatedAt: '2026-03-01T00:00:00.000Z',
      body: `${'y'.repeat(20000)}\0z`
    })
    for (const id of [excerptId, bookmarkId, synthId]) {
      expect(id.length).toBeLessThanOrEqual(NOTE_ENTRY_ID_MAX)
      expect(id.includes('\0')).toBe(false)
      expect(id.length).toBeLessThanOrEqual(512)
    }
  })

  it('识别旧 NUL id 并可 remap 到新哈希', async () => {
    const oldExcerpt = `${OWNER}\0ne_legacy_excerpt\0${ITEM}`
    expect(isNulSeparatedLegacyNoteEntryId(oldExcerpt)).toBe(true)
    expect(isCloudUnsafeNoteEntryId(oldExcerpt)).toBe(true)
    const parsed = parseNulSeparatedLegacyNoteEntryId(oldExcerpt)
    expect(parsed).toEqual({ kind: 'excerpt', ownerId: OWNER, memoryItemId: ITEM })

    const remapped = await resolveRemappedNoteEntryId({
      id: oldExcerpt,
      ownerId: OWNER,
      anchorKind: 'memory_item',
      memoryItemId: ITEM,
      urlKey: null,
      body: 'legacy',
      createdAt: '2026-01-01T00:00:00.000Z',
      origin: 'legacy_excerpt_migration'
    })
    expect(remapped).toBe(await buildLegacyExcerptNoteEntryId(OWNER, ITEM))
    expect(isCloudUnsafeNoteEntryId(remapped)).toBe(false)
  })
})

describe('LWW 与排序', () => {
  it('updatedAt 严格较新胜；相等 remote 胜', () => {
    const older = { updatedAt: '2026-01-01T00:00:00.000Z' }
    const newer = { updatedAt: '2026-01-02T00:00:00.000Z' }
    expect(pickNoteEntryLwwWinner(older, newer).localWins).toBe(false)
    expect(pickNoteEntryLwwWinner(newer, older).localWins).toBe(true)
    expect(pickNoteEntryLwwWinner(newer, { updatedAt: newer.updatedAt }).localWins).toBe(false)
  })

  it('createdAt 倒序；相同用 id 稳定次序；编辑不改 createdAt 位置', () => {
    const a = aliveExcerpt({
      id: 'a',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-05T00:00:00.000Z',
      body: 'newer created'
    })
    const b = aliveExcerpt({
      id: 'b',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      body: 'older created'
    })
    const c = aliveExcerpt({
      id: 'c',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-03T00:00:00.000Z',
      body: 'same created later id'
    })
    const sorted = [b, a, c].sort(compareNoteEntriesByCreatedAtDesc)
    expect(sorted.map(e => e.id)).toEqual(['c', 'a', 'b'])
    expect(pickLatestAliveNoteEntry([b, a, c])?.id).toBe('c')
  })
})
