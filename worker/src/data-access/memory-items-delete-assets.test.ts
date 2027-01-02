/**
 * deleteAllCloudMemoryForOwner 扩面 asset（ADR-033 I1）；
 * replace / restore 不碰 asset 表（I3）。
 */

import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import * as r2Presign from '../services/media/r2-presign'
import * as syncMediaMod from './sync-media'
import {
  deleteAllCloudMemoryForOwner,
  replaceMemoryItems,
  restoreMemoryItemsFromLatestBackup,
  type MemoryItemRow
} from './memory-items'
import type { MemoryItem } from '../schemas/memory-item'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SOURCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeRow(index: number): MemoryItemRow {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
  const updatedAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index % 60)).toISOString()
  return {
    id,
    owner_id: OWNER,
    source_local_profile_id: SOURCE,
    type: 'text_excerpt',
    payload: {
      selectedText: `t-${index}`,
      pageTitle: `p-${index}`,
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      dismissCount: 0,
      settledCount: 0
    },
    created_at: updatedAt,
    updated_at: updatedAt,
    deleted_at: null,
    rev: 1
  }
}

function rowToItem(row: MemoryItemRow): MemoryItem {
  return {
    id: row.id,
    ownerId: row.owner_id,
    sourceLocalProfileId: row.source_local_profile_id,
    type: 'text_excerpt',
    payload: {
      selectedText: String(row.payload.selectedText ?? 't'),
      pageTitle: String(row.payload.pageTitle ?? 'p'),
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

type DeleteState = {
  memoryCount: number
  backupCount: number
  prefCount: number
  noteCount: number
  /** note entry 表计数（ADR-034） */
  entryCount: number
  mediaRefCount: number
  mediaBlobCount: number
  deleted: {
    memory: boolean
    backup: boolean
    pref: boolean
    note: boolean
    entry: boolean
    mediaRefs: boolean
    mediaBlobs: boolean
    mediaMeta: boolean
  }
  tableCalls: string[]
  r2DeleteCallOrder: number
  supabaseDeleteCallOrder: number
}

function createDeleteMock(state: DeleteState) {
  return {
    from(table: string) {
      state.tableCalls.push(table)
      let head = false
      let wantCount = false
      let deleting = false
      const builder = {
        select(_c: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact') wantCount = true
          if (opts?.head === true) head = true
          return builder
        },
        eq() {
          return builder
        },
        delete() {
          deleting = true
          return builder
        },
        then(resolve: (v: { data: null; count: number | null; error: null }) => void) {
          if (deleting) {
            if (table === 'memory_items') state.deleted.memory = true
            if (table === 'memory_sync_backups') state.deleted.backup = true
            if (table === 'user_preferences') state.deleted.pref = true
            if (table === 'bookmark_notes') state.deleted.note = true
            if (table === 'user_note_entries') state.deleted.entry = true
            if (table === 'user_media_refs') state.deleted.mediaRefs = true
            if (table === 'user_media_blobs') state.deleted.mediaBlobs = true
            if (table === 'user_media_storage_meta') state.deleted.mediaMeta = true
            state.supabaseDeleteCallOrder += 1
            resolve({ data: null, count: null, error: null })
            return
          }
          if (head && wantCount) {
            const count =
              table === 'memory_items'
                ? state.memoryCount
                : table === 'memory_sync_backups'
                  ? state.backupCount
                  : table === 'user_preferences'
                    ? state.prefCount
                    : table === 'bookmark_notes'
                      ? state.noteCount
                      : table === 'user_note_entries'
                        ? (state.entryCount ?? 0)
                        : table === 'user_media_refs'
                          ? state.mediaRefCount
                          : table === 'user_media_blobs'
                            ? state.mediaBlobCount
                            : 0
            resolve({ data: null, count, error: null })
            return
          }
          resolve({ data: null, count: null, error: null })
        }
      }
      return builder
    }
  }
}

type ReplaceState = {
  rows: MemoryItemRow[]
  backups: unknown[]
  tableCalls: string[]
}

function createReplaceMock(state: ReplaceState) {
  return {
    from(table: string) {
      state.tableCalls.push(table)
      if (
        table === 'user_preferences' ||
        table === 'bookmark_notes' ||
        table === 'user_note_entries'
      ) {
        throw new Error(`asset_table_touched:${table}`)
      }
      // 0101-26：replace/upsert 过防复活账本；非 asset 表
      if (table === 'purged_tombstones') {
        return {
          select() {
            return {
              eq() {
                return {
                  in() {
                    return Promise.resolve({ data: [], error: null })
                  }
                }
              }
            }
          },
          delete() {
            return {
              eq() {
                return {
                  in() {
                    return Promise.resolve({ error: null })
                  }
                }
              }
            }
          }
        }
      }
      if (table === 'memory_sync_backups') {
        return {
          insert(payload: unknown) {
            return {
              select() {
                return {
                  async single() {
                    state.backups.push(payload)
                    return { data: { id: 'backup-1' }, error: null }
                  }
                }
              }
            }
          },
          select() {
            const builder = {
              eq() {
                return builder
              },
              order() {
                return builder
              },
              limit() {
                return builder
              },
              async maybeSingle() {
                return { data: null, error: null }
              },
              then(resolve: (v: { data: unknown; error: null }) => void) {
                resolve({ data: [], error: null })
              }
            }
            return builder
          }
        }
      }

      let idsFilter: string[] | null = null
      let headCount = false
      let wantCount = false
      let selectMode: 'list' | 'verify' | 'delete' = 'list'
      const builder = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact') wantCount = true
          if (opts?.head === true) {
            headCount = true
            selectMode = 'verify'
          }
          return builder
        },
        eq() {
          return builder
        },
        in(_col: string, vals: string[]) {
          idsFilter = vals
          return builder
        },
        order() {
          return builder
        },
        range(from: number, to: number) {
          return {
            then(resolve: (v: { data: MemoryItemRow[] | null; error: null; count: null }) => void) {
              resolve({ data: state.rows.slice(from, to + 1), error: null, count: null })
            }
          }
        },
        upsert(rows: MemoryItemRow[]) {
          for (const row of rows) {
            const idx = state.rows.findIndex(r => r.id === row.id)
            if (idx >= 0) state.rows[idx] = row
            else state.rows.push(row)
          }
          return Promise.resolve({ error: null })
        },
        delete() {
          selectMode = 'delete'
          return builder
        },
        then(
          resolve: (v: { data: MemoryItemRow[] | null; count: number | null; error: null }) => void
        ) {
          if (selectMode === 'delete') {
            if (idsFilter) {
              state.rows = state.rows.filter(r => !idsFilter!.includes(r.id))
            } else {
              state.rows = []
            }
            resolve({ data: null, count: null, error: null })
            return
          }
          if (headCount && wantCount) {
            let filtered = state.rows
            if (idsFilter) filtered = filtered.filter(r => idsFilter!.includes(r.id))
            resolve({ data: null, count: filtered.length, error: null })
            return
          }
          resolve({ data: state.rows, count: state.rows.length, error: null })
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

describe('deleteAllCloudMemoryForOwner asset 扩面', () => {
  test('显式删 memory/backups/preferences/bookmark_notes 且计数正确', async () => {
    const state: DeleteState = {
      memoryCount: 3,
      backupCount: 1,
      prefCount: 1,
      noteCount: 4,
      entryCount: 0,
      mediaRefCount: 2,
      mediaBlobCount: 4,
      deleted: {
        memory: false,
        backup: false,
        pref: false,
        note: false,
        entry: false,
        mediaRefs: false,
        mediaBlobs: false,
        mediaMeta: false
      },
      tableCalls: [],
      r2DeleteCallOrder: 0,
      supabaseDeleteCallOrder: 0
    }
    spyOn(r2Presign, 'deleteAllMediaObjectsForOwner').mockImplementation(async () => {
      state.r2DeleteCallOrder = 1
      return 6
    })
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createDeleteMock(state) as never)

    const envWithR2 = {
      MEDIA_BUCKET: { list: async () => ({ objects: [], truncated: false }) }
    } as unknown as Env

    const result = await deleteAllCloudMemoryForOwner(envWithR2, OWNER)
    expect(result).toEqual({
      deletedItems: 3,
      deletedBackups: 1,
      deletedPreferences: 1,
      deletedBookmarkNotes: 4,
      deletedNoteEntries: 0,
      deletedMediaRefs: 2,
      deletedMediaBlobs: 4,
      deletedMediaR2Objects: 6
    })
    expect(state.deleted).toEqual({
      memory: true,
      backup: true,
      pref: true,
      note: true,
      entry: true,
      mediaRefs: true,
      mediaBlobs: true,
      mediaMeta: true
    })
    expect(state.r2DeleteCallOrder).toBe(1)
    expect(state.supabaseDeleteCallOrder).toBeGreaterThan(0)
    expect(state.tableCalls).toContain('user_preferences')
    expect(state.tableCalls).toContain('bookmark_notes')
    expect(state.tableCalls).toContain('user_note_entries')
    expect(state.tableCalls).toContain('user_media_refs')
    expect(state.tableCalls).toContain('user_media_blobs')
  })
})

describe('replace / restore 不碰 asset（I3）', () => {
  beforeEach(() => {
    spyOn(syncMediaMod, 'tombstoneMediaRefsForMemoryItems').mockResolvedValue(0)
  })

  test('replaceMemoryItems 零 asset 表调用', async () => {
    const state: ReplaceState = {
      rows: [makeRow(1)],
      backups: [],
      tableCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createReplaceMock(state) as never)

    await replaceMemoryItems(env, OWNER, [rowToItem(makeRow(1)), rowToItem(makeRow(2))], {
      allowDestructiveShrink: true
    })
    expect(
      state.tableCalls.every(
        t => t === 'memory_items' || t === 'memory_sync_backups' || t === 'purged_tombstones'
      )
    ).toBe(true)
    expect(state.tableCalls).not.toContain('user_preferences')
    expect(state.tableCalls).not.toContain('bookmark_notes')
    expect(state.tableCalls).not.toContain('user_note_entries')
  })

  test('restoreMemoryItemsFromLatestBackup 零 asset 表调用', async () => {
    const snapshot = [makeRow(1)]
    const state: ReplaceState = {
      rows: [makeRow(9)],
      backups: [],
      tableCalls: []
    }
    // restore 先读 backups meta，再读 snapshot，再 replace
    const client = {
      from(table: string) {
        state.tableCalls.push(table)
        if (
          table === 'user_preferences' ||
          table === 'bookmark_notes' ||
          table === 'user_note_entries'
        ) {
          throw new Error(`asset_table_touched:${table}`)
        }
        if (table === 'memory_sync_backups') {
          let mode: 'meta' | 'snap' | 'insert' = 'meta'
          return {
            select(cols: string) {
              mode = cols.includes('snapshot') ? 'snap' : 'meta'
              const builder = {
                eq() {
                  return builder
                },
                order() {
                  return builder
                },
                limit() {
                  return builder
                },
                async maybeSingle() {
                  if (mode === 'snap') {
                    return {
                      data: {
                        id: 'bak-1',
                        snapshot,
                        item_count: 1
                      },
                      error: null
                    }
                  }
                  return { data: null, error: null }
                },
                then(resolve: (v: { data: unknown; error: null }) => void) {
                  if (mode === 'meta') {
                    resolve({
                      data: [
                        { id: 'bak-1', item_count: 1, created_at: '2026-01-01T00:00:00.000Z' }
                      ],
                      error: null
                    })
                    return
                  }
                  resolve({ data: null, error: null })
                }
              }
              return builder
            },
            insert(payload: unknown) {
              state.backups.push(payload)
              return {
                select() {
                  return {
                    async single() {
                      return { data: { id: 'safety-1' }, error: null }
                    }
                  }
                }
              }
            }
          }
        }
        // memory_items → 复用 replace mock 行为
        return createReplaceMock(state).from(table)
      }
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(client as never)

    const result = await restoreMemoryItemsFromLatestBackup(env, OWNER)
    expect(result.restored).toBe(1)
    expect(state.tableCalls).not.toContain('user_preferences')
    expect(state.tableCalls).not.toContain('bookmark_notes')
    expect(state.tableCalls).not.toContain('user_note_entries')
  })
})
