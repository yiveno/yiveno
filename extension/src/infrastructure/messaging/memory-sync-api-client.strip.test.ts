/**
 * 云上行剥离：embedding 与本机派生 dedupeSourceKey 均不上云。
 */

import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { stripLocalOnlyClueFieldsForCloud } from '@/infrastructure/messaging/memory-sync-api-client'

describe('stripLocalOnlyClueFieldsForCloud', () => {
  it('上行 payload 不含 dedupeSourceKey；剥离 embedding', () => {
    const item = createTextExcerptMemoryItem({
      ownerId: '11111111-1111-4111-8111-111111111111',
      sourceLocalProfileId: '11111111-1111-4111-8111-111111111111',
      payload: {
        selectedText: 'cloud strip body',
        sourceUrl: 'https://example.com/strip',
        pageTitle: 'Strip'
      },
      clues: {
        embedding: [0.1, 0.2],
        embeddingModel: 'test',
        embeddingDim: 2,
        embeddingTextVersion: 1
      }
    })
    expect(item.type).toBe('text_excerpt')
    if (item.type !== 'text_excerpt') {
      return
    }
    expect(item.payload.dedupeSourceKey).toBe('https://example.com/strip')
    expect(item.clues.embedding).toEqual([0.1, 0.2])

    const withLocalSavedAt = { ...item, savedAt: '2026-07-20T08:00:00.000Z' }
    const stripped = stripLocalOnlyClueFieldsForCloud(withLocalSavedAt)
    expect(stripped.type).toBe('text_excerpt')
    if (stripped.type !== 'text_excerpt') {
      return
    }
    expect(stripped.savedAt).toBeUndefined()
    expect(stripped.payload.dedupeSourceKey).toBeUndefined()
    expect(stripped.clues.embedding).toBeUndefined()
    expect(stripped.clues.embeddingModel).toBeUndefined()
    expect(stripped.clues.embeddingDim).toBeUndefined()
    expect(stripped.clues.embeddingTextVersion).toBeUndefined()
    // 本机原件不变
    expect(item.payload.dedupeSourceKey).toBe('https://example.com/strip')
    expect(withLocalSavedAt.savedAt).toBe('2026-07-20T08:00:00.000Z')
  })
})
