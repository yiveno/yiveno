/**
 * sync-assets data-access：pull 超限、delete 覆盖、status 计数、盲 upsert。
 */

import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import * as syncMediaMod from './sync-media'
import {
  deleteAllSyncAssetsForOwner,
  getSyncAssetStatus,
  pullSyncAssets,
  upsertSyncAssets,
  type BookmarkNoteRow,
  type NoteEntryRow,
  type UserPreferenceRow
} from './sync-assets'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const PREF_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = '2026-12-16T00:00:00.000Z'
const OLDER = '2026-12-15T00:00:00.000Z'

function makePref(overrides: Partial<UserPreferenceRow> = {}): UserPreferenceRow {
  return {
    owner_id: OWNER,
    id: PREF_ID,
    text: 'prefer short',
    source: 'manual',
    source_label: null,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides
  }
}

function makeEntry(overrides: Partial<NoteEntryRow> = {}): NoteEntryRow {
  return {
    id: 'e0000000-0000-4000-8000-000000000001',
    owner_id: OWNER,
    anchor_kind: 'memory_item',
    memory_item_id: 'm0000000-0000-4000-8000-000000000001',
    url_key: null,
    url: null,
    body: 'note',
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    origin: 'manual',
    ...overrides
  }
}

function makeNote(index: number, overrides: Partial<BookmarkNoteRow> = {}): BookmarkNoteRow {
  const updatedAt = new Date(Date.UTC(2026, 11, 16, 0, 0, index)).toISOString()
  return {
    owner_id: OWNER,
    url_key: `https://example.com/${index}`,
    url: `https://example.com/${index}`,
    note: `note-${index}`,
    created_at: updatedAt,
    updated_at: updatedAt,
    deleted_at: null,
    ...overrides
  }
}

type MockState = {
  preferences: UserPreferenceRow[]
  notes: BookmarkNoteRow[]
  entries: NoteEntryRow[]
  upsertPrefCalls: number
  upsertNoteCalls: number
  upsertEntryCalls: number
  tableCalls: string[]
  failPrefCount?: boolean
  failNoteCount?: boolean
  failEntryCount?: boolean
}

function createAssetMockClient(state: MockState) {
  return {
    from(table: string) {
      state.tableCalls.push(table)
      let eqOwner: string | null = null
      let since: string | undefined
      let head = false
      let wantCount = false
      let deleting = false
      let from = 0
      let to = 0
      let ranged = false
      let isNullDeleted = false
      let orderAscUpdated = false
      let inUrlKeys: string[] | null = null
      let inIds: string[] | null = null

      const builder = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact') wantCount = true
          if (opts?.head === true) head = true
          return builder
        },
        eq(col: string, val: string) {
          if (col === 'owner_id') eqOwner = val
          return builder
        },
        in(col: string, vals: string[]) {
          if (col === 'url_key') inUrlKeys = vals
          if (col === 'id') inIds = vals
          return builder
        },
        gt(col: string, val: string) {
          if (col === 'updated_at') since = val
          return builder
        },
        is(col: string, val: null) {
          if (col === 'deleted_at' && val === null) isNullDeleted = true
          return builder
        },
        order(col: string, opts?: { ascending?: boolean }) {
          if (col === 'updated_at') orderAscUpdated = opts?.ascending === true
          return builder
        },
        limit(_n: number) {
          return builder
        },
        range(f: number, t: number) {
          from = f
          to = t
          ranged = true
          return builder
        },
        async maybeSingle() {
          return await new Promise<{
            data: unknown
            count: number | null
            error: { message: string } | null
          }>(resolve => {
            builder.then(resolve)
          })
        },
        upsert(rows: unknown) {
          if (table === 'user_preferences') {
            state.upsertPrefCalls += 1
            const row = (Array.isArray(rows) ? rows[0] : rows) as UserPreferenceRow
            const idx = state.preferences.findIndex(r => r.owner_id === row.owner_id)
            if (idx >= 0) state.preferences[idx] = row
            else state.preferences.push(row)
            return Promise.resolve({ error: null })
          }
          if (table === 'bookmark_notes') {
            state.upsertNoteCalls += 1
            const list = (Array.isArray(rows) ? rows : [rows]) as BookmarkNoteRow[]
            for (const row of list) {
              const idx = state.notes.findIndex(
                r => r.owner_id === row.owner_id && r.url_key === row.url_key
              )
              if (idx >= 0) state.notes[idx] = row
              else state.notes.push(row)
            }
            return Promise.resolve({ error: null })
          }
          if (table === 'user_note_entries') {
            state.upsertEntryCalls += 1
            const list = (Array.isArray(rows) ? rows : [rows]) as NoteEntryRow[]
            for (const row of list) {
              const idx = state.entries.findIndex(r => r.id === row.id)
              if (idx >= 0) state.entries[idx] = row
              else state.entries.push(row)
            }
            return Promise.resolve({ error: null })
          }
          return Promise.resolve({ error: { message: 'unexpected_table' } })
        },
        delete() {
          deleting = true
          return builder
        },
        then(
          resolve: (value: {
            data: unknown
            count: number | null
            error: { message: string } | null
          }) => void
        ) {
          if (table === 'user_preferences') {
            if (state.failPrefCount && head && wantCount) {
              resolve({ data: null, count: null, error: { message: 'pref_count_fail' } })
              return
            }
            let rows = state.preferences.filter(r => !eqOwner || r.owner_id === eqOwner)
            if (isNullDeleted) rows = rows.filter(r => r.deleted_at == null)
            if (deleting) {
              state.preferences = state.preferences.filter(r => r.owner_id !== eqOwner)
              resolve({ data: null, count: null, error: null })
              return
            }
            if (head && wantCount) {
              resolve({ data: null, count: rows.length, error: null })
              return
            }
            const sorted = [...rows].sort((a, b) =>
              orderAscUpdated
                ? a.updated_at < b.updated_at
                  ? -1
                  : 1
                : a.updated_at < b.updated_at
                  ? 1
                  : -1
            )
            resolve({ data: sorted[0] ?? null, count: null, error: null })
            return
          }

          if (table === 'bookmark_notes') {
            if (state.failNoteCount && head && wantCount) {
              resolve({ data: null, count: null, error: { message: 'note_count_fail' } })
              return
            }
            let rows = state.notes.filter(r => !eqOwner || r.owner_id === eqOwner)
            if (inUrlKeys) rows = rows.filter(r => inUrlKeys!.includes(r.url_key))
            if (since) rows = rows.filter(r => r.updated_at > since!)
            if (isNullDeleted) rows = rows.filter(r => r.deleted_at == null)
            if (deleting) {
              state.notes = state.notes.filter(r => r.owner_id !== eqOwner)
              resolve({ data: null, count: null, error: null })
              return
            }
            if (head && wantCount) {
              resolve({ data: null, count: rows.length, error: null })
              return
            }
            const sorted = [...rows].sort((a, b) => {
              if (a.updated_at !== b.updated_at) {
                return a.updated_at < b.updated_at ? 1 : -1
              }
              return a.url_key < b.url_key ? 1 : -1
            })
            // in 查询 / pull 分页 → 数组；maybeSingle（无 range、无 in）→ 单行
            const asList = ranged || inUrlKeys != null
            resolve({
              data: asList ? (ranged ? sorted.slice(from, to + 1) : sorted) : (sorted[0] ?? null),
              count: null,
              error: null
            })
            return
          }

          if (table === 'user_note_entries') {
            if (state.failEntryCount && head && wantCount) {
              resolve({ data: null, count: null, error: { message: 'entry_count_fail' } })
              return
            }
            let rows = state.entries.filter(r => !eqOwner || r.owner_id === eqOwner)
            if (inIds) rows = rows.filter(r => inIds!.includes(r.id))
            if (since) rows = rows.filter(r => r.updated_at > since!)
            if (isNullDeleted) rows = rows.filter(r => r.deleted_at == null)
            if (deleting) {
              state.entries = state.entries.filter(r => r.owner_id !== eqOwner)
              resolve({ data: null, count: null, error: null })
              return
            }
            if (head && wantCount) {
              resolve({ data: null, count: rows.length, error: null })
              return
            }
            const sorted = [...rows].sort((a, b) => {
              if (a.updated_at !== b.updated_at) {
                return a.updated_at < b.updated_at ? 1 : -1
              }
              return a.id < b.id ? 1 : -1
            })
            const asList = ranged || inIds != null
            resolve({
              data: asList ? (ranged ? sorted.slice(from, to + 1) : sorted) : (sorted[0] ?? null),
              count: null,
              error: null
            })
            return
          }

          if (table === 'purged_tombstones') {
            resolve({ data: [], count: null, error: null })
            return
          }

          resolve({ data: null, count: null, error: { message: `unknown_table:${table}` } })
        }
      }
      return builder
    }
  }
}

const env = {} as Env

afterEach(() => {
  mock.restore()
})

describe('pullSyncAssets', () => {
  beforeEach(() => {
    // 各用例自行 spy
  })

  test('偏好不受 since 过滤；附注按 since 过滤；墓碑往返', async () => {
    const tombstonePref = makePref({ text: null, deleted_at: NOW, updated_at: OLDER })
    const tombstoneNote = makeNote(1, {
      note: null,
      deleted_at: NOW,
      updated_at: NOW
    })
    const oldNote = makeNote(0, { updated_at: OLDER })
    const state: MockState = {
      preferences: [tombstonePref],
      notes: [oldNote, tombstoneNote],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )

    const result = await pullSyncAssets(env, OWNER, 20000, { since: OLDER })
    expect(result.preference).toMatchObject({
      id: PREF_ID,
      text: null,
      deletedAt: NOW
    })
    expect(result.bookmarkNotes).toHaveLength(1)
    expect(result.bookmarkNotes[0]).toMatchObject({
      urlKey: 'https://example.com/1',
      note: null,
      deletedAt: NOW
    })
  })

  test('附注超上限 → asset_pull_limit_exceeded 不截断', async () => {
    const state: MockState = {
      preferences: [],
      notes: [makeNote(1), makeNote(2), makeNote(3)],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )

    await expect(pullSyncAssets(env, OWNER, 2)).rejects.toThrow('asset_pull_limit_exceeded')
  })
})

describe('upsertSyncAssets', () => {
  test('旧 updatedAt 偏好不覆云端新值', async () => {
    const state: MockState = {
      preferences: [makePref({ text: 'cloud-new', updated_at: NOW })],
      notes: [],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )

    const written = await upsertSyncAssets(env, {
      preference: {
        id: PREF_ID,
        ownerId: OWNER,
        text: 'local-old',
        source: 'manual',
        createdAt: OLDER,
        updatedAt: OLDER
      }
    })
    expect(written.writtenPreferences).toBe(0)
    expect(state.upsertPrefCalls).toBe(0)
    expect(state.preferences[0]?.text).toBe('cloud-new')
  })

  test('跨 owner 时间轴 id 拒绝覆写', async () => {
    const state: MockState = {
      preferences: [],
      notes: [],
      entries: [makeEntry({ owner_id: OWNER, body: 'victim' })],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )

    await expect(
      upsertSyncAssets(env, {
        noteEntries: [
          {
            id: 'e0000000-0000-4000-8000-000000000001',
            ownerId: OTHER,
            anchorKind: 'memory_item',
            memoryItemId: 'm0000000-0000-4000-8000-000000000001',
            urlKey: null,
            url: null,
            body: 'attacker',
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
            origin: 'manual'
          }
        ]
      })
    ).rejects.toThrow('asset_upsert_owner_mismatch')
    expect(state.upsertEntryCalls).toBe(0)
    expect(state.entries[0]?.body).toBe('victim')
  })

  test('盲 upsert 偏好与附注', async () => {
    const state: MockState = {
      preferences: [],
      notes: [],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )

    const written = await upsertSyncAssets(env, {
      preference: {
        id: PREF_ID,
        ownerId: OWNER,
        text: 'hello',
        source: 'manual',
        createdAt: NOW,
        updatedAt: NOW
      },
      bookmarkNotes: [
        {
          ownerId: OWNER,
          urlKey: 'https://example.com/1',
          url: 'https://example.com/1',
          note: 'n1',
          createdAt: NOW,
          updatedAt: NOW
        }
      ]
    })
    expect(written).toEqual({
      writtenPreferences: 1,
      writtenBookmarkNotes: 1,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    expect(state.upsertPrefCalls).toBe(1)
    expect(state.upsertNoteCalls).toBe(1)
  })
})

const DEFAULT_MEDIA_STATUS = {
  mediaUsedBytes: 0,
  mediaQuotaBytes: 2 * 1024 * 1024 * 1024,
  mediaBlobCount: 0
} as const

describe('getSyncAssetStatus', () => {
  test('空表返回真实 0', async () => {
    const state: MockState = {
      preferences: [],
      notes: [],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )
    spyOn(syncMediaMod, 'getMediaAssetStatusFields').mockResolvedValue({ ...DEFAULT_MEDIA_STATUS })
    const status = await getSyncAssetStatus(env, OWNER)
    expect(status).toEqual({
      preferenceCount: 0,
      bookmarkNoteCount: 0,
      noteEntryCount: 0,
      latestAssetUpdatedAt: null,
      ...DEFAULT_MEDIA_STATUS
    })
  })

  test('查询失败抛 asset_status_failed', async () => {
    const state: MockState = {
      preferences: [],
      notes: [],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: [],
      failPrefCount: true
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )
    spyOn(syncMediaMod, 'getMediaAssetStatusFields').mockResolvedValue({ ...DEFAULT_MEDIA_STATUS })
    await expect(getSyncAssetStatus(env, OWNER)).rejects.toThrow('asset_status_failed')
  })

  test('latestAssetUpdatedAt 经 ISO 归一后取 Date.parse 最大值（禁字典序）', async () => {
    // pref: Z 且三位毫秒；note: +00:00 且无毫秒但墙钟更晚——字典序可能误判，Date.parse 应对
    const prefAt = '2026-12-16T12:00:00.000Z'
    const noteAtRaw = '2026-12-16T12:00:01+00:00'
    const state: MockState = {
      preferences: [makePref({ updated_at: prefAt })],
      notes: [makeNote(1, { updated_at: noteAtRaw })],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )
    spyOn(syncMediaMod, 'getMediaAssetStatusFields').mockResolvedValue({ ...DEFAULT_MEDIA_STATUS })
    const status = await getSyncAssetStatus(env, OWNER)
    expect(status.latestAssetUpdatedAt).toBe(new Date(noteAtRaw).toISOString())
    expect(Date.parse(status.latestAssetUpdatedAt!)).toBeGreaterThan(Date.parse(prefAt))
  })
})

describe('deleteAllSyncAssetsForOwner', () => {
  test('覆盖两表并返回计数', async () => {
    const state: MockState = {
      preferences: [makePref(), makePref({ owner_id: OTHER })],
      notes: [makeNote(1), makeNote(2), makeNote(3, { owner_id: OTHER })],
      entries: [],
      upsertPrefCalls: 0,
      upsertNoteCalls: 0,
      upsertEntryCalls: 0,
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createAssetMockClient(state) as never
    )
    const result = await deleteAllSyncAssetsForOwner(env, OWNER)
    expect(result).toEqual({
      deletedPreferences: 1,
      deletedBookmarkNotes: 2,
      deletedNoteEntries: 0
    })
    expect(state.preferences.every(r => r.owner_id !== OWNER)).toBe(true)
    expect(state.notes.every(r => r.owner_id !== OWNER)).toBe(true)
  })
})
