/**
 * upsertMemoryItems：≤200 分批、单批重试、部分失败语义。
 */

import { describe, expect, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import {
  MEMORY_UPSERT_BATCH_SIZE,
  MemoryUpsertPartialError,
  upsertMemoryItems,
  type MemoryItemRow
} from './memory-items'
import type { MemoryItem } from '../schemas/memory-item'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SOURCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeItem(index: number): MemoryItem {
  const suffix = String(index).padStart(12, '0')
  return {
    id: `00000000-0000-4000-8000-${suffix}`,
    ownerId: OWNER,
    sourceLocalProfileId: SOURCE,
    type: 'text_excerpt',
    payload: {
      selectedText: `t-${index}`,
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
    updatedAt: `2026-06-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`
  }
}

type MockState = {
  rows: MemoryItemRow[]
  selectInSizes: number[]
  upsertSizes: number[]
  /** 第 N 次 upsert 调用失败（1-based）；0=不失败 */
  failUpsertFromCall: number
  /** 读现有失败的调用（1-based select.in）；0=不失败 */
  failSelectFromCall: number
  selectCalls: number
  upsertCalls: number
  selectErrorMessage: string
  upsertErrorMessage: string
}

/** 空防复活账本（0101-26 upsert 前置查询；本套测不注入命中）。 */
function emptyPurgedTombstonesTable() {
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

function createBatchMockClient(state: MockState) {
  return {
    from(table: string) {
      if (table === 'purged_tombstones') {
        return emptyPurgedTombstonesTable()
      }
      return {
        select(_cols: string) {
          return {
            in(_col: string, vals: string[]) {
              state.selectCalls += 1
              state.selectInSizes.push(vals.length)
              if (state.failSelectFromCall > 0 && state.selectCalls >= state.failSelectFromCall) {
                return Promise.resolve({
                  data: null,
                  error: { message: state.selectErrorMessage }
                })
              }
              const data = state.rows
                .filter(r => vals.includes(r.id))
                .map(r => ({
                  id: r.id,
                  owner_id: r.owner_id,
                  updated_at: r.updated_at
                }))
              return Promise.resolve({ data, error: null })
            }
          }
        },
        upsert(rows: MemoryItemRow[]) {
          state.upsertCalls += 1
          state.upsertSizes.push(rows.length)
          if (state.failUpsertFromCall > 0 && state.upsertCalls >= state.failUpsertFromCall) {
            return Promise.resolve({ error: { message: state.upsertErrorMessage } })
          }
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

describe('upsertMemoryItems 分批与部分失败', () => {
  test('默认批大小 = 200', () => {
    expect(MEMORY_UPSERT_BATCH_SIZE).toBe(200)
  })

  test('867 条 → 5 批顺序；每批 select.in / upsert ≤200', async () => {
    const state: MockState = {
      rows: [],
      selectInSizes: [],
      upsertSizes: [],
      failUpsertFromCall: 0,
      failSelectFromCall: 0,
      selectCalls: 0,
      upsertCalls: 0,
      selectErrorMessage: 'boom',
      upsertErrorMessage: 'boom'
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createBatchMockClient(state) as never
    )

    const items = Array.from({ length: 867 }, (_, i) => makeItem(i + 1))
    const written = await upsertMemoryItems(env, items, { maxRetries: 0, sleep: async () => {} })

    expect(written).toBe(867)
    expect(state.selectInSizes).toEqual([200, 200, 200, 200, 67])
    expect(state.upsertSizes).toEqual([200, 200, 200, 200, 67])
    expect(state.selectCalls).toBe(5)
    expect(state.upsertCalls).toBe(5)
  })

  test('单批失败 → MemoryUpsertPartialError；成功批已落库；confirmedCount 明示', async () => {
    const state: MockState = {
      rows: [],
      selectInSizes: [],
      upsertSizes: [],
      failUpsertFromCall: 3,
      failSelectFromCall: 0,
      selectCalls: 0,
      upsertCalls: 0,
      selectErrorMessage: 'boom',
      upsertErrorMessage: 'upsert_batch_boom'
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createBatchMockClient(state) as never
    )

    const items = Array.from({ length: 5 }, (_, i) => makeItem(i + 1))
    let caught: unknown
    try {
      await upsertMemoryItems(env, items, {
        batchSize: 2,
        maxRetries: 0,
        sleep: async () => {}
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(MemoryUpsertPartialError)
    const partial = caught as MemoryUpsertPartialError
    expect(partial.message).toBe('memory_upsert_partial_failed')
    expect(partial.confirmedCount).toBe(4)
    expect(partial.written).toBe(4)
    expect(partial.failedCount).toBe(1)
    expect(partial.failedOffset).toBe(4)
    expect(partial.requested).toBe(5)
    expect(state.rows).toHaveLength(4)
    expect(state.rows.map(r => r.id).sort()).toEqual(
      [makeItem(1).id, makeItem(2).id, makeItem(3).id, makeItem(4).id].sort()
    )
  })

  test('首批即失败 → memory_upsert_failed（无 confirmed 前缀）', async () => {
    const state: MockState = {
      rows: [],
      selectInSizes: [],
      upsertSizes: [],
      failUpsertFromCall: 1,
      failSelectFromCall: 0,
      selectCalls: 0,
      upsertCalls: 0,
      selectErrorMessage: 'boom',
      upsertErrorMessage: 'first_batch_boom'
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(
      createBatchMockClient(state) as never
    )

    await expect(
      upsertMemoryItems(env, [makeItem(1), makeItem(2)], {
        batchSize: 2,
        maxRetries: 0,
        sleep: async () => {}
      })
    ).rejects.toThrow('memory_upsert_failed')
    expect(state.rows).toHaveLength(0)
  })

  test('瞬时失败只重试该批；不整批重打已成功批', async () => {
    const state: MockState = {
      rows: [],
      selectInSizes: [],
      upsertSizes: [],
      failUpsertFromCall: 2,
      failSelectFromCall: 0,
      selectCalls: 0,
      upsertCalls: 0,
      selectErrorMessage: 'boom',
      upsertErrorMessage: 'transient'
    }

    // 第 2 次 upsert 失败一次后，后续调用成功：把 fail 门限抬高
    let upsertN = 0
    const base = createBatchMockClient(state)
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue({
      from(table: string) {
        if (table === 'purged_tombstones') {
          return emptyPurgedTombstonesTable()
        }
        const builder = base.from(table)
        return {
          select: builder.select.bind(builder),
          upsert(rows: MemoryItemRow[]) {
            upsertN += 1
            state.upsertCalls += 1
            state.upsertSizes.push(rows.length)
            if (upsertN === 2) {
              return Promise.resolve({ error: { message: 'transient' } })
            }
            for (const row of rows) {
              const idx = state.rows.findIndex(r => r.id === row.id)
              if (idx >= 0) state.rows[idx] = row
              else state.rows.push(row)
            }
            return Promise.resolve({ error: null })
          }
        }
      }
    } as never)

    const items = Array.from({ length: 4 }, (_, i) => makeItem(i + 1))
    const written = await upsertMemoryItems(env, items, {
      batchSize: 2,
      maxRetries: 2,
      sleep: async () => {}
    })

    expect(written).toBe(4)
    // 批1 成功 1 次；批2 失败 1 次 + 成功 1 次 = 共 3 次 upsert；批1 未重打
    expect(state.upsertSizes).toEqual([2, 2, 2])
    expect(state.rows).toHaveLength(4)
  })

  test('header 超限类错误不重试同尺寸，对半拆小后成功', async () => {
    const state: MockState = {
      rows: [],
      selectInSizes: [],
      upsertSizes: [],
      failUpsertFromCall: 0,
      failSelectFromCall: 0,
      selectCalls: 0,
      upsertCalls: 0,
      selectErrorMessage: 'boom',
      upsertErrorMessage: 'boom'
    }
    let selectN = 0
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue({
      from(table: string) {
        if (table === 'purged_tombstones') {
          return emptyPurgedTombstonesTable()
        }
        return {
          select(_cols: string) {
            return {
              in(_col: string, vals: string[]) {
                selectN += 1
                state.selectCalls += 1
                state.selectInSizes.push(vals.length)
                // 首次整批 2 条 → header 超限；拆小后放行
                if (vals.length >= 2 && selectN === 1) {
                  return Promise.resolve({
                    data: null,
                    error: { message: 'request headers too large' }
                  })
                }
                return Promise.resolve({ data: [], error: null })
              }
            }
          },
          upsert(rows: MemoryItemRow[]) {
            state.upsertCalls += 1
            state.upsertSizes.push(rows.length)
            for (const row of rows) {
              state.rows.push(row)
            }
            return Promise.resolve({ error: null })
          }
        }
      }
    } as never)

    const written = await upsertMemoryItems(env, [makeItem(1), makeItem(2)], {
      batchSize: 2,
      maxRetries: 0,
      sleep: async () => {}
    })
    expect(written).toBe(2)
    expect(state.selectInSizes[0]).toBe(2)
    expect(state.selectInSizes.slice(1)).toEqual([1, 1])
    expect(state.upsertSizes).toEqual([1, 1])
  })
})
