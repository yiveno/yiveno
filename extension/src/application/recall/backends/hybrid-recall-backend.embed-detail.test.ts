/**
 * embed 故障段判别（I1/I2/I3）：生产注入路径 detail 透传 + 单轮缓存归因不掩盖。
 * 测行为：判定记录 queryEmbedDetail / 子信息 / 请求次数；不测实现细节。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('DEV', true)

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import {
  HYBRID_FAKE_EMBEDDING_DIM,
  makeFakeEmbedding
} from '../../../../tests/eval/hybrid-fake-embedding'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'

const {
  requestWorkerEmbeddingsMock,
  getWorkerApiAccessTokenMock,
  understandRecallClueMock,
  listForKeywordRecallMock,
  readBrowserOnlineMock
} = vi.hoisted(() => ({
  requestWorkerEmbeddingsMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  understandRecallClueMock: vi.fn(),
  listForKeywordRecallMock: vi.fn(),
  readBrowserOnlineMock: vi.fn(() => true)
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
    readBrowserOnline: readBrowserOnlineMock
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

import {
  fuseHybridMatches,
  HybridRecallBackend
} from '@/application/recall/backends/hybrid-recall-backend'
import { createRecallFlowTrace } from '@/application/recall/create-recall-flow-trace'
import {
  getLastBridgeCorroborationDevDecision,
  resetBridgeCorroborationDevDecisionForTests
} from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'
import {
  resetEmbedQuotaCircuitBreakerForTests,
  tripEmbedQuotaBreaker
} from '@/infrastructure/ai/embed-quota-circuit-breaker'
import { getSessionEpoch } from '@/core/identity/session-epoch'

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
      },
      session: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
        remove: vi.fn(async () => undefined)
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

const CLUE = 'manifest v3 service worker'
const ITEM_ID = '11111111-1111-4111-8111-111111111111'
const TOKEN = 'tok-embed-detail'

async function waitForQueryEmbedDetail(expected: string) {
  await vi.waitFor(async () => {
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.hybridAbortReason).toBe('query_embed_null')
    expect(last?.queryEmbedDetail).toBe(expected)
  })
}

describe('生产注入路径 · queryEmbedDetail 五类故障段', () => {
  beforeEach(async () => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    await resetBridgeCorroborationDevDecisionForTests()
    resetEmbedQuotaCircuitBreakerForTests()
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    getWorkerApiAccessTokenMock.mockResolvedValue(TOKEN)
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: parsedClue(CLUE),
      filterClue: CLUE
    })
    listForKeywordRecallMock.mockResolvedValue({
      items: [excerptWithEmbedding(ITEM_ID, CLUE)],
      source: 'scan'
    })
  })

  it('离线 → offline（非 request_null）', async () => {
    readBrowserOnlineMock.mockReturnValue(false)
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    await waitForQueryEmbedDetail('offline')
    expect(requestWorkerEmbeddingsMock).not.toHaveBeenCalled()
  })

  it('无 token → no_token（注入路径；非 request_null）', async () => {
    const item = excerptWithEmbedding(ITEM_ID, CLUE)
    const fused = await fuseHybridMatches({
      displayClue: CLUE,
      pairClue: CLUE,
      items: [item],
      filterClue: CLUE,
      parsed: parsedClue(CLUE),
      clueEmbeddingText: CLUE,
      requestQueryEmbedding: async () => ({ ok: false, detail: 'no_token' }),
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).toBeNull()
    await waitForQueryEmbedDetail('no_token')
  })

  it('熔断开启 → circuit_open（非 request_null）', async () => {
    tripEmbedQuotaBreaker(TOKEN, getSessionEpoch())
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    await waitForQueryEmbedDetail('circuit_open')
    expect(requestWorkerEmbeddingsMock).not.toHaveBeenCalled()
  })

  it('Worker 返空向量 → empty_vector（非 request_null）', async () => {
    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: HYBRID_FAKE_EMBEDDING_DIM,
      embeddings: [[]]
    })
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    await waitForQueryEmbedDetail('empty_vector')
  })

  it('请求抛 429 → embed_error 且子信息可判别（非 request_null）', async () => {
    requestWorkerEmbeddingsMock.mockRejectedValue(
      new WorkerApiError('quota_exceeded', { status: 429, failureKind: 'http', cause: 'daily' })
    )
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    await waitForQueryEmbedDetail('embed_error')
    const last = await getLastBridgeCorroborationDevDecision()
    const err = last?.queryEmbedError
    expect(err).toBeTruthy()
    expect(
      err?.status === 429 || err?.code === 'quota_exceeded' || err?.failureKind === 'http'
    ).toBe(true)
  })

  it('请求抛 502 → embed_error 且子信息可判别（非 request_null）', async () => {
    requestWorkerEmbeddingsMock.mockRejectedValue(
      new WorkerApiError('embed_failed', {
        status: 502,
        failureKind: 'http',
        cause: 'ai_run_failed'
      })
    )
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    await waitForQueryEmbedDetail('embed_error')
    const last = await getLastBridgeCorroborationDevDecision()
    const err = last?.queryEmbedError
    expect(err).toBeTruthy()
    expect(
      err?.status === 502 || err?.code === 'embed_failed' || err?.cause === 'ai_run_failed'
    ).toBe(true)
  })
})

describe('单轮缓存归因不掩盖', () => {
  beforeEach(async () => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    await resetBridgeCorroborationDevDecisionForTests()
    resetEmbedQuotaCircuitBreakerForTests()
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    getWorkerApiAccessTokenMock.mockResolvedValue(TOKEN)
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: parsedClue(CLUE),
      filterClue: CLUE
    })
    listForKeywordRecallMock.mockResolvedValue({
      items: [excerptWithEmbedding(ITEM_ID, CLUE)],
      source: 'scan'
    })
  })

  it('同文本同轮二次消费读到同一 detail，不退化为 request_null，且不重复发请求', async () => {
    requestWorkerEmbeddingsMock.mockRejectedValue(
      new WorkerApiError('quota_exceeded', { status: 429, failureKind: 'http' })
    )
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    await waitForQueryEmbedDetail('embed_error')
    // semantic_note 预取 + hybrid_clue 复用缓存 → 只发 1 次
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.queryEmbedDetail).not.toBe('request_null')
  })
})

describe('成功路径不变', () => {
  beforeEach(async () => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    await resetBridgeCorroborationDevDecisionForTests()
    resetEmbedQuotaCircuitBreakerForTests()
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    getWorkerApiAccessTokenMock.mockResolvedValue(TOKEN)
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'lexical',
      source: 'rules',
      clueTruncated: false,
      parsed: parsedClue(CLUE),
      filterClue: CLUE
    })
    listForKeywordRecallMock.mockResolvedValue({
      items: [excerptWithEmbedding(ITEM_ID, CLUE)],
      source: 'scan'
    })
    requestWorkerEmbeddingsMock.mockImplementation(async (_token: string, batch: string[]) => ({
      model: '@cf/baai/bge-m3',
      dim: HYBRID_FAKE_EMBEDDING_DIM,
      embeddings: batch.map(text => makeFakeEmbedding(text, HYBRID_FAKE_EMBEDDING_DIM))
    }))
  })

  it('正常向量返回；判定记录无 queryEmbedDetail 污染', async () => {
    const backend = new HybridRecallBackend()
    const result = await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    expect(
      result.outcome === 'top_pick' ||
        result.outcome === 'need_a_clue' ||
        result.outcome === 'no_match'
    ).toBe(true)
    await vi.waitFor(async () => {
      const last = await getLastBridgeCorroborationDevDecision()
      expect(last).not.toBeNull()
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.hybridAbortReason).not.toBe('query_embed_null')
    expect(last?.queryEmbedDetail).toBeUndefined()
  })
})

describe('直连分支四类 detail 不回退', () => {
  beforeEach(async () => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    await resetBridgeCorroborationDevDecisionForTests()
    resetEmbedQuotaCircuitBreakerForTests()
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    getWorkerApiAccessTokenMock.mockResolvedValue(TOKEN)
  })

  it('直连 offline → offline', async () => {
    readBrowserOnlineMock.mockReturnValue(false)
    const item = excerptWithEmbedding(ITEM_ID, CLUE)
    await fuseHybridMatches({
      displayClue: CLUE,
      pairClue: CLUE,
      items: [item],
      filterClue: CLUE,
      parsed: parsedClue(CLUE),
      clueEmbeddingText: CLUE,
      trace: createRecallFlowTrace('RecallFlow')
    })
    await waitForQueryEmbedDetail('offline')
  })

  it('直连 circuit_open → circuit_open', async () => {
    tripEmbedQuotaBreaker(TOKEN, getSessionEpoch())
    const item = excerptWithEmbedding(ITEM_ID, CLUE)
    await fuseHybridMatches({
      displayClue: CLUE,
      pairClue: CLUE,
      items: [item],
      filterClue: CLUE,
      parsed: parsedClue(CLUE),
      clueEmbeddingText: CLUE,
      trace: createRecallFlowTrace('RecallFlow')
    })
    await waitForQueryEmbedDetail('circuit_open')
  })

  it('直连 empty_vector → empty_vector', async () => {
    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: HYBRID_FAKE_EMBEDDING_DIM,
      embeddings: [[]]
    })
    const item = excerptWithEmbedding(ITEM_ID, CLUE)
    await fuseHybridMatches({
      displayClue: CLUE,
      pairClue: CLUE,
      items: [item],
      filterClue: CLUE,
      parsed: parsedClue(CLUE),
      clueEmbeddingText: CLUE,
      trace: createRecallFlowTrace('RecallFlow')
    })
    await waitForQueryEmbedDetail('empty_vector')
  })

  it('直连 embed_error → embed_error', async () => {
    requestWorkerEmbeddingsMock.mockRejectedValue(
      new WorkerApiError('embed_failed', { status: 502, failureKind: 'http' })
    )
    const item = excerptWithEmbedding(ITEM_ID, CLUE)
    await fuseHybridMatches({
      displayClue: CLUE,
      pairClue: CLUE,
      items: [item],
      filterClue: CLUE,
      parsed: parsedClue(CLUE),
      clueEmbeddingText: CLUE,
      trace: createRecallFlowTrace('RecallFlow')
    })
    await waitForQueryEmbedDetail('embed_error')
  })
})
