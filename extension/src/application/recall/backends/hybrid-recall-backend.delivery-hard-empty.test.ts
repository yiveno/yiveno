/**
 * recall-d2-delivery-hard-empty：交付硬滤空邻域诚实空、embed 失败仍降级关键词。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { HYBRID_FAKE_EMBEDDING_DIM } from '../../../../tests/eval/hybrid-fake-embedding'
import {
  makeSeedUnitVector,
  makeVectorAtCosine
} from '../../../../tests/eval/semantic-note-eval-cases'

const {
  getWorkerApiAccessTokenMock,
  getClueLlmCompleterMock,
  applyStoredOutcomePairsToMatchesMock
} = vi.hoisted(() => ({
  getWorkerApiAccessTokenMock: vi.fn(async () => 'tok-d2-delivery'),
  getClueLlmCompleterMock: vi.fn(() => async () => ({ reply: 'ok', chips: [] })),
  applyStoredOutcomePairsToMatchesMock: vi.fn(async (matches: unknown[]) => matches)
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/application/recall/clue-llm-completer-registry', () => ({
  getClueLlmCompleter: getClueLlmCompleterMock,
  getClueLlmCompleterDetailed: vi.fn(() => undefined)
}))

vi.mock('@/application/recall/apply-recall-context', () => ({
  applyPageContextToMatches: vi.fn((matches: unknown[]) => matches),
  applyStoredOutcomePairsToMatches: applyStoredOutcomePairsToMatchesMock
}))

vi.mock('@/infrastructure/browser/browser-online', async importOriginal => {
  const actual = await importOriginal<typeof import('@/infrastructure/browser/browser-online')>()
  return {
    ...actual,
    readBrowserOnline: vi.fn(() => true)
  }
})

import { fuseHybridMatches } from '@/application/recall/backends/hybrid-recall-backend'
import { createRecallFlowTrace } from '@/application/recall/create-recall-flow-trace'
import { buildFilterClueFromParsed } from '@/core/recall/orchestrate-keyword-recall'
import {
  getLastBridgeCorroborationDevDecision,
  resetBridgeCorroborationDevDecisionForTests
} from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const DIM = HYBRID_FAKE_EMBEDDING_DIM

function withEmbedding(item: MemoryItem, embedding: number[]): MemoryItem {
  return {
    ...item,
    clues: {
      ...item.clues,
      embedding,
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: DIM
    }
  }
}

describe('fuseHybridMatches · recall-d2-delivery-hard-empty', () => {
  beforeEach(async () => {
    await resetBridgeCorroborationDevDecisionForTests()
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('tok-d2-delivery')
  })

  it('弱佐证 cos0.38 → 诚实空，不 return null 复活关键词 Weekly review', async () => {
    const clue = 'atomic bomb movie review'
    const parsed: ParsedRecallClue = {
      raw: clue,
      contentTerms: ['atomic', 'bomb', 'movie', 'review'],
      confidence: 'high'
    }
    const filterClue = buildFilterClueFromParsed(parsed)
    const queryVector = makeSeedUnitVector('d2-weak-cos-query', DIM)
    const weekly = withEmbedding(
      createTextExcerptMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: PROFILE,
        payload: {
          selectedText: 'This week: popup empty-state tiers and vault browse.',
          sourceUrl: 'https://notes.example.com/weekly-review',
          pageTitle: 'Weekly review'
        }
      }),
      makeVectorAtCosine(queryVector, 0.2, 'weekly-noise')
    )
    const weakSemantic = withEmbedding(
      {
        ...createTextExcerptMemoryItem({
          ownerId: OWNER,
          sourceLocalProfileId: PROFILE,
          payload: {
            selectedText: 'Popup tiers and onboarding checklist notes.',
            sourceUrl: 'https://notes.example.com/popup-notes',
            pageTitle: 'Product notes'
          }
        }),
        id: '33333333-3333-4333-8333-333333333333'
      },
      makeVectorAtCosine(queryVector, 0.38, 'weak-sem-d2')
    )

    const fused = await fuseHybridMatches({
      displayClue: clue,
      pairClue: clue,
      items: [weekly, weakSemantic],
      filterClue,
      parsed,
      clueEmbeddingText: clue,
      queryVector,
      trace: createRecallFlowTrace('RecallFlow')
    })

    expect(fused).not.toBeNull()
    expect(fused?.result.outcome).toBe('no_match')
    expect(fused?.result.topPick).toBeNull()
    expect(fused?.result.alsoPossible).toEqual([])
    const shownIds = [
      ...(fused?.result.topPick ? [fused.result.topPick.item.id] : []),
      ...((fused?.result.alsoPossible ?? []).map(m => m.item.id) ?? [])
    ]
    expect(shownIds).not.toContain(weekly.id)

    const obs = await getLastBridgeCorroborationDevDecision()
    expect(obs?.hybridAbortReason).toBe('delivery_hard_empty')
  })

  it('cos0.44 顶候选拦下时 cos0.12 无关卡按真实值入环（非 null）', async () => {
    // 标题无 CJK 核、无双桥 → 0.44 过不了低 cos 豁免；0.12 低于近邻门槛但仍在 fullCosine 表
    const clue = '南极科考站生活'
    const parsed: ParsedRecallClue = {
      raw: clue,
      contentTerms: ['南极', '科考站'],
      bridgeTerms: ['antarctica'],
      confidence: 'high'
    }
    const filterClue = buildFilterClueFromParsed(parsed)
    const queryVector = makeSeedUnitVector('d2-full-cos-query', DIM)
    const topWeak = withEmbedding(
      {
        ...createTextExcerptMemoryItem({
          ownerId: OWNER,
          sourceLocalProfileId: PROFILE,
          payload: {
            selectedText: 'Polar logistics diary without Chinese cores.',
            sourceUrl: 'https://notes.example.com/polar',
            pageTitle: 'Polar logistics diary'
          }
        }),
        id: '44444444-4444-4444-8444-444444444444'
      },
      makeVectorAtCosine(queryVector, 0.44, 'top-044')
    )
    const unrelated = withEmbedding(
      {
        ...createTextExcerptMemoryItem({
          ownerId: OWNER,
          sourceLocalProfileId: PROFILE,
          payload: {
            selectedText: 'Grocery list and laundry tips only.',
            sourceUrl: 'https://notes.example.com/chores',
            pageTitle: 'Weekend chores'
          }
        }),
        id: '55555555-5555-4555-8555-555555555555'
      },
      makeVectorAtCosine(queryVector, 0.12, 'noise-012')
    )

    const fused = await fuseHybridMatches({
      displayClue: clue,
      pairClue: clue,
      items: [topWeak, unrelated],
      filterClue,
      parsed,
      clueEmbeddingText: clue,
      queryVector,
      trace: createRecallFlowTrace('RecallFlow'),
      rawIntent: 'recall',
      gateA: 'n/a'
    })

    expect(fused).not.toBeNull()
    expect(fused?.result.outcome).toBe('no_match')
    expect(fused?.result.topPick).toBeNull()

    const obs = await getLastBridgeCorroborationDevDecision()
    expect(obs?.hybridAbortReason).toBe('delivery_hard_empty')
    expect(obs?.rawIntent).toBe('recall')
    expect(obs?.gateA).toBe('n/a')
    const noiseCos = obs?.semanticCosTable?.rows.find(row => Math.abs(row.cosine - 0.12) < 0.001)
    expect(noiseCos?.cosine).toBe(0.12)
    expect(noiseCos?.cosine).not.toBeNull()
    const topCos = obs?.semanticCosTable?.rows.find(row => Math.abs(row.cosine - 0.44) < 0.001)
    expect(topCos?.cosine).toBe(0.44)
  })

  it('query_embed_null 仍降级关键词（return null）', async () => {
    const clue = 'manifest v3 service worker'
    const parsed: ParsedRecallClue = {
      raw: clue,
      contentTerms: clue.split(/\s+/),
      confidence: 'high'
    }
    const item = withEmbedding(
      createTextExcerptMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: PROFILE,
        payload: {
          selectedText: clue,
          sourceUrl: 'https://example.com/a',
          pageTitle: clue
        }
      }),
      makeSeedUnitVector('embed-null-item', DIM)
    )

    const fused = await fuseHybridMatches({
      displayClue: clue,
      pairClue: clue,
      items: [item],
      filterClue: clue,
      parsed,
      clueEmbeddingText: clue,
      requestQueryEmbedding: async () => ({ ok: false, detail: 'empty_vector' }),
      trace: createRecallFlowTrace('RecallFlow')
    })

    expect(fused).toBeNull()
  })
})
