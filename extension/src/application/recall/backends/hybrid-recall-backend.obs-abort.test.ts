/**
 * Hybrid 早退判定记录（观测先行）：各 return null 出口须留可读原因；
 * 关键词降级不得抹掉同轮 hybrid cos / 原因；不测实现细节。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('DEV', true)

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import {
  HYBRID_FAKE_EMBEDDING_DIM,
  makeFakeEmbedding,
  makeOrthogonalVector
} from '../../../../tests/eval/hybrid-fake-embedding'

const { getWorkerApiAccessTokenMock } = vi.hoisted(() => ({
  getWorkerApiAccessTokenMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  getClueLlmCompleter: vi.fn(() => undefined),
  getClueLlmCompleterDetailed: vi.fn(() => undefined)
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: vi.fn(async (matches: unknown[]) => matches)
}))

import { fuseHybridMatches } from '@/application/recall/backends/hybrid-recall-backend'
import { createRecallFlowTrace } from '@/application/recall/create-recall-flow-trace'
import {
  getLastBridgeCorroborationDevDecision,
  recordBridgeCorroborationDevDecision,
  resetBridgeCorroborationDevDecisionForTests
} from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'
import { recordBridgeCorroborationObservation } from '@/infrastructure/debug/record-bridge-corroboration-observation'

function parsedClue(raw: string, extra?: Partial<ParsedRecallClue>): ParsedRecallClue {
  return {
    raw,
    contentTerms: raw.split(/\s+/).filter(Boolean),
    confidence: 'high',
    ...extra
  }
}

function excerptWithEmbedding(
  id: string,
  text: string,
  embedding: number[] = makeFakeEmbedding(text, HYBRID_FAKE_EMBEDDING_DIM)
) {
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
      title: text,
      embedding,
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: embedding.length
    }
  }
}

async function waitForDecision(
  predicate: (
    d: NonNullable<Awaited<ReturnType<typeof getLastBridgeCorroborationDevDecision>>>
  ) => boolean
) {
  await vi.waitFor(async () => {
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last).not.toBeNull()
    expect(predicate(last!)).toBe(true)
  })
}

describe('fuseHybridMatches · 早退判定记录', () => {
  beforeEach(async () => {
    await resetBridgeCorroborationDevDecisionForTests()
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('test-token')
  })

  it('no_token：无登录态早退仍写判定记录，原因枚举正确且非 unknown', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    const item = excerptWithEmbedding(
      '11111111-1111-4111-8111-111111111111',
      'manifest v3 service worker'
    )
    const fused = await fuseHybridMatches({
      displayClue: 'manifest v3',
      pairClue: 'manifest v3',
      items: [item],
      filterClue: 'manifest v3',
      parsed: parsedClue('manifest v3'),
      clueEmbeddingText: 'manifest v3',
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).toBeNull()
    await waitForDecision(d => d.hybridAbortReason === 'no_token')
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.hybridAbortReason).not.toBe('unknown')
  })

  it('no_embedded：扫描集无 embedding 早退写原因枚举', async () => {
    const item = createTextExcerptMemoryItem({
      ownerId: '00000000-0000-4000-8000-000000000001',
      sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
      payload: {
        selectedText: 'no vector',
        sourceUrl: 'https://example.com/a',
        pageTitle: 'no vector'
      },
      now: () => '2026-11-22T00:00:00.000Z'
    })
    const fused = await fuseHybridMatches({
      displayClue: 'no vector',
      pairClue: 'no vector',
      items: [{ ...item, id: '22222222-2222-4222-8222-222222222222' }],
      filterClue: 'no vector',
      parsed: parsedClue('no vector'),
      clueEmbeddingText: 'no vector',
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).toBeNull()
    await waitForDecision(d => d.hybridAbortReason === 'no_embedded')
  })

  it('query_embed_null：queryVector 空早退写原因，并可标注 detail', async () => {
    const item = excerptWithEmbedding(
      '33333333-3333-4333-8333-333333333333',
      'manifest v3 service worker'
    )
    const fused = await fuseHybridMatches({
      displayClue: 'manifest v3',
      pairClue: 'manifest v3',
      items: [item],
      filterClue: 'manifest v3',
      parsed: parsedClue('manifest v3'),
      clueEmbeddingText: 'manifest v3',
      queryVector: [],
      requestQueryEmbedding: async () => ({ ok: false, detail: 'request_null' }),
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).toBeNull()
    await waitForDecision(d => d.hybridAbortReason === 'query_embed_null')
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.queryEmbedDetail).toBe('empty_vector')
  })

  it('pool_empty：整池 cos 低于门槛时写原因 + cos 全表 + 分布摘要', async () => {
    const clueText = 'utterly unrelated clue xyz'
    const item = excerptWithEmbedding(
      '44444444-4444-4444-8444-444444444444',
      'completely different bookmark title',
      makeOrthogonalVector(clueText, HYBRID_FAKE_EMBEDDING_DIM)
    )
    const fused = await fuseHybridMatches({
      displayClue: clueText,
      pairClue: clueText,
      items: [item],
      filterClue: clueText,
      parsed: parsedClue(clueText),
      clueEmbeddingText: clueText,
      queryVector: makeFakeEmbedding(clueText, HYBRID_FAKE_EMBEDDING_DIM),
      itemsSource: 'scan',
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).toBeNull()
    await waitForDecision(
      d =>
        d.hybridAbortReason === 'pool_empty' &&
        Boolean(d.semanticCosTable) &&
        Boolean(d.semanticCosSummary)
    )
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.semanticCosTable?.rows.length).toBeGreaterThan(0)
    expect(last?.semanticCosSummary?.embeddedPoolSize).toBe(1)
    expect(last?.semanticCosSummary?.aboveMinCount).toBe(0)
    expect(last?.semanticCosSummary?.maxCosine).toBeLessThan(0.28)
  })

  it('soft_pool_empty：上游池非空但排除后空，原因与 pool_empty 可区分且带 cos', async () => {
    const clueText = 'target topic alpha'
    const pageTitle = 'target topic alpha document'
    const item = excerptWithEmbedding(
      '55555555-5555-4555-8555-555555555555',
      pageTitle,
      makeFakeEmbedding(clueText, HYBRID_FAKE_EMBEDDING_DIM)
    )
    const fused = await fuseHybridMatches({
      displayClue: clueText,
      pairClue: clueText,
      items: [item],
      filterClue: clueText,
      parsed: parsedClue(clueText, { excludeContentTerms: ['target', 'topic', 'alpha'] }),
      clueEmbeddingText: clueText,
      queryVector: makeFakeEmbedding(clueText, HYBRID_FAKE_EMBEDDING_DIM),
      itemsSource: 'scan',
      trace: createRecallFlowTrace('RecallFlow')
    })
    expect(fused).toBeNull()
    await waitForDecision(d => d.hybridAbortReason === 'soft_pool_empty')
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.hybridAbortReason).not.toBe('pool_empty')
    expect(last?.semanticCosTable?.rows.length).toBeGreaterThan(0)
  })

  it('正常早退路径不得落入 unknown', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    await fuseHybridMatches({
      displayClue: 'x',
      pairClue: 'x',
      items: [],
      filterClue: 'x',
      parsed: parsedClue('x'),
      clueEmbeddingText: 'x',
      trace: createRecallFlowTrace('RecallFlow')
    })
    await waitForDecision(d => d.hybridAbortReason === 'no_token')
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.hybridAbortReason).not.toBe('unknown')
  })
})

describe('判定记录 · 关键词降级不覆盖同轮 hybrid 观测', () => {
  beforeEach(async () => {
    await resetBridgeCorroborationDevDecisionForTests()
  })

  it('keyword 写入 merge 后仍可读 hybridAbortReason 与 semanticCosTable', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['hybrid'],
      bridgeTerms: [],
      candidates: [],
      hybridAbortReason: 'pool_empty',
      semanticCosSummary: {
        maxCosine: 0.12,
        aboveMinCount: 0,
        embeddedPoolSize: 3,
        minSimilarity: 0.28
      },
      semanticCosTable: {
        rows: [{ title: '目标', cosine: 0.12, inSemanticPool: false }],
        truncated: 0
      }
    })
    recordBridgeCorroborationObservation({
      contentTerms: ['keyword'],
      bridgeTerms: ['k'],
      candidates: [],
      result: {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: 'unused'
      },
      mergeHybridObservation: true
    })
    await waitForDecision(
      d =>
        d.contentTerms[0] === 'keyword' &&
        d.hybridAbortReason === 'pool_empty' &&
        d.semanticCosTable?.rows[0]?.cosine === 0.12
    )
  })
})
