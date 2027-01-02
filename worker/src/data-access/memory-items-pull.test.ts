/**
 * pullMemoryItemsPage 游标分页 + pullMemoryItems 内部扫描软顶 / count / droppedCount。
 */

import { beforeEach, describe, expect, spyOn, test } from 'bun:test'

import * as supabaseMod from './supabase'
import { MEMORY_SYNC_PAGE_SIZE } from '../schemas/memory-item'
import { pullMemoryItems, pullMemoryItemsPage, type MemoryItemRow } from './memory-items'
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
  limitCalls: number[]
  orFilters: string[]
}

function createMockClient(state: MockState) {
  const sortedAsc = () =>
    [...state.rows].sort((a, b) => {
      if (a.updated_at !== b.updated_at) {
        return a.updated_at < b.updated_at ? -1 : 1
      }
      return a.id < b.id ? -1 : 1
    })

  function applyBounds(
    rows: MemoryItemRow[],
    bounds: { since?: string; cursorUpdatedAt?: string; cursorId?: string }
  ): MemoryItemRow[] {
    let filtered = rows
    if (bounds.cursorUpdatedAt && bounds.cursorId) {
      const cu = bounds.cursorUpdatedAt
      const cid = bounds.cursorId
      filtered = filtered.filter(
        row => row.updated_at > cu || (row.updated_at === cu && row.id > cid)
      )
    } else if (bounds.since) {
      filtered = filtered.filter(row => row.updated_at > bounds.since!)
    }
    return filtered
  }

  return {
    from(_table: string) {
      let since: string | undefined
      let cursorUpdatedAt: string | undefined
      let cursorId: string | undefined
      let from = 0
      let to = 0
      let limitN: number | null = null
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
        or(filter: string) {
          state.orFilters.push(filter)
          // and(updated_at.gt."…"),and(updated_at.eq."…",id.gt.UUID)
          const gtMatch = filter.match(/updated_at\.gt\."([^"]+)"/)
          const idMatch = filter.match(/id\.gt\.([0-9a-f-]{36})/i)
          if (gtMatch?.[1] && idMatch?.[1]) {
            cursorUpdatedAt = gtMatch[1]
            cursorId = idMatch[1]
            since = undefined
          }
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
        limit(n: number) {
          limitN = n
          state.limitCalls.push(n)
          return builder
        },
        async then(
          resolve: (value: {
            data: MemoryItemRow[] | null
            count: number | null
            error: null
          }) => void
        ) {
          const filtered = applyBounds(sortedAsc(), {
            ...(since ? { since } : {}),
            ...(cursorUpdatedAt && cursorId ? { cursorUpdatedAt, cursorId } : {})
          })
          const count = state.lieCount ?? filtered.length
          if (head && wantCount) {
            resolve({ data: null, count, error: null })
            return
          }
          if (limitN != null) {
            resolve({
              data: filtered.slice(0, limitN),
              count: null,
              error: null
            })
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

describe('pullMemoryItemsPage 游标分页', () => {
  beforeEach(() => {
    // 每个用例自行 spy
  })

  test('单页未满 → hasMore=false、nextCursor=null', async () => {
    const state: MockState = {
      rows: Array.from({ length: 3 }, (_, i) => makeRow(i)),
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const page = await pullMemoryItemsPage(env, OWNER)
    expect(page.items).toHaveLength(3)
    expect(page.hasMore).toBe(false)
    expect(page.nextCursor).toBeNull()
    expect(page.droppedCount).toBe(0)
    expect(state.limitCalls[0]).toBe(MEMORY_SYNC_PAGE_SIZE + 1)
  })

  test('跨页：构造超过单页 + 游标续拉不重不漏', async () => {
    const total = MEMORY_SYNC_PAGE_SIZE + 37
    const state: MockState = {
      rows: Array.from({ length: total }, (_, i) => makeRow(i)),
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const page1 = await pullMemoryItemsPage(env, OWNER)
    expect(page1.items).toHaveLength(MEMORY_SYNC_PAGE_SIZE)
    expect(page1.hasMore).toBe(true)
    expect(page1.nextCursor).not.toBeNull()

    const page2 = await pullMemoryItemsPage(env, OWNER, {
      cursor: page1.nextCursor!
    })
    expect(page2.items).toHaveLength(37)
    expect(page2.hasMore).toBe(false)
    expect(page2.nextCursor).toBeNull()
    expect(state.orFilters.length).toBeGreaterThanOrEqual(1)

    const ids = new Set([...page1.items, ...page2.items].map(item => item.id))
    expect(ids.size).toBe(total)
  })

  test('25000 条游标拉全对账一致', async () => {
    const total = 25000
    const state: MockState = {
      rows: Array.from({ length: total }, (_, i) => makeRow(i)),
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const allIds = new Set<string>()
    let cursor: { updatedAt: string; id: string } | undefined
    let pages = 0
    for (;;) {
      const page = await pullMemoryItemsPage(env, OWNER, {
        ...(cursor ? { cursor } : {})
      })
      pages += 1
      for (const item of page.items) {
        expect(allIds.has(item.id)).toBe(false)
        allIds.add(item.id)
      }
      if (!page.hasMore || !page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(allIds.size).toBe(total)
    expect(pages).toBe(Math.ceil(total / MEMORY_SYNC_PAGE_SIZE))
  })

  test('since 增量过滤参与游标页', async () => {
    const rows = [makeRow(1), makeRow(2), makeRow(3)]
    rows[1]!.updated_at = '2026-06-01T00:00:00.000Z'
    rows[2]!.updated_at = '2026-06-02T00:00:00.000Z'
    const state: MockState = {
      rows,
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const page = await pullMemoryItemsPage(env, OWNER, {
      since: '2026-06-01T00:00:00.000Z'
    })
    expect(page.items).toHaveLength(1)
    expect(page.items[0]?.updatedAt).toBe('2026-06-02T00:00:00.000Z')
    expect(page.hasMore).toBe(false)
  })

  test('空页但 count>0 → memory_pull_count_mismatch', async () => {
    const state: MockState = {
      rows: [],
      lieCount: 5,
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    await expect(pullMemoryItemsPage(env, OWNER)).rejects.toThrow('memory_pull_count_mismatch')
  })

  test('非法行 → droppedCount 透传且合法行仍返回', async () => {
    const bad = makeRow(0)
    bad.payload = null as unknown as MemoryItemRow['payload']
    const good = makeRow(1)
    const state: MockState = {
      rows: [bad, good],
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const page = await pullMemoryItemsPage(env, OWNER)
    expect(page.droppedCount).toBe(1)
    expect(page.items).toHaveLength(1)
    expect(page.items[0]?.id).toBe(good.id)
  })
})

describe('pullMemoryItems 内部扫描（MCP）', () => {
  test('跨页拉全 + truncate 软顶', async () => {
    const total = MEMORY_SYNC_PAGE_SIZE + 37
    const state: MockState = {
      rows: Array.from({ length: total }, (_, i) => makeRow(i)),
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const pulled = await pullMemoryItems(env, OWNER, 20000, { onOverflow: 'error' })
    expect(pulled.items).toHaveLength(total)
    expect(state.rangeCalls.length).toBeGreaterThanOrEqual(2)
  })

  test('onOverflow=truncate 时只拉满 limit', async () => {
    const state: MockState = {
      rows: Array.from({ length: 5 }, (_, i) => makeRow(i)),
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    const pulled = await pullMemoryItems(env, OWNER, 3, { onOverflow: 'truncate' })
    expect(pulled.items).toHaveLength(3)
  })

  test('匹配超限 + error → memory_pull_limit_exceeded（仅内部扫描）', async () => {
    const state: MockState = {
      rows: Array.from({ length: 5 }, (_, i) => makeRow(i)),
      rangeCalls: [],
      limitCalls: [],
      orFilters: []
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue(createMockClient(state) as never)

    await expect(pullMemoryItems(env, OWNER, 3, { onOverflow: 'error' })).rejects.toThrow(
      'memory_pull_limit_exceeded'
    )
  })
})
