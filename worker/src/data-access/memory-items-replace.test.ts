/**
 * replaceMemoryItems：非破坏顺序；第二批 upsert 失败时旧集完整保留。
 */

import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import * as syncMediaMod from './sync-media'
import { replaceMemoryItems, type MemoryItemRow } from './memory-items'
import type { MemoryItem } from '../schemas/memory-item'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

beforeEach(() => {
  spyOn(syncMediaMod, 'tombstoneMediaRefsForMemoryItems').mockResolvedValue(0)
})

afterEach(() => {
  jest.restoreAllMocks()
})
const SOURCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeRow(index: number): MemoryItemRow {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
  const updatedAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index % 60)).toISOString()
  return {
    id,
    owner_id: OWNER,
    source_local_profile_id: SOURCE,
    type: 'bookmark',
    payload: {
      title: `t-${index}`,
      url: `https://example.com/${index}`,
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
    type: 'bookmark',
    payload: {
      title: String(row.payload.title ?? `t`),
      url: String(row.payload.url ?? 'https://example.com/'),
      domain: String(row.payload.domain ?? 'example.com')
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
    updatedAt: row.updated_at,
    ...(row.deleted_at != null ? { deletedAt: row.deleted_at } : {})
  }
}

type MockState = {
  rows: MemoryItemRow[]
  backups: unknown[]
  upsertCalls: number
  /** 第几次 upsert（1-based）起失败；0 = 不失败 */
  failUpsertFromCall: number
  deleteCalls: Array<{ ids?: string[] }>
}

function createReplaceMockClient(state: MockState) {
  return {
    from(table: string) {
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
          }
        }
      }

      // memory_items
      let idsFilter: string[] | null = null
      let eqOwner = false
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
        eq(col: string, val: string) {
          if (col === 'owner_id' && val === OWNER) eqOwner = true
          return builder
        },
        in(col: string, vals: string[]) {
          if (col === 'id') idsFilter = vals
          return builder
        },
        order() {
          return builder
        },
        range(from: number, to: number) {
          return {
            then(resolve: (v: { data: MemoryItemRow[] | null; error: null; count: null }) => void) {
              const data = state.rows.slice(from, to + 1)
              resolve({ data, error: null, count: null })
            }
          }
        },
        upsert(rows: MemoryItemRow[]) {
          state.upsertCalls += 1
          if (state.failUpsertFromCall > 0 && state.upsertCalls >= state.failUpsertFromCall) {
            return Promise.resolve({ error: { message: 'injected_upsert_fail' } })
          }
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
          if (!eqOwner) {
            resolve({ data: null, count: 0, error: null })
            return
          }
          if (selectMode === 'delete') {
            if (idsFilter) {
              state.deleteCalls.push({ ids: idsFilter })
              state.rows = state.rows.filter(r => !idsFilter!.includes(r.id))
            } else {
              state.deleteCalls.push({})
              state.rows = []
            }
            resolve({ data: null, count: null, error: null })
            return
          }
          if (headCount && wantCount) {
            let filtered = state.rows
            if (idsFilter) {
              filtered = filtered.filter(r => idsFilter!.includes(r.id))
            }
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

describe('replaceMemoryItems 非破坏顺序', () => {
  beforeEach(() => {
    // 各用例自行 spy
  })

  test('第二批 upsert 失败 → 抛 memory_upsert_partial_failed 且旧集完整保留、未删旧行', async () => {
    const oldRows = [makeRow(1), makeRow(2), makeRow(3)]
    const state: MockState = {
      rows: [...oldRows],
      backups: [],
      upsertCalls: 0,
      failUpsertFromCall: 2,
      deleteCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createReplaceMockClient(state) as never
    )

    const incoming = [rowToItem(makeRow(10)), rowToItem(makeRow(11)), rowToItem(makeRow(12))]

    await expect(
      replaceMemoryItems(env, OWNER, incoming, {
        allowDestructiveShrink: true,
        upsertBatchSize: 1,
        upsertMaxRetries: 0,
        upsertSleep: async () => {}
      })
    ).rejects.toThrow('memory_upsert_partial_failed')

    // 第一批已写入 10；旧 1/2/3 仍在；未进入 delete
    expect(state.rows.map(r => r.id).sort()).toEqual(
      [makeRow(1).id, makeRow(2).id, makeRow(3).id, makeRow(10).id].sort()
    )
    expect(state.deleteCalls).toHaveLength(0)
    expect(state.upsertCalls).toBe(2)
  })

  test('成功路径：upsert 后删 stale，旧 id 不在新集则移除', async () => {
    const oldRows = [makeRow(1), makeRow(2)]
    const state: MockState = {
      rows: [...oldRows],
      backups: [],
      upsertCalls: 0,
      failUpsertFromCall: 0,
      deleteCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createReplaceMockClient(state) as never
    )

    const keep = rowToItem(makeRow(1))
    const neu = rowToItem(makeRow(9))
    const result = await replaceMemoryItems(env, OWNER, [keep, neu], {
      allowDestructiveShrink: true
    })
    expect(result.written).toBe(2)
    expect(state.rows.map(r => r.id).sort()).toEqual([makeRow(1).id, makeRow(9).id].sort())
    expect(state.deleteCalls.some(c => c.ids?.includes(makeRow(2).id))).toBe(true)
  })
})
