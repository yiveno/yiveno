/**
 * pullMemoryItems 分页完整性与超限 / 条数校验 / droppedCount。
 */

import { beforeEach, describe, expect, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import { MEMORY_SYNC_PAGE_SIZE } from '../schemas/memory-item'
import { pullMemoryItems, type MemoryItemRow } from './memory-items'
import type { Env } from '../types/env'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SOURCE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeRow(index: number): MemoryItemRow {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
  const updatedAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index % 60, index)).toISOString()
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
      dismissCount: 0
    },
    created_at: updatedAt,
    updated_at: updatedAt,
    deleted_at: null,
    rev: 1
  }
}

type MockState = {
  rows: MemoryItemRow[]
  /** 人为制造 count 与实际页不一致 */
  lieCount?: number
  rangeCalls: { from: number; to: number }[]
}

function createMockClient(state: MockState) {
  const sorted = () =>
    [...state.rows].sort((a, b) => {
      if (a.updated_at !== b.updated_at) {
        return a.updated_at < b.updated_at ? 1 : -1
      }
      return a.id < b.id ? 1 : -1
    })

  return {
    from(_table: string) {
      let since: string | undefined
      let from = 0
      let to = 0
      let head = false
      let wantCount = false

      const builder = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count === 'exact') wantCount = true
          if (opts?.head === true) head = true
          return builder
        },
        eq(_col: string, _val: string) {
          return builder
        },
        gt(col: string, val: string) {
          if (col === 'updated_at') since = val
          return builder
        },
        order() {
          return builder
        },
        range(f: number, t: number) {
          from = f
          to = t
          state.rangeCalls.push({ from: f, to: t })
          return builder
        },
        async then(
          resolve: (value: {
            data: MemoryItemRow[] | null
            count: number | null
            error: null
          }) => void
        ) {
          let filtered = sorted()
          if (since) {
            filtered = filtered.filter(row => row.updated_at > since!)
          }
          const count = state.lieCount ?? filtered.length
          if (head && wantCount) {
            resolve({ data: null, count, error: null })
            return
          }
          resolve({
            data: filtered.slice(from, to + 1),
            count: null,
            error: null
          })
        }
      }
      return builder
    }
  }
}

const env = {} as Env

describe('pullMemoryItems 分页', () => {
  beforeEach(() => {
    // 每个用例自行 spy
  })

  test('跨页拉全：构造超过单页上限的数据量', async () => {
    const total = MEMORY_SYNC_PAGE_SIZE + 37
    const state: MockState = {
      rows: Array.from({ length: total }, (_, i) => makeRow(i)),
      rangeCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const pulled = await pullMemoryItems(env, OWNER, 20000, { onOverflow: 'error' })
    expect(pulled.items).toHaveLength(total)
    expect(pulled.droppedCount).toBe(0)
    expect(state.rangeCalls.length).toBeGreaterThanOrEqual(2)
    expect(state.rangeCalls[0]).toEqual({ from: 0, to: MEMORY_SYNC_PAGE_SIZE - 1 })
    expect(state.rangeCalls[1]).toEqual({
      from: MEMORY_SYNC_PAGE_SIZE,
      to: total - 1
    })
    const ids = new Set(pulled.items.map(item => item.id))
    expect(ids.size).toBe(total)
  })

  test('匹配条数超过 limit → memory_pull_limit_exceeded', async () => {
    const state: MockState = {
      rows: Array.from({ length: 5 }, (_, i) => makeRow(i)),
      rangeCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    await expect(pullMemoryItems(env, OWNER, 3, { onOverflow: 'error' })).rejects.toThrow(
      'memory_pull_limit_exceeded'
    )
    expect(state.rangeCalls).toHaveLength(0)
  })

  test('onOverflow=truncate 时只拉满 limit 且不报超限', async () => {
    const state: MockState = {
      rows: Array.from({ length: 5 }, (_, i) => makeRow(i)),
      rangeCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const pulled = await pullMemoryItems(env, OWNER, 3, { onOverflow: 'truncate' })
    expect(pulled.items).toHaveLength(3)
    expect(pulled.droppedCount).toBe(0)
  })

  test('条数与 count 不一致 → memory_pull_count_mismatch', async () => {
    const state: MockState = {
      rows: Array.from({ length: 4 }, (_, i) => makeRow(i)),
      lieCount: 10,
      rangeCalls: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    await expect(pullMemoryItems(env, OWNER, 20000, { onOverflow: 'error' })).rejects.toThrow(
      'memory_pull_count_mismatch'
    )
  })

  test('since 增量过滤参与 count 与分页', async () => {
    const rows = [makeRow(1), makeRow(2), makeRow(3)]
    rows[1]!.updated_at = '2026-06-01T00:00:00.000Z'
    rows[2]!.updated_at = '2026-06-02T00:00:00.000Z'
    const state: MockState = { rows, rangeCalls: [] }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const pulled = await pullMemoryItems(env, OWNER, 20000, {
      since: '2026-06-01T00:00:00.000Z',
      onOverflow: 'error'
    })
    expect(pulled.items).toHaveLength(1)
    expect(pulled.droppedCount).toBe(0)
    expect(pulled.items[0]?.updatedAt).toBe('2026-06-02T00:00:00.000Z')
  })

  test('非法行 → droppedCount 透传且合法行仍返回', async () => {
    const bad = makeRow(0)
    bad.payload = null as unknown as MemoryItemRow['payload']
    const good = makeRow(1)
    const state: MockState = { rows: [bad, good], rangeCalls: [] }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const pulled = await pullMemoryItems(env, OWNER, 20000, { onOverflow: 'error' })
    expect(pulled.droppedCount).toBe(1)
    expect(pulled.items).toHaveLength(1)
    expect(pulled.items[0]?.id).toBe(good.id)
  })
})
