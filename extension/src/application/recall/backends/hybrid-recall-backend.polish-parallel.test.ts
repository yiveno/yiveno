/**
 * narrow + framing LLM 并行：两请求同时发出；单失败降级语义不变。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED } from '@/core/recall/compute-composer-placeholder'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'

const {
  listForKeywordRecallMock,
  understandRecallClueMock,
  getClueLlmCompleterMock,
  getClueLlmCompleterDetailedMock,
  narrowPolishMock,
  framingNlgMock,
  getWorkerApiAccessTokenMock
} = vi.hoisted(() => ({
  listForKeywordRecallMock: vi.fn(),
  understandRecallClueMock: vi.fn(),
  getClueLlmCompleterMock: vi.fn(),
  getClueLlmCompleterDetailedMock: vi.fn(),
  narrowPolishMock: vi.fn(),
  framingNlgMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn()
}))

vi.mock('@/application/memory/memory-item-service', () => ({
  memoryItemService: {
    list: vi.fn(async () => []),
    listForKeywordRecall: listForKeywordRecallMock,
    hasAnyActive: vi.fn(async () => true)
  }
}))

vi.mock('@/core/recall/understand/understand-recall-clue', () => ({
  understandRecallClue: understandRecallClueMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  getClueLlmCompleter: getClueLlmCompleterMock,
  getClueLlmCompleterDetailed: getClueLlmCompleterDetailedMock
}))

vi.mock('@/application/recall/refresh-clue-llm-completer', () => ({
  ensureClueLlmCompleterReady: vi.fn(async () => undefined),
  refreshClueLlmCompleterFromDevConfig: vi.fn(async () => undefined)
}))

vi.mock('@/core/recall/understand/complete-composer-narrow-example-polish', () => ({
  completeComposerNarrowExamplePolishWithLlm: narrowPolishMock
}))

vi.mock('@/core/recall/understand/complete-recall-framing-nlg', () => ({
  completeRecallFramingNlgWithLlm: framingNlgMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/browser/browser-online', async importOriginal => {
  const actual = await importOriginal<typeof import('@/infrastructure/browser/browser-online')>()
  return {
    ...actual,
    readBrowserOnline: vi.fn(() => true)
  }
})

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

vi.mock('@/infrastructure/ai/embed-api-client', () => ({
  WORKER_EMBEDDING_MODEL: '@cf/baai/bge-m3',
  requestWorkerEmbeddings: vi.fn(async () => ({ model: '@cf/baai/bge-m3', dim: 4, embeddings: [] }))
}))

// 本测只验 narrow∥framing；SANE 触发会跳过 polish 配额抵消 → 强制不跑 SANE
vi.mock('@/core/recall/sane/complete-sane-fusion', async importOriginal => {
  const actual = await importOriginal<typeof import('@/core/recall/sane/complete-sane-fusion')>()
  return {
    ...actual,
    prepareSanePendingResult: vi.fn((input: { a0Result: unknown }) => ({
      shouldRun: false,
      result: input.a0Result,
      meta: {
        triggered: false,
        called: false,
        status: 'skipped',
        mode: 'a0_only',
        abstain: false,
        keywordLeaderProtected: false,
        latencyMs: null,
        latencyBucket: null,
        fallbackReason: 'test_force_skip_for_polish_parallel',
        triggerReason: 'test_force_skip_for_polish_parallel',
        a1SelectedCount: null
      }
    }))
  }
})

import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    i18n: {
      getMessage: vi.fn((key: string, substitutions?: string | string[]) => {
        if (!substitutions) {
          return key
        }
        const parts = Array.isArray(substitutions) ? substitutions : [substitutions]
        return parts.reduce((text, value, index) => text.replace(`$${index + 1}`, value), key)
      })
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

function makeWideNeighborhoodItems(count: number) {
  return Array.from({ length: count }, (_, index) =>
    createTextExcerptMemoryItem({
      ownerId: '00000000-0000-4000-8000-000000000001',
      sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
      payload: {
        selectedText: `manifest v3 service worker chrome extension guide part ${index} unique-${index}`,
        sourceUrl: `https://example.com/ext/${index}`,
        pageTitle: `Extension guide ${index} unique-${index}`
      },
      now: () => '2026-11-22T00:00:00.000Z'
    })
  )
}

describe('HybridRecallBackend · polish 并行', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    // 语料 < CONTENT_TERM_HIGH_DF_MIN_CORPUS(8)：避免全员共现 manifest… 被高 df 切成空核 → 邻域被硬佐证清空
    const items = makeWideNeighborhoodItems(COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED)
    listForKeywordRecallMock.mockResolvedValue({ items, source: 'scan' })
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: parsedClue('manifest v3 service worker'),
      filterClue: 'manifest v3 service worker'
    })
    const complete = vi.fn(async () => ({ text: '{}' }))
    getClueLlmCompleterMock.mockReturnValue(complete)
    getClueLlmCompleterDetailedMock.mockReturnValue(null)
  })

  it('narrow 与 framing 两请求同时发出', async () => {
    let narrowStarted = false
    let framingStarted = false
    let bothPendingBeforeEitherSettled = false

    narrowPolishMock.mockImplementation(async (input: { selectedExamples: string[] }) => {
      narrowStarted = true
      if (framingStarted) {
        bothPendingBeforeEitherSettled = true
      }
      await new Promise(resolve => setTimeout(resolve, 40))
      return input.selectedExamples
    })
    framingNlgMock.mockImplementation(async () => {
      framingStarted = true
      if (narrowStarted) {
        bothPendingBeforeEitherSettled = true
      }
      await new Promise(resolve => setTimeout(resolve, 40))
      return { text: 'Looking across your vault.', suggestions: [] }
    })

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('manifest v3 service worker', {
      entry: 'sidepanel'
    })

    expect(result.totalRankedCount).toBeGreaterThanOrEqual(COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED)
    expect(narrowPolishMock).toHaveBeenCalled()
    expect(framingNlgMock).toHaveBeenCalled()
    expect(bothPendingBeforeEitherSettled).toBe(true)
  })

  it('framing 失败：降级规则 framing，narrow 仍可用', async () => {
    narrowPolishMock.mockImplementation(async (input: { selectedExamples: string[] }) =>
      input.selectedExamples.map(example => `polished:${example}`)
    )
    framingNlgMock.mockRejectedValue(new Error('framing_down'))

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('manifest v3 service worker', {
      entry: 'sidepanel'
    })

    expect(result.recallFraming?.source).toBe('rules')
    expect(result.composerNarrowExamples?.some(example => example.startsWith('polished:'))).toBe(
      true
    )
  })

  it('narrow 失败：回退选定原词，framing 润色仍可成功', async () => {
    narrowPolishMock.mockRejectedValue(new Error('narrow_down'))
    framingNlgMock.mockResolvedValue({
      text: 'Looking across your vault for extension docs.',
      suggestions: []
    })

    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue('manifest v3 service worker', {
      entry: 'sidepanel'
    })

    expect(result.recallFraming?.source).toBe('llm')
    expect(result.composerNarrowExamples?.length).toBeGreaterThan(0)
    expect(result.composerNarrowExamples?.every(example => !example.startsWith('polished:'))).toBe(
      true
    )
  })
})
