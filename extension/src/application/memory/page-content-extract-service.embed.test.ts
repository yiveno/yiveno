/**
 * auto_extract upsert 更新分支须 force 重算 embedding。
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  scheduleAsyncMemoryEmbedding: vi.fn()
}))

import { scheduleAsyncMemoryEmbedding } from '@/application/memory/schedule-async-memory-embedding'
import { scheduleEmbeddingAfterAutoExtractUpsert } from '@/application/memory/page-content-extract-service'

describe('scheduleEmbeddingAfterAutoExtractUpsert', () => {
  it('forces embedding recompute when upsertAutoExtractExcerpt updates existing summary', () => {
    scheduleEmbeddingAfterAutoExtractUpsert('item-update', false)
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith('item-update', { force: true })
  })

  it('新建 auto_extract 非 force 入队', () => {
    vi.mocked(scheduleAsyncMemoryEmbedding).mockClear()
    scheduleEmbeddingAfterAutoExtractUpsert('item-create', true)
    expect(scheduleAsyncMemoryEmbedding).toHaveBeenCalledWith('item-create')
    expect(scheduleAsyncMemoryEmbedding).not.toHaveBeenCalledWith('item-create', { force: true })
  })
})
