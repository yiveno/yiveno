/**
 * 云上行剥离：embedding 与本机派生索引键（savedAt / activeUpdatedAt / activeSavedAt / dedupeSourceKey）均不上云。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  pushRemoteMemoryItemsHttpBatch,
  stripLocalOnlyClueFieldsForCloud
} from '@/infrastructure/messaging/memory-sync-api-client'

describe('stripLocalOnlyClueFieldsForCloud', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('上行 payload 不含 dedupeSourceKey、savedAt、activeUpdatedAt、activeSavedAt；剥离 embedding', () => {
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

    const withLocalDerived = {
      ...item,
      savedAt: '2026-07-20T08:00:00.000Z',
      activeUpdatedAt: '2026-07-20T08:00:01.000Z',
      activeSavedAt: '2026-07-20T08:00:00.000Z'
    }
    const stripped = stripLocalOnlyClueFieldsForCloud(withLocalDerived)
    expect(stripped.type).toBe('text_excerpt')
    if (stripped.type !== 'text_excerpt') {
      return
    }
    expect(stripped.savedAt).toBeUndefined()
    expect(stripped.activeUpdatedAt).toBeUndefined()
    expect(stripped.activeSavedAt).toBeUndefined()
    expect('savedAt' in stripped).toBe(false)
    expect('activeUpdatedAt' in stripped).toBe(false)
    expect('activeSavedAt' in stripped).toBe(false)
    expect(stripped.payload.dedupeSourceKey).toBeUndefined()
    expect(stripped.clues.embedding).toBeUndefined()
    expect(stripped.clues.embeddingModel).toBeUndefined()
    expect(stripped.clues.embeddingDim).toBeUndefined()
    expect(stripped.clues.embeddingTextVersion).toBeUndefined()
    // 本机原件不变
    expect(item.payload.dedupeSourceKey).toBe('https://example.com/strip')
    expect(withLocalDerived.savedAt).toBe('2026-07-20T08:00:00.000Z')
    expect(withLocalDerived.activeUpdatedAt).toBe('2026-07-20T08:00:01.000Z')
    expect(withLocalDerived.activeSavedAt).toBe('2026-07-20T08:00:00.000Z')
  })

  it('pushRemoteMemoryItemsHttpBatch 实际 HTTP /push payload 不含 activeUpdatedAt 与 activeSavedAt', async () => {
    const excerpt = {
      ...createTextExcerptMemoryItem({
        ownerId: '11111111-1111-4111-8111-111111111111',
        sourceLocalProfileId: '11111111-1111-4111-8111-111111111111',
        payload: {
          selectedText: 'push contract body',
          sourceUrl: 'https://example.com/strip',
          pageTitle: 'Push Contract'
        }
      }),
      savedAt: '2026-07-20T08:00:00.000Z',
      activeUpdatedAt: '2026-07-20T08:00:01.000Z',
      activeSavedAt: '2026-07-20T08:00:00.000Z'
    }
    const bookmark = {
      ...createBookmarkMemoryItem({
        ownerId: '11111111-1111-4111-8111-111111111111',
        sourceLocalProfileId: '11111111-1111-4111-8111-111111111111',
        payload: {
          url: 'https://example.com/strip',
          title: 'Bookmark Contract'
        }
      }),
      savedAt: '2026-07-20T09:00:00.000Z',
      activeUpdatedAt: '2026-07-20T09:00:01.000Z',
      activeSavedAt: '2026-07-20T09:00:00.000Z'
    }

    let capturedBody: string | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = typeof init?.body === 'string' ? init.body : null
      return new Response(JSON.stringify({ success: true, data: { written: 2 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })

    const res = await pushRemoteMemoryItemsHttpBatch('tok-test', [excerpt, bookmark])
    expect(res.written).toBe(2)
    expect(capturedBody).not.toBeNull()
    const parsed = JSON.parse(capturedBody!) as { items: Array<Record<string, unknown>> }
    expect(parsed.items).toHaveLength(2)
    for (const row of parsed.items) {
      expect(row).not.toHaveProperty('savedAt')
      expect(row).not.toHaveProperty('activeUpdatedAt')
      expect(row).not.toHaveProperty('activeSavedAt')
    }
  })
})
