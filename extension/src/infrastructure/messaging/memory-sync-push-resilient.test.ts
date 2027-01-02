/**
 * T1/T2：弹性 push 二分隔离与瞬时不进死信。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  isTransientPushFailure,
  MemorySyncPushPartialTransientError,
  pushRemoteMemoryItemsResilient
} from '@/infrastructure/messaging/memory-sync-push-resilient'

function makeItem(index: number, updatedAt = '2026-01-01T00:00:00.000Z'): MemoryItem {
  const suffix = String(index).padStart(12, '0')
  return {
    id: `00000000-0000-4000-8000-${suffix}`,
    ownerId: '11111111-1111-4111-8111-111111111111',
    sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
    type: 'text_excerpt',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    clues: {
      keywords: [],
      entities: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      tags: []
    },
    payload: { selectedText: `item-${index}`, sourceUrl: 'https://example.com' }
  } as unknown as MemoryItem
}

describe('isTransientPushFailure', () => {
  it('P2-06：QuotaExceeded 不进 pushBackoff', () => {
    expect(
      isTransientPushFailure(
        Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' })
      )
    ).toBe(false)
    expect(isTransientPushFailure(new DOMException('Quota exceeded', 'QuotaExceededError'))).toBe(
      false
    )
    expect(isTransientPushFailure(new Error('network boom'))).toBe(true)
  })

  it('9-102-2：HTTP 429 识别为瞬时失败（不进死信，进退避）', async () => {
    const { httpFetchFailure } = await import('@/infrastructure/logging/fetch-failure')
    const err429 = httpFetchFailure(
      'http://localhost/api/memory/sync/push',
      429,
      'sync_rate_limited',
      { retryAfterMs: 45_000 }
    )
    expect(isTransientPushFailure(err429)).toBe(true)
    expect(err429.retryAfterMs).toBe(45_000)
  })
})

describe('pushRemoteMemoryItemsResilient', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('T1：毒条目混批 → 健康全部推出、毒进 isolated、不抛', async () => {
    const healthyA = makeItem(1, '2026-01-01T01:00:00.000Z')
    const poison = makeItem(2, '2026-01-01T02:00:00.000Z')
    const healthyB = makeItem(3, '2026-01-01T03:00:00.000Z')
    const poisonId = poison.id

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ id: string }> }
        const ids = body.items.map(item => item.id)
        if (ids.includes(poisonId)) {
          return new Response(JSON.stringify({ error: 'invalid_payload' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        return new Response(
          JSON.stringify({ success: true, data: { written: body.items.length } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      })
    )

    const result = await pushRemoteMemoryItemsResilient('token', [healthyA, poison, healthyB])
    expect(result.pushedItems.map(item => item.id).sort()).toEqual(
      [healthyA.id, healthyB.id].sort()
    )
    expect(result.isolated).toEqual([
      {
        id: poisonId,
        updatedAt: poison.updatedAt,
        reason: 'invalid_payload'
      }
    ])
    expect(result.written).toBe(2)
  })

  it('T2：5xx 不进 isolated；无部分成功时原样抛', async () => {
    const items = [makeItem(1), makeItem(2)]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ error: 'http_500' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        })
      })
    )

    await expect(pushRemoteMemoryItemsResilient('token', items)).rejects.toMatchObject({
      status: 500
    })
  })

  it('T2：左半成功后右半 5xx → PartialTransient 带已成功条目', async () => {
    const left = makeItem(1, '2026-01-01T01:00:00.000Z')
    const right = makeItem(2, '2026-01-01T02:00:00.000Z')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ id: string }> }
        // 整批先 400 触发二分；左半 200；右半 500
        if (body.items.length === 2) {
          return new Response(JSON.stringify({ error: 'invalid_payload' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        if (body.items[0]?.id === left.id) {
          return new Response(JSON.stringify({ success: true, data: { written: 1 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        return new Response(JSON.stringify({ error: 'http_500' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        })
      })
    )

    try {
      await pushRemoteMemoryItemsResilient('token', [left, right])
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(MemorySyncPushPartialTransientError)
      const partial = (error as MemorySyncPushPartialTransientError).partial
      expect(partial.pushedItems.map(item => item.id)).toEqual([left.id])
      expect(partial.isolated).toEqual([])
    }
  })

  it('403 pro_required 不二分、直接抛', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ error: 'pro_required' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        })
      })
    )

    await expect(
      pushRemoteMemoryItemsResilient('token', [makeItem(1), makeItem(2)])
    ).rejects.toMatchObject({ status: 403, message: 'pro_required' })
  })

  it('P0-12：乱序入队时右半 500 → partial 仅含已成功左半（旧项不得越级当成功）', async () => {
    const newer = makeItem(1, '2026-01-01T02:00:00.000Z')
    const older = makeItem(2, '2026-01-01T01:00:00.000Z')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ id: string }> }
        if (body.items.length === 2) {
          return new Response(JSON.stringify({ error: 'invalid_payload' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        if (body.items[0]?.id === newer.id) {
          return new Response(JSON.stringify({ success: true, data: { written: 1 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        return new Response(JSON.stringify({ error: 'http_500' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        })
      })
    )

    try {
      // 故意乱序：新在前、旧在后；二分后右半失败
      await pushRemoteMemoryItemsResilient('token', [newer, older])
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(MemorySyncPushPartialTransientError)
      const partial = (error as MemorySyncPushPartialTransientError).partial
      expect(partial.pushedItems.map(item => item.id)).toEqual([newer.id])
      expect(partial.pushedItems.map(item => item.id)).not.toContain(older.id)
    }
  })

  it('P0-12：201 条第 2 片 500 → partial 仅前 200', async () => {
    const items = Array.from({ length: 201 }, (_, i) =>
      makeItem(
        i + 1,
        `2026-01-01T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`
      )
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ id: string }> }
        if (body.items.length === 200) {
          return new Response(JSON.stringify({ success: true, data: { written: 200 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        return new Response(JSON.stringify({ error: 'http_500' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        })
      })
    )

    try {
      await pushRemoteMemoryItemsResilient('token', items)
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(MemorySyncPushPartialTransientError)
      const partial = (error as MemorySyncPushPartialTransientError).partial
      expect(partial.written).toBe(200)
      expect(partial.pushedItems).toHaveLength(200)
      expect(partial.pushedItems.map(item => item.id)).not.toContain(items[200]!.id)
    }
  })

  it('服务端 memory_upsert_partial_failed：只收 confirmedCount 前缀，不假报全成功', async () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      makeItem(i + 1, `2026-01-01T00:00:0${i}.000Z`)
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            error: 'memory_upsert_partial_failed',
            written: 2,
            confirmedCount: 3,
            failedCount: 2,
            requested: 5
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        )
      })
    )

    try {
      await pushRemoteMemoryItemsResilient('token', items)
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(MemorySyncPushPartialTransientError)
      const partial = (error as MemorySyncPushPartialTransientError).partial
      expect(partial.written).toBe(2)
      expect(partial.pushedItems.map(item => item.id)).toEqual([
        items[0]!.id,
        items[1]!.id,
        items[2]!.id
      ])
      expect(partial.pushedItems.map(item => item.id)).not.toContain(items[3]!.id)
    }
  })

  it('9-102-2：第 2 片遇 429 + Retry-After → 不进死信，抛 PartialTransient 且透传 retryAfterMs', async () => {
    const items = Array.from({ length: 205 }, (_, i) =>
      makeItem(
        i + 1,
        `2026-01-01T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`
      )
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ id: string }> }
        if (body.items.length === 200) {
          return new Response(JSON.stringify({ success: true, data: { written: 200 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        return new Response(JSON.stringify({ error: 'sync_rate_limited', retryAfterSeconds: 45 }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '45' }
        })
      })
    )

    try {
      await pushRemoteMemoryItemsResilient('token', items)
      expect.unreachable('should throw')
    } catch (error) {
      expect(error).toBeInstanceOf(MemorySyncPushPartialTransientError)
      const partialErr = error as MemorySyncPushPartialTransientError
      expect(partialErr.partial.written).toBe(200)
      expect(partialErr.partial.pushedItems).toHaveLength(200)
      expect(partialErr.partial.isolated).toEqual([])
      expect(partialErr.causeError).toMatchObject({
        status: 429,
        message: 'sync_rate_limited',
        retryAfterMs: 45_000
      })
    }
  })
})
