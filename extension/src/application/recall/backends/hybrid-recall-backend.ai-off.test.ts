/**
 * aiFeaturesEnabled=false：三处 requestWorkerEmbeddings 均零调用，降级 ai_off。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('DEV', true)

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { DEFAULT_USER_SETTINGS, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import {
  HYBRID_FAKE_EMBEDDING_DIM,
  makeFakeEmbedding
} from '../../../../tests/eval/hybrid-fake-embedding'

const {
  requestWorkerEmbeddingsMock,
  getWorkerApiAccessTokenMock,
  understandRecallClueMock,
  listForKeywordRecallMock,
  listAllActiveMock,
  readBrowserOnlineMock
} = vi.hoisted(() => ({
  requestWorkerEmbeddingsMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  understandRecallClueMock: vi.fn(),
  listForKeywordRecallMock: vi.fn(),
  listAllActiveMock: vi.fn(),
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
    listAllActive: listAllActiveMock,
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
const HOW_TO_CLUE = 'how to set slack status'
const ITEM_ID = '11111111-1111-4111-8111-111111111111'
const TOKEN = 'tok-ai-off'

describe('Hybrid · aiFeaturesEnabled=false 不发 Worker embed', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [USER_SETTINGS_STORAGE_KEY]: {
          ...DEFAULT_USER_SETTINGS,
          aiFeaturesEnabled: false
        }
      })
    )
    await resetBridgeCorroborationDevDecisionForTests()
    resetEmbedQuotaCircuitBreakerForTests()
    vi.clearAllMocks()
    readBrowserOnlineMock.mockReturnValue(true)
    getWorkerApiAccessTokenMock.mockResolvedValue(TOKEN)
    listAllActiveMock.mockResolvedValue([])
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
    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: HYBRID_FAKE_EMBEDDING_DIM,
      embeddings: [makeFakeEmbedding(CLUE, HYBRID_FAKE_EMBEDDING_DIM)]
    })
  })

  it('注入路径 attemptQueryEmbedding：零调用 + queryEmbedDetail=ai_off', async () => {
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    expect(requestWorkerEmbeddingsMock).not.toHaveBeenCalled()
    await vi.waitFor(async () => {
      const last = await getLastBridgeCorroborationDevDecision()
      expect(last?.hybridAbortReason).toBe('query_embed_null')
      expect(last?.queryEmbedDetail).toBe('ai_off')
    })
  })

  it('直连 fuseHybridMatches：零调用 + queryEmbedDetail=ai_off', async () => {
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
    expect(requestWorkerEmbeddingsMock).not.toHaveBeenCalled()
    await vi.waitFor(async () => {
      const last = await getLastBridgeCorroborationDevDecision()
      expect(last?.hybridAbortReason).toBe('query_embed_null')
      expect(last?.queryEmbedDetail).toBe('ai_off')
    })
  })

  it('Gate A+ 语义探库：question how-to 零调用 Worker', async () => {
    understandRecallClueMock.mockResolvedValue({
      disposition: 'proceed',
      rejectReason: null,
      mode: 'semantic',
      source: 'llm',
      clueTruncated: false,
      parsed: {
        raw: HOW_TO_CLUE,
        contentTerms: [],
        confidence: 'low',
        intent: 'question',
        assistantReply: 'Here is how to set a status.'
      },
      filterClue: ''
    })
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(HOW_TO_CLUE, { entry: 'sidepanel' })
    expect(requestWorkerEmbeddingsMock).not.toHaveBeenCalled()
  })

  it('aiFeaturesEnabled=true 时仍会调 Worker', async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [USER_SETTINGS_STORAGE_KEY]: {
          ...DEFAULT_USER_SETTINGS,
          aiFeaturesEnabled: true
        }
      })
    )
    requestWorkerEmbeddingsMock.mockImplementation(async (_token: string, batch: string[]) => ({
      model: '@cf/baai/bge-m3',
      dim: HYBRID_FAKE_EMBEDDING_DIM,
      embeddings: batch.map(text => makeFakeEmbedding(text, HYBRID_FAKE_EMBEDDING_DIM))
    }))
    const backend = new HybridRecallBackend()
    await backend.recallWithClue(CLUE, { entry: 'sidepanel' })
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalled()
  })
})
