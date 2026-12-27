import { afterEach, describe, expect, it, vi } from 'vitest'

import { runAsyncMemoryLlmEnrichment } from '@/application/memory/schedule-async-memory-llm-enrichment'
import { deriveManualExcerptTitle } from '@/core/capture/manual-text-excerpt'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { TextExcerptMemoryItem } from '@/core/memory/memory-item'
import type { MemoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

vi.mock('@/application/memory/build-merged-memory-enrichment', () => ({
  buildMergedMemoryEnrichment: vi.fn()
}))

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  scheduleAsyncMemoryEmbedding: vi.fn()
}))

vi.mock('@/application/onboarding/cold-start-enrichment-batch-store', () => ({
  settleColdStartEnrichmentBatchItem: vi.fn(async () => null),
  pauseColdStartEnrichmentBatchForQuota: vi.fn(async () => undefined),
  clearColdStartEnrichmentBatchRemainder: vi.fn(async () => undefined),
  beginColdStartEnrichmentBatch: vi.fn(async () => null),
  readColdStartEnrichmentBatch: vi.fn(async () => null)
}))

import { buildMergedMemoryEnrichment } from '@/application/memory/build-merged-memory-enrichment'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { DEFAULT_USER_SETTINGS } from '@/core/settings/user-settings'

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn()
}))

const owner = {
  ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  sourceLocalProfileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
}

const selectionBody =
  'Ultrasound imaging turns sound echoes into tissue maps for clinical diagnosis purposes'

function buildSelectionItem(): TextExcerptMemoryItem {
  return createTextExcerptMemoryItem({
    ...owner,
    payload: {
      selectedText: selectionBody,
      sourceUrl: 'https://example.com/article',
      pageTitle: 'Article page title from browser'
    },
    captureEntry: 'selection_toolbar'
  })
}

function createRepoMock(item: TextExcerptMemoryItem) {
  const putEnrichmentClues = vi.fn(async () => undefined)
  const repo = {
    getById: vi.fn(async () => item),
    listByOwner: vi.fn(async () => []),
    putEnrichmentClues
  } as unknown as MemoryItemRepository
  return { repo, putEnrichmentClues }
}

describe('selectionAutoTitleEnabled 契约', () => {
  afterEach(() => {
    vi.mocked(buildMergedMemoryEnrichment).mockReset()
    vi.mocked(getUserSettings).mockReset()
  })

  it('划词落库带 derived 首句标题', () => {
    const item = buildSelectionItem()
    expect(item.clues.title).toBe(deriveManualExcerptTitle(selectionBody))
    expect(item.clues.titleSource).toBe('derived')
    expect(item.payload.pageTitle).toBe('Article page title from browser')
  })

  it('开关开：enrichment 请求带 wantTitle', async () => {
    vi.mocked(getUserSettings).mockResolvedValue({
      ...DEFAULT_USER_SETTINGS,
      selectionAutoTitleEnabled: true
    })
    const item = buildSelectionItem()
    const { repo } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['page'], keywords: ['clinical'], entities: [] },
      proposal: { keywords: ['clinical'], summary: 'medical imaging overview' },
      merged: {
        tags: ['page'],
        keywords: ['clinical'],
        entities: [],
        summary: 'medical imaging overview'
      },
      path: 'rule_plus_llm'
    })

    await runAsyncMemoryLlmEnrichment(item.id, repo)
    const call = vi.mocked(buildMergedMemoryEnrichment).mock.calls[0]?.[0]
    expect(call?.wantTitle).toBe(true)
  })

  it('开关关：enrichment 请求不带 wantTitle', async () => {
    vi.mocked(getUserSettings).mockResolvedValue({
      ...DEFAULT_USER_SETTINGS,
      selectionAutoTitleEnabled: false
    })
    const item = buildSelectionItem()
    const { repo } = createRepoMock(item)
    vi.mocked(buildMergedMemoryEnrichment).mockResolvedValue({
      rule: { tags: ['page'], keywords: ['clinical'], entities: [] },
      proposal: { keywords: ['clinical'], summary: 'medical imaging overview' },
      merged: {
        tags: ['page'],
        keywords: ['clinical'],
        entities: [],
        summary: 'medical imaging overview'
      },
      path: 'rule_plus_llm'
    })

    await runAsyncMemoryLlmEnrichment(item.id, repo)
    const call = vi.mocked(buildMergedMemoryEnrichment).mock.calls[0]?.[0]
    expect(call?.wantTitle).toBeUndefined()
    expect(item.clues.title).toBe(deriveManualExcerptTitle(selectionBody))
    expect(item.clues.titleSource).toBe('derived')
  })
})
