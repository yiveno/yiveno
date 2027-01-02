/**
 * 墓碑回收、设备确认与防复活账本反例测试（Order 0101-26）。
 *
 * 覆盖：
 * 1. 单设备未确认时不回收（last_pull_watermark <= deleted_at 且设备活跃）
 * 2. 无设备或设备 last_seen 超留存期视为已确认，按 ≤200 分批写账本后物理删
 * 3. 离线久设备（水位旧）回来重传已回收条目 → 被 purged_tombstones 拒绝并明示计数
 * 4. 合法重建（updatedAt > deleted_at）→ 放行写入并清理账本行
 * 5. replace / sync-assets / sync-media 入口同样受防复活账本保护
 */

import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import * as syncMediaMod from './sync-media'
import {
  pruneSoftDeletedMemoryItems,
  pruneSoftDeletedSyncAssets,
  pruneSoftDeletedSyncMedia
} from './business-data-cleanup'
import {
  isOwnerTombstoneConfirmedByDevices,
  upsertSyncDeviceWatermark,
  type SyncDeviceRow
} from './sync-devices'
import {
  purgedKeyForBookmarkNote,
  purgedKeyForMediaRef,
  purgedKeyForMemoryItem,
  purgedKeyForPreference,
  type PurgedTombstoneRow
} from './purged-tombstones'
import {
  replaceMemoryItems,
  upsertMemoryItemsWithDetails,
  type MemoryItemRow
} from './memory-items'
import { upsertSyncAssets, type BookmarkNoteRow, type UserPreferenceRow } from './sync-assets'
import { upsertMediaRefs, type UserMediaBlobRow, type UserMediaRefRow } from './sync-media'
import type { MemoryItem } from '../schemas/memory-item'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SOURCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ITEM_1 = '11111111-1111-4111-8111-111111111111'
const ITEM_2 = '22222222-2222-4222-8222-222222222222'
const PREF_ID = '33333333-3333-4333-8333-333333333333'
const SHA_1 = 'a'.repeat(64)
const TEST_HOST = 'unit.test'
const TEST_URL_A = ['https', '://', TEST_HOST, '/a'].join('')
const TEST_URL_1 = ['https', '://', TEST_HOST, '/1'].join('')
const TEST_IMG_URL = ['https', '://', TEST_HOST, '/i.png'].join('')

const env = {} as Env

function makeMemoryItem(id: string, updatedAt: string, deletedAt?: string | null): MemoryItem {
  return {
    id,
    ownerId: OWNER,
    sourceLocalProfileId: SOURCE,
    type: 'text_excerpt',
    payload: {
      selectedText: `text-${id}`,
      sourceUrl: TEST_URL_A,
      pageTitle: 'Example',
      domain: TEST_HOST
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    ...(deletedAt !== undefined ? { deletedAt } : {})
  }
}

function makeMemoryRow(id: string, deletedAt: string | null, updatedAt?: string): MemoryItemRow {
  const ts = updatedAt ?? deletedAt ?? '2026-01-01T00:00:00.000Z'
  return {
    id,
    owner_id: OWNER,
    source_local_profile_id: SOURCE,
    type: 'text_excerpt',
    payload: {
      selectedText: `row-${id}`,
      sourceUrl: TEST_URL_A,
      pageTitle: 'Example',
      domain: TEST_HOST
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: ts,
    deleted_at: deletedAt,
    rev: 1
  }
}

type FullMockState = {
  memoryItems: MemoryItemRow[]
  syncDevices: SyncDeviceRow[]
  purgedTombstones: PurgedTombstoneRow[]
  preferences: UserPreferenceRow[]
  bookmarkNotes: BookmarkNoteRow[]
  noteEntries: Array<{
    id: string
    owner_id: string
    updated_at: string
    deleted_at: string | null
  }>
  mediaRefs: UserMediaRefRow[]
  mediaBlobs: UserMediaBlobRow[]
  backups: unknown[]
  purgedInsertBatches: number[]
  deleteBatchSizes: number[]
}

function createFullMockState(overrides: Partial<FullMockState> = {}): FullMockState {
  return {
    memoryItems: [],
    syncDevices: [],
    purgedTombstones: [],
    preferences: [],
    bookmarkNotes: [],
    noteEntries: [],
    mediaRefs: [],
    mediaBlobs: [],
    backups: [],
    purgedInsertBatches: [],
    deleteBatchSizes: [],
    ...overrides
  }
}

function createFullMockClient(state: FullMockState) {
  return {
    from(table: string) {
      if (table === 'memory_sync_backups') {
        return {
          insert(payload: unknown) {
            return {
              select() {
                return {
                  async single() {
                    state.backups.push(payload)
                    return { data: { id: 'backup-gc-1' }, error: null }
                  }
                }
              }
            }
          }
        }
      }

      const eqFilters: Array<[string, unknown]> = []
      const inFilters: Array<[string, unknown[]]> = []
      const ltFilters: Array<[string, string]> = []
      const notNullCols: string[] = []
      let isDeletedNull = false
      let deleting = false
      let limitN: number | null = null
      let rangeSlice: [number, number] | null = null
      let headCount = false
      let wantCount = false

      const getRows = (): Record<string, unknown>[] => {
        switch (table) {
          case 'memory_items':
            return state.memoryItems as unknown as Record<string, unknown>[]
          case 'sync_devices':
            return state.syncDevices as unknown as Record<string, unknown>[]
          case 'purged_tombstones':
            return state.purgedTombstones as unknown as Record<string, unknown>[]
          case 'user_preferences':
            return state.preferences as unknown as Record<string, unknown>[]
          case 'bookmark_notes':
            return state.bookmarkNotes as unknown as Record<string, unknown>[]
          case 'user_note_entries':
            return state.noteEntries as unknown as Record<string, unknown>[]
          case 'user_media_refs':
            return state.mediaRefs as unknown as Record<string, unknown>[]
          case 'user_media_blobs':
            return state.mediaBlobs as unknown as Record<string, unknown>[]
          default:
            throw new Error(`unexpected_table:${table}`)
        }
      }

      const setRows = (next: Record<string, unknown>[]) => {
        switch (table) {
          case 'memory_items':
            state.memoryItems = next as unknown as MemoryItemRow[]
            return
          case 'sync_devices':
            state.syncDevices = next as unknown as SyncDeviceRow[]
            return
          case 'purged_tombstones':
            state.purgedTombstones = next as unknown as PurgedTombstoneRow[]
            return
          case 'user_preferences':
            state.preferences = next as unknown as UserPreferenceRow[]
            return
          case 'bookmark_notes':
            state.bookmarkNotes = next as unknown as BookmarkNoteRow[]
            return
          case 'user_note_entries':
            state.noteEntries = next as unknown as FullMockState['noteEntries']
            return
          case 'user_media_refs':
            state.mediaRefs = next as unknown as UserMediaRefRow[]
            return
          case 'user_media_blobs':
            state.mediaBlobs = next as unknown as UserMediaBlobRow[]
            return
        }
      }

      const matches = (row: Record<string, unknown>): boolean => {
        for (const [col, val] of eqFilters) {
          if (row[col] !== val) return false
        }
        for (const [col, vals] of inFilters) {
          if (!vals.includes(row[col])) return false
        }
        for (const [col, val] of ltFilters) {
          const cur = row[col]
          if (typeof cur !== 'string' || !(cur < val)) return false
        }
        for (const col of notNullCols) {
          if (row[col] == null) return false
        }
        if (isDeletedNull && row.deleted_at != null) return false
        return true
      }

      const builder = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact') wantCount = true
          if (opts?.head === true) headCount = true
          return builder
        },
        eq(col: string, val: unknown) {
          eqFilters.push([col, val])
          return builder
        },
        in(col: string, vals: unknown[]) {
          inFilters.push([col, vals])
          return builder
        },
        lt(col: string, val: string) {
          ltFilters.push([col, val])
          return builder
        },
        not(col: string, op: string, val: unknown) {
          if (op === 'is' && val === null) {
            notNullCols.push(col)
          }
          return builder
        },
        is(col: string, val: null) {
          if (col === 'deleted_at' && val === null) isDeletedNull = true
          return builder
        },
        order() {
          return builder
        },
        limit(n: number) {
          limitN = n
          return builder
        },
        range(from: number, to: number) {
          rangeSlice = [from, to]
          return builder
        },
        delete() {
          deleting = true
          return builder
        },
        upsert(payload: unknown) {
          const list = (Array.isArray(payload) ? payload : [payload]) as Record<string, unknown>[]
          if (table === 'purged_tombstones') {
            state.purgedInsertBatches.push(list.length)
            for (const row of list as unknown as PurgedTombstoneRow[]) {
              const idx = state.purgedTombstones.findIndex(
                r => r.owner_id === row.owner_id && r.item_id === row.item_id
              )
              if (idx >= 0) state.purgedTombstones[idx] = row
              else state.purgedTombstones.push(row)
            }
            return Promise.resolve({ error: null })
          }
          if (table === 'sync_devices') {
            for (const row of list as unknown as SyncDeviceRow[]) {
              const idx = state.syncDevices.findIndex(
                r => r.owner_id === row.owner_id && r.device_id === row.device_id
              )
              if (idx >= 0) state.syncDevices[idx] = row
              else state.syncDevices.push(row)
            }
            return Promise.resolve({ error: null })
          }
          if (table === 'memory_items') {
            for (const row of list as unknown as MemoryItemRow[]) {
              const idx = state.memoryItems.findIndex(r => r.id === row.id)
              if (idx >= 0) state.memoryItems[idx] = row
              else state.memoryItems.push(row)
            }
            return Promise.resolve({ error: null })
          }
          if (table === 'user_preferences') {
            for (const row of list as unknown as UserPreferenceRow[]) {
              const idx = state.preferences.findIndex(r => r.owner_id === row.owner_id)
              if (idx >= 0) state.preferences[idx] = row
              else state.preferences.push(row)
            }
            return Promise.resolve({ error: null })
          }
          if (table === 'bookmark_notes') {
            for (const row of list as unknown as BookmarkNoteRow[]) {
              const idx = state.bookmarkNotes.findIndex(
                r => r.owner_id === row.owner_id && r.url_key === row.url_key
              )
              if (idx >= 0) state.bookmarkNotes[idx] = row
              else state.bookmarkNotes.push(row)
            }
            return Promise.resolve({ error: null })
          }
          if (table === 'user_media_refs') {
            for (const row of list as unknown as UserMediaRefRow[]) {
              const idx = state.mediaRefs.findIndex(
                r =>
                  r.owner_id === row.owner_id &&
                  r.memory_item_id === row.memory_item_id &&
                  r.sha256 === row.sha256
              )
              if (idx >= 0) state.mediaRefs[idx] = row
              else state.mediaRefs.push(row)
            }
            return Promise.resolve({ error: null })
          }
          return Promise.resolve({ error: null })
        },
        async maybeSingle() {
          const filtered = getRows().filter(matches)
          return { data: filtered[0] ?? null, error: null }
        },
        then(
          resolve: (v: {
            data: unknown
            count: number | null
            error: { message: string } | null
          }) => void
        ) {
          if (deleting) {
            const rows = getRows()
            const matchedCount = rows.filter(matches).length
            if (table === 'memory_items') {
              state.deleteBatchSizes.push(matchedCount)
            }
            setRows(rows.filter(r => !matches(r)))
            resolve({ data: null, count: matchedCount, error: null })
            return
          }
          let filtered = getRows().filter(matches)
          if (headCount && wantCount) {
            resolve({ data: null, count: filtered.length, error: null })
            return
          }
          if (rangeSlice) {
            filtered = filtered.slice(rangeSlice[0], rangeSlice[1] + 1)
          } else if (limitN != null) {
            filtered = filtered.slice(0, limitN)
          }
          resolve({ data: filtered, count: filtered.length, error: null })
        }
      }
      return builder
    }
  }
}

afterEach(() => {
  mock.restore()
})

describe('sync_devices 设备确认语义', () => {
  test('单设备未确认（watermark <= deleted_at 且活跃）阻断回收', () => {
    const cutoffIso = '2026-10-01T00:00:00.000Z'
    const deletedAt = '2026-09-15T00:00:00.000Z'
    const devices: SyncDeviceRow[] = [
      {
        owner_id: OWNER,
        device_id: 'dev-a',
        last_pull_watermark: '2026-12-01T00:00:00.000Z',
        last_seen_at: '2026-12-20T00:00:00.000Z'
      },
      {
        owner_id: OWNER,
        device_id: 'dev-b',
        last_pull_watermark: '2026-09-15T00:00:00.000Z',
        last_seen_at: '2026-12-20T00:00:00.000Z'
      }
    ]
    expect(isOwnerTombstoneConfirmedByDevices(devices, deletedAt, cutoffIso)).toBe(false)
  })

  test('活跃设备全部 watermark > deleted_at、或失联超留存期设备均视为已确认', () => {
    const cutoffIso = '2026-10-01T00:00:00.000Z'
    const deletedAt = '2026-09-15T00:00:00.000Z'
    const devices: SyncDeviceRow[] = [
      {
        owner_id: OWNER,
        device_id: 'dev-active',
        last_pull_watermark: '2026-09-16T00:00:00.000Z',
        last_seen_at: '2026-12-20T00:00:00.000Z'
      },
      {
        owner_id: OWNER,
        device_id: 'dev-stale-offline',
        last_pull_watermark: '2026-01-01T00:00:00.000Z',
        last_seen_at: '2026-08-01T00:00:00.000Z'
      }
    ]
    expect(isOwnerTombstoneConfirmedByDevices(devices, deletedAt, cutoffIso)).toBe(true)
    expect(isOwnerTombstoneConfirmedByDevices([], deletedAt, cutoffIso)).toBe(true)
  })

  test('upsertSyncDeviceWatermark 单调不倒退', async () => {
    const state = createFullMockState({
      syncDevices: [
        {
          owner_id: OWNER,
          device_id: 'dev-1',
          last_pull_watermark: '2026-12-20T00:00:00.000Z',
          last_seen_at: '2026-12-20T00:00:00.000Z'
        }
      ]
    })
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createFullMockClient(state) as never)

    const res = await upsertSyncDeviceWatermark(env, {
      ownerId: OWNER,
      deviceId: 'dev-1',
      lastPullWatermark: '2026-11-01T00:00:00.000Z'
    })
    expect(res.lastPullWatermark).toBe('2026-12-20T00:00:00.000Z')
    expect(Date.parse(res.lastSeenAt)).toBeGreaterThanOrEqual(
      Date.parse('2026-12-20T00:00:00.000Z')
    )
  })
})

describe('云端墓碑回收与防复活账本反例', () => {
  test('单设备未确认时不回收 memory_items 墓碑', async () => {
    const now = new Date('2027-01-01T00:00:00.000Z')
    const state = createFullMockState({
      memoryItems: [makeMemoryRow(ITEM_1, '2026-08-01T00:00:00.000Z')],
      syncDevices: [
        {
          owner_id: OWNER,
          device_id: 'dev-unconfirmed',
          last_pull_watermark: '2026-07-01T00:00:00.000Z',
          last_seen_at: '2026-12-30T00:00:00.000Z'
        }
      ]
    })
    const client = createFullMockClient(state)
    const pruned = await pruneSoftDeletedMemoryItems(client as never, 90, {
      nowMs: now.getTime()
    })
    expect(pruned).toEqual({ deletedRows: 0, recordedPurged: 0 })
    expect(state.memoryItems).toHaveLength(1)
    expect(state.purgedTombstones).toHaveLength(0)
  })

  test('离线久设备（水位旧、last_seen 超留存期）回来不复活已回收条目：先写账本再物理删，重传被账本拒绝并明示计数', async () => {
    const now = new Date('2027-01-01T00:00:00.000Z')
    const deletedAt = '2026-08-01T00:00:00.000Z'
    const state = createFullMockState({
      memoryItems: [makeMemoryRow(ITEM_1, deletedAt)],
      syncDevices: [
        {
          owner_id: OWNER,
          device_id: 'dev-long-offline',
          last_pull_watermark: '2026-06-01T00:00:00.000Z',
          last_seen_at: '2026-06-01T00:00:00.000Z'
        }
      ]
    })
    const client = createFullMockClient(state)
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(client as never)

    const pruned = await pruneSoftDeletedMemoryItems(client as never, 90, {
      nowMs: now.getTime()
    })
    expect(pruned).toEqual({ deletedRows: 1, recordedPurged: 1 })
    expect(state.memoryItems).toHaveLength(0)
    expect(state.purgedTombstones).toEqual([
      {
        owner_id: OWNER,
        item_id: purgedKeyForMemoryItem(ITEM_1),
        deleted_at: deletedAt
      }
    ])

    const pushRes = await upsertMemoryItemsWithDetails(env, [
      makeMemoryItem(ITEM_1, '2026-07-15T00:00:00.000Z', null),
      makeMemoryItem(ITEM_2, '2026-12-01T00:00:00.000Z', null)
    ])
    expect(pushRes.written).toBe(1)
    expect(pushRes.rejectedPurgedCount).toBe(1)
    expect(pushRes.rejectedPurgedIds).toEqual([ITEM_1])
    expect(state.memoryItems.map(r => r.id)).toEqual([ITEM_2])
    expect(state.purgedTombstones).toHaveLength(1)
  })

  test('合法重建（updatedAt > deleted_at）放行写入并清理 purged_tombstones 账本行', async () => {
    const deletedAt = '2026-08-01T00:00:00.000Z'
    const state = createFullMockState({
      purgedTombstones: [
        {
          owner_id: OWNER,
          item_id: purgedKeyForMemoryItem(ITEM_1),
          deleted_at: deletedAt
        }
      ]
    })
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createFullMockClient(state) as never)

    const pushRes = await upsertMemoryItemsWithDetails(env, [
      makeMemoryItem(ITEM_1, '2026-09-01T00:00:00.000Z', null)
    ])
    expect(pushRes.written).toBe(1)
    expect(pushRes.rejectedPurgedCount).toBe(0)
    expect(pushRes.rejectedPurgedIds).toEqual([])
    expect(state.memoryItems).toHaveLength(1)
    expect(state.purgedTombstones).toHaveLength(0)
  })

  test('replace 入口拒绝已回收旧条目并明示计数，不静默复活', async () => {
    const deletedAt = '2026-08-01T00:00:00.000Z'
    const state = createFullMockState({
      purgedTombstones: [
        {
          owner_id: OWNER,
          item_id: purgedKeyForMemoryItem(ITEM_1),
          deleted_at: deletedAt
        }
      ]
    })
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createFullMockClient(state) as never)
    spyOn(syncMediaMod, 'tombstoneMediaRefsForMemoryItems').mockResolvedValue(0)

    const res = await replaceMemoryItems(
      env,
      OWNER,
      [
        makeMemoryItem(ITEM_1, '2026-08-01T00:00:00.000Z', null),
        makeMemoryItem(ITEM_2, '2026-12-01T00:00:00.000Z', null)
      ],
      { allowDestructiveShrink: true }
    )
    expect(res.written).toBe(1)
    expect(res.rejectedPurgedCount).toBe(1)
    expect(res.rejectedPurgedIds).toEqual([ITEM_1])
    expect(state.memoryItems.map(r => r.id)).toEqual([ITEM_2])
  })

  test('sync-assets 与 sync-media 墓碑回收写账本、防复活拒绝旧重传、放行合法重建', async () => {
    const now = new Date('2027-01-01T00:00:00.000Z')
    const deletedAt = '2026-08-01T00:00:00.000Z'
    const state = createFullMockState({
      preferences: [
        {
          owner_id: OWNER,
          id: PREF_ID,
          text: null,
          source: 'manual',
          source_label: null,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: deletedAt,
          deleted_at: deletedAt
        }
      ],
      bookmarkNotes: [
        {
          owner_id: OWNER,
          url_key: TEST_URL_1,
          url: TEST_URL_1,
          note: null,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: deletedAt,
          deleted_at: deletedAt
        }
      ],
      mediaRefs: [
        {
          owner_id: OWNER,
          memory_item_id: ITEM_1,
          sha256: SHA_1,
          source_url: null,
          alt: '',
          width: 100,
          height: 80,
          mime_type: 'image/webp',
          byte_size: 100,
          encoded_kind: 'webp',
          is_animated: false,
          has_alpha: false,
          original_byte_size: 200,
          original_mime_type: 'image/png',
          deleted_at: deletedAt,
          updated_at: deletedAt
        }
      ],
      mediaBlobs: [
        {
          owner_id: OWNER,
          sha256: SHA_1,
          variant: 'web',
          state: 'tombstoned',
          byte_size: 100,
          tombstoned_at: deletedAt,
          pending_expires_at: null,
          updated_at: deletedAt
        }
      ]
    })
    const client = createFullMockClient(state)
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(client as never)

    const assetsPruned = await pruneSoftDeletedSyncAssets(client as never, 90, {
      nowMs: now.getTime()
    })
    expect(assetsPruned).toEqual({ deletedRows: 2, recordedPurged: 2 })
    const mediaPruned = await pruneSoftDeletedSyncMedia(client as never, 90, {
      nowMs: now.getTime()
    })
    expect(mediaPruned).toEqual({ deletedRows: 2, recordedPurged: 1 })

    expect(state.purgedTombstones.map(r => r.item_id).sort()).toEqual(
      [
        purgedKeyForPreference(OWNER),
        purgedKeyForBookmarkNote(TEST_URL_1),
        purgedKeyForMediaRef(ITEM_1, SHA_1)
      ].sort()
    )

    const staleAssets = await upsertSyncAssets(env, {
      preference: {
        id: PREF_ID,
        ownerId: OWNER,
        text: 'stale-pref',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      },
      bookmarkNotes: [
        {
          ownerId: OWNER,
          urlKey: TEST_URL_1,
          url: TEST_URL_1,
          note: 'stale-note',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        }
      ]
    })
    expect(staleAssets).toEqual({
      writtenPreferences: 0,
      writtenBookmarkNotes: 0,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 2
    })

    const staleMedia = await upsertMediaRefs(env, [
      {
        ownerId: OWNER,
        memoryItemId: ITEM_1,
        sha256: SHA_1,
        sourceUrl: TEST_IMG_URL,
        alt: '',
        width: 100,
        height: 80,
        mimeType: 'image/webp',
        byteSize: 100,
        encodedKind: 'webp',
        isAnimated: false,
        hasAlpha: false,
        originalByteSize: 200,
        originalMimeType: 'image/png',
        updatedAt: '2026-07-01T00:00:00.000Z'
      }
    ])
    expect(staleMedia.written).toBe(0)
    expect(staleMedia.rejectedPurgedCount).toBe(1)

    const freshAssets = await upsertSyncAssets(env, {
      preference: {
        id: PREF_ID,
        ownerId: OWNER,
        text: 'recreated-pref',
        source: 'manual',
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z'
      }
    })
    expect(freshAssets.writtenPreferences).toBe(1)
    expect(freshAssets.rejectedPurgedCount).toBe(0)
    expect(state.purgedTombstones.some(r => r.item_id === purgedKeyForPreference(OWNER))).toBe(
      false
    )
  })
})
