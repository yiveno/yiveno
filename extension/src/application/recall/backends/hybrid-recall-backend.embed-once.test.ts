/**
 * 单轮 embed：同文本失败只发一次；topic 主路径零网络调用。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import {
  HYBRID_FAKE_EMBEDDING_DIM,
  makeFakeEmbedding
} from '../../../../tests/eval/hybrid-fake-embedding'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'

const {
  requestWorkerEmbeddingsMock,
  getWorkerApiAccessTokenMock,
  understandRecallClueMock,
  listForKeywordRecallMock
} = vi.hoisted(() => ({
  requestWorkerEmbeddingsMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  understandRecallClueMock: vi.fn(),
  listForKeywordRecallMock: vi.fn()
}))

vi.mock('@/infrastructure/ai/embed-api-client', () => ({
  WORKER_EMBEDDING_MODEL: '@cf/baai/bge-m3',
  requestWorkerEmbeddings: requestWorkerEmbeddingsMock
}))

vi.mock('@/infrastructure/ai/hosted-quota-api-client', () => ({
  fetchHostedQuota: vi.fn(async () => ({
    model: '@cf/meta/llama',
    tier: 'free',
    used: 0,
    limit: 60,
    remaining: 60,
    dailyUsed: 0,
    dailyLimit: 20,
    dailyRemaining: 20,
    monthKey: '2026-12'
  }))
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/core/dreaming/dreaming-constants', async importOriginal => {
  const actual = await importOriginal<typeof import('@/core/dreaming/dreaming-constants')>()
  return {
    ...actual,
    DREAMING_PREFER_READ_ENABLED: true,
    DREAMING_SEMANTIC_NOTE_MATCH_ENABLED: true
  }
})

vi.mock('@/core/recall/understand/understand-recall-clue', () => ({
  understandRecallClue: understandRecallClueMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  getClueLlmCompleter: vi.fn(() => undefined),
  getClueLlmCompleterDetailed: vi.fn(() => undefined)
}))

vi.mock('@/application/recall/refresh-clue-llm-completer', () => ({
  ensureClueLlmCompleterReady: vi.fn(async () => undefined),
  refreshClueLlmCompleterFromDevConfig: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/browser/browser-online', async importOriginal => {
  const actual = await importOriginal<typeof import('@/infrastructure/browser/browser-online')>()
  return {
    ...actual,
    readBrowserOnline: vi.fn(() => true)
  }
})

vi.mock('@/application/memory/memory-item-service', () => ({
  memoryItemService: {
    list: vi.fn(async () => []),
    listForKeywordRecall: listForKeywordRecallMock,
    hasAnyActive: vi.fn(async () => true)
  }
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: vi.fn(async (matches: unknown[]) => matches)
}))

vi.mock('@/application/recall/note-match-merge', () => ({
  mergeNoteMatchesForRecall: vi.fn(async (input: { listedItems: unknown[] }) => ({
    items: input.listedItems,
    noteMatches: new Map(),
    ownerId: null
  }))
}))

vi.mock('@/application/recall/load-link-status-hints', () => ({
  loadLinkStatusHintsByItemIds: vi.fn(async () => new Map())
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    recordNoteHit: vi.fn(async () => undefined)
  }
}))

import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'
import { resetEmbedQuotaCircuitBreakerForTests } from '@/infrastructure/ai/embed-quota-circuit-breaker'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    i18n: {
      getMessage: vi.fn((key: string) => key)
    },
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    }
  }
}

function parsedClue(raw: string): ParsedRecallClue {
  return {
    raw,
    contentTerms: raw.split(/\s+/).filter(Boolean),
    confidence: 'high'
  }
}

function excerptWithEmbedding(id: string, text: string) {
  const item = createTextExcerptMemoryItem({
    ownerId: '00000000-0000-4000-8000-000000000001',
    sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
    payload: {
      selectedText: text,
      sourceUrl: 'https://example.com/a',
      pageTitle: text
    },
    now: () => '2026-11-22T00:00:00.000Z'
  })
  return {
    ...item,
    id,
    clues: {
      ...item.clues,
      embedding: makeFakeEmbedding(text, HYBRID_FAKE_EMBEDDING_DIM),
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: HYBRID_FAKE_EMBEDDING_DIM
    }
  }
}

describe('HybridRecallBackend · embed 去重与 topic 零网络', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    resetEmbedQuotaCircuitBreakerForTests()
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('tok-embed-once')
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: parsedClue('manifest v3 service worker'),
      filterClue: 'manifest v3 service worker'
    })
    const item = excerptWithEmbedding(
      '11111111-1111-4111-8111-111111111111',
      'manifest v3 service worker'
    )
    listForKeywordRecallMock.mockResolvedValue({ items: [item], source: 'scan' })
  })

  it('同文本 embed 失败：单轮只发一次 Worker 请求', async () => {
    requestWorkerEmbeddingsMock.mockRejectedValue(new Error('network_error'))
    const backend = new HybridRecallBackend()
    await backend.recallWithClue('manifest v3 service worker', { entry: 'sidepanel' })
    // semantic_note 与 hybrid_clue 同 clueEmbeddingText → 失败缓存只打 1 次
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
  })

  it('topic 主路径不再发起额外 embed（仅 query 路径）', async () => {
    const texts: string[][] = []
    requestWorkerEmbeddingsMock.mockImplementation(async (_token: string, batch: string[]) => {
      texts.push([...batch])
      return {
        model: '@cf/baai/bge-m3',
        dim: HYBRID_FAKE_EMBEDDING_DIM,
        embeddings: batch.map(text => makeFakeEmbedding(text, HYBRID_FAKE_EMBEDDING_DIM))
      }
    })
    const backend = new HybridRecallBackend()
    await backend.recallWithClue('manifest v3 service worker', { entry: 'sidepanel' })
    // 成功时 semantic_note 与 hybrid 复用同一向量 → 仍只 1 次
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    expect(texts.every(batch => batch.length === 1)).toBe(true)
  })
})
