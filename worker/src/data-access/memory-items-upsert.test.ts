/**
 * upsertMemoryItems：updated_at 条件守卫——旧入站不覆云端新值。
 */

import { beforeEach, describe, expect, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import { upsertMemoryItems, type MemoryItemRow } from './memory-items'
import type { MemoryItem } from '../schemas/memory-item'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER_OWNER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SOURCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ID = '00000000-0000-4000-8000-000000000001'

function makeItem(updatedAt: string, selectedText: string, ownerId: string = OWNER): MemoryItem {
  return {
    id: ID,
    ownerId,
    sourceLocalProfileId: SOURCE,
    type: 'text_excerpt',
    payload: {
      selectedText,
      sourceUrl: 'https://example.com/p',
      pageTitle: 't',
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
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt
  }
}

function makeRow(updatedAt: string, selectedText: string): MemoryItemRow {
  return {
    id: ID,
    owner_id: OWNER,
    source_local_profile_id: SOURCE,
    type: 'text_excerpt',
    payload: {
      selectedText,
      sourceUrl: 'https://example.com/p',
      pageTitle: 't',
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
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: updatedAt,
    deleted_at: null,
    rev: 1
  }
}

type MockState = {
  rows: MemoryItemRow[]
  upsertCalls: number
}

function createUpsertMockClient(state: MockState) {
  return {
    from(table: string) {
      if (table === 'purged_tombstones') {
        return {
          select(_cols: string) {
            return {
              eq(_col: string, _val: string) {
                return {
                  in(_inCol: string, _vals: string[]) {
                    return Promise.resolve({ data: [], error: null })
                  }
                }
              }
            }
          },
          delete() {
            return {
              eq(_col: string, _val: string) {
                return {
                  in(_inCol: string, _vals: string[]) {
                    return Promise.resolve({ error: null })
                  }
                }
              }
            }
          }
        }
      }
      return {
        select(_cols: string) {
          return {
            in(col: string, vals: string[]) {
              const data =
                col === 'id'
                  ? state.rows
                      .filter(r => vals.includes(r.id))
                      .map(r => ({
                        id: r.id,
                        owner_id: r.owner_id,
                        updated_at: r.updated_at
                      }))
                  : []
              return Promise.resolve({ data, error: null })
            }
          }
        },
        upsert(rows: MemoryItemRow[]) {
          state.upsertCalls += 1
          for (const row of rows) {
            const idx = state.rows.findIndex(r => r.id === row.id)
            if (idx >= 0) state.rows[idx] = row
            else state.rows.push(row)
          }
          return Promise.resolve({ error: null })
        }
      }
    }
  }
}

const env = {} as Env

describe('upsertMemoryItems updated_at 守卫', () => {
  beforeEach(() => {
    // 各用例自行 spy
  })

  test('旧 updatedAt 入站不覆云端新值', async () => {
    const state: MockState = {
      rows: [makeRow('2026-06-02T00:00:00.000Z', 'cloud-newer')],
      upsertCalls: 0
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createUpsertMockClient(state) as never
    )

    const written = await upsertMemoryItems(env, [
      makeItem('2026-06-01T00:00:00.000Z', 'local-older')
    ])
    expect(written).toBe(0)
    expect(state.upsertCalls).toBe(0)
    expect(state.rows[0]?.payload).toMatchObject({ selectedText: 'cloud-newer' })
    expect(state.rows[0]?.updated_at).toBe('2026-06-02T00:00:00.000Z')
  })

  test('同刻或更新入站可覆写', async () => {
    const state: MockState = {
      rows: [makeRow('2026-06-01T00:00:00.000Z', 'cloud-old')],
      upsertCalls: 0
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createUpsertMockClient(state) as never
    )

    const written = await upsertMemoryItems(env, [
      makeItem('2026-06-02T00:00:00.000Z', 'local-newer')
    ])
    expect(written).toBe(1)
    expect(state.upsertCalls).toBe(1)
    expect(state.rows[0]?.payload).toMatchObject({ selectedText: 'local-newer' })
  })

  test('跨 owner 同 id 拒绝覆写', async () => {
    const state: MockState = {
      rows: [makeRow('2026-06-01T00:00:00.000Z', 'victim')],
      upsertCalls: 0
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createUpsertMockClient(state) as never
    )

    await expect(
      upsertMemoryItems(env, [makeItem('2026-06-02T00:00:00.000Z', 'attacker', OTHER_OWNER)])
    ).rejects.toThrow('memory_upsert_owner_mismatch')
    expect(state.upsertCalls).toBe(0)
    expect(state.rows[0]?.owner_id).toBe(OWNER)
  })
})
