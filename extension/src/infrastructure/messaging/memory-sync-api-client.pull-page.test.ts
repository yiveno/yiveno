/**
 * pull 游标分页：循环拉全不重不漏；droppedCount fail-closed。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()

vi.stubGlobal('fetch', fetchMock)

vi.mock('@/infrastructure/dev-hooks/report-link-outcome', () => ({
  reportLinkSuccess: vi.fn(),
  reportLinkFailure: vi.fn()
}))

import {
  pullRemoteMemoryItems,
  pullRemoteMemoryItemsPage
} from '@/infrastructure/messaging/memory-sync-api-client'

function okPullBody(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  })
}

describe('memory-sync-api-client pull 分页', () => {
  afterEach(() => {
    fetchMock.mockReset()
  })

  it('单页 hasMore=false', async () => {
    fetchMock.mockResolvedValueOnce(
      okPullBody({
        items: [{ id: 'a' }],
        droppedCount: 0,
        nextCursor: null,
        hasMore: false
      })
    )
    const page = await pullRemoteMemoryItemsPage('tok')
    expect(page.items).toHaveLength(1)
    expect(page.hasMore).toBe(false)
    expect(page.nextCursor).toBeNull()
  })

  it('循环拉全：两页拼接且第二页带 cursor', async () => {
    const cursor = {
      updatedAt: '2026-01-01T00:00:00.000Z',
      id: '00000000-0000-4000-8000-000000000001'
    }
    fetchMock
      .mockResolvedValueOnce(
        okPullBody({
          items: [{ id: '1' }, { id: '2' }],
          droppedCount: 0,
          nextCursor: cursor,
          hasMore: true
        })
      )
      .mockResolvedValueOnce(
        okPullBody({
          items: [{ id: '3' }],
          droppedCount: 0,
          nextCursor: null,
          hasMore: false
        })
      )

    const items = await pullRemoteMemoryItems('tok', { since: '2025-01-01T00:00:00.000Z' })
    expect(items.map(i => i.id)).toEqual(['1', '2', '3'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body ?? '{}')) as {
      cursor?: { id: string }
      since?: string
    }
    expect(secondBody.cursor?.id).toBe(cursor.id)
    expect(secondBody.since).toBeUndefined()
  })

  it('droppedCount>0 → fail-closed', async () => {
    fetchMock.mockResolvedValueOnce(
      okPullBody({
        items: [{ id: 'a' }],
        droppedCount: 2,
        nextCursor: null,
        hasMore: false
      })
    )
    await expect(pullRemoteMemoryItemsPage('tok')).rejects.toThrow('pull_row_dropped:2')
  })

  it('hasMore 但缺 nextCursor → 显式失败', async () => {
    fetchMock.mockResolvedValueOnce(
      okPullBody({
        items: [{ id: 'a' }],
        droppedCount: 0,
        nextCursor: null,
        hasMore: true
      })
    )
    await expect(pullRemoteMemoryItemsPage('tok')).rejects.toThrow('pull_missing_next_cursor')
  })
})
