import { describe, expect, it, vi } from 'vitest'

import { previewLocalMemoryBackup } from '@/application/import/preview-local-memory-envelope'
import { LOCAL_MEMORY_BACKUP_FORMAT_VERSION } from '@/core/memory/parse-local-memory-export'
import type { MemoryItem } from '@/core/memory/memory-item'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '33333333-3333-4333-8333-333333333333'
const ITEM_A = '22222222-2222-4222-8222-222222222222'
const ITEM_B = '44444444-4444-4444-8444-444444444444'

function makeExcerpt(id: string, text: string, updatedAt = '2024-06-01T00:00:00.000Z'): MemoryItem {
  return {
    id,
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    type: 'text_excerpt',
    payload: {
      selectedText: text,
      pageTitle: 'Doc',
      sourceUrl: 'https://example.com/a',
      domain: 'example.com'
    },
    clues: {
      title: 'Doc',
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      textExcerpt: text,
      sourceUrl: 'https://example.com/a',
      domain: 'example.com'
    },
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt
  }
}

function envelope(items: unknown[]): string {
  return JSON.stringify({
    formatVersion: LOCAL_MEMORY_BACKUP_FORMAT_VERSION,
    ownerId: OWNER,
    items,
    memoryNotes: []
  })
}

describe('previewLocalMemoryBackup 库内现状口径', () => {
  it('按存活 id 分新增 / 库内已有', async () => {
    const fileItems = [makeExcerpt(ITEM_A, 'a'), makeExcerpt(ITEM_B, 'b')]
    const deps = {
      getOwnerId: vi.fn(async () => OWNER),
      listAllByOwnerId: vi.fn(async () => [makeExcerpt(ITEM_A, 'a-local')])
    }
    const first = await previewLocalMemoryBackup(envelope(fileItems), deps)
    expect(first).toMatchObject({
      newCount: 1,
      duplicateCount: 1,
      unrecognizedCount: 0
    })
    expect(first.sampleNewEntries).toHaveLength(1)
    expect(first.sampleNewEntries[0]?.text).toBe('b')
    expect(deps.listAllByOwnerId).toHaveBeenCalledWith(OWNER, { includeDeleted: false })
  })

  it('同包二次导入样本：全为库内已有 → newCount=0', async () => {
    const fileItems = [makeExcerpt(ITEM_A, 'a'), makeExcerpt(ITEM_B, 'b')]
    const content = envelope(fileItems)

    const firstDeps = {
      getOwnerId: vi.fn(async () => OWNER),
      listAllByOwnerId: vi.fn(async () => [] as MemoryItem[])
    }
    const first = await previewLocalMemoryBackup(content, firstDeps)
    expect(first.newCount).toBe(2)
    expect(first.duplicateCount).toBe(0)

    const secondDeps = {
      getOwnerId: vi.fn(async () => OWNER),
      listAllByOwnerId: vi.fn(async () => fileItems)
    }
    const second = await previewLocalMemoryBackup(content, secondDeps)
    expect(second.newCount).toBe(0)
    expect(second.duplicateCount).toBe(2)
    expect(second.sampleNewEntries).toEqual([])
  })

  it('schema 失败计入无法识别，不进新增/已有', async () => {
    const deps = {
      getOwnerId: vi.fn(async () => OWNER),
      listAllByOwnerId: vi.fn(async () => [] as MemoryItem[])
    }
    const result = await previewLocalMemoryBackup(
      envelope([makeExcerpt(ITEM_A, 'ok'), { not: 'a memory item' }]),
      deps
    )
    expect(result.newCount).toBe(1)
    expect(result.duplicateCount).toBe(0)
    expect(result.unrecognizedCount).toBe(1)
  })
})
