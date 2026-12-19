/**
 * push 分片进度：分子只在真实批次 HTTP 成功后推进；不估算定时。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import { pushRemoteMemoryItems } from '@/infrastructure/messaging/memory-sync-api-client'

function makeItem(index: number): MemoryItem {
  const suffix = String(index).padStart(12, '0')
  return {
    id: `00000000-0000-4000-8000-${suffix}`,
    ownerId: '11111111-1111-4111-8111-111111111111',
    sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
    type: 'text_excerpt',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    clues: {
      keywords: [],
      entities: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      tags: []
    },
    payload: { text: `item-${index}`, sourceUrl: 'https://example.com' }
  } as unknown as MemoryItem
}

describe('pushRemoteMemoryItems 批次进度', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('分子只随真实批次完成推进；失败前不跳满格', async () => {
    const items = Array.from({ length: 2001 }, (_, i) => makeItem(i))
    const progressLog: Array<{ processed: number; total: number }> = []
    let call = 0

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call += 1
        if (call === 1) {
          return new Response(JSON.stringify({ success: true, data: { written: 2000 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        throw new Error('second_batch_fail')
      })
    )

    await expect(
      pushRemoteMemoryItems('token', items, {
        onBatchProgress: progress => {
          progressLog.push({ ...progress })
        }
      })
    ).rejects.toThrow()

    expect(progressLog).toEqual([{ processed: 2000, total: 2001 }])
    expect(progressLog[0]!.processed).toBeLessThan(progressLog[0]!.total)
  })

  it('整包单次成功：一次回调 processed===total', async () => {
    const items = [makeItem(1), makeItem(2)]
    const progressLog: Array<{ processed: number; total: number }> = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ success: true, data: { written: 2 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      })
    )

    await pushRemoteMemoryItems('token', items, {
      onBatchProgress: progress => {
        progressLog.push({ ...progress })
      }
    })

    expect(progressLog).toEqual([{ processed: 2, total: 2 }])
  })
})
