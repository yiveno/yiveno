/**
 * 异模型向量不入 fuseHybridMatches 语义池；关键词路不受影响。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('DEV', true)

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
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { resetBridgeCorroborationDevDecisionForTests } from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const DIM = 8

function unit(i: number): number[] {
  const v = Array.from({ length: DIM }, () => 0)
  v[i % DIM] = 1
  return v
}

function withEmbed(item: MemoryItem, embedding: number[], model: string): MemoryItem {
  return {
    ...item,
    clues: {
      ...item.clues,
      embedding,
      embeddingModel: model,
      embeddingDim: DIM
    }
  }
}

describe('fuseHybridMatches · embeddingModel 门控', () => {
  beforeEach(async () => {
    await resetBridgeCorroborationDevDecisionForTests()
    vi.clearAllMocks()
    getWorkerApiAccessTokenMock.mockResolvedValue('test-token')
  })

  it('excludes items with mismatched embeddingModel from fuseHybridMatches cosine ranking', async () => {
    const query = unit(0)
    const current = withEmbed(
      {
        ...createTextExcerptMemoryItem({
          ownerId: OWNER,
          sourceLocalProfileId: PROFILE,
          payload: {
            selectedText: 'current model semantic body about widgets',
            pageTitle: 'Current',
            sourceUrl: 'https://example.com/current'
          }
        }),
        id: 'current-id'
      },
      query,
      '@cf/baai/bge-m3'
    )
    const legacy = withEmbed(
      {
        ...createTextExcerptMemoryItem({
          ownerId: OWNER,
          sourceLocalProfileId: PROFILE,
          payload: {
            selectedText: 'legacy model closer cos but wrong model',
            pageTitle: 'Legacy',
            sourceUrl: 'https://example.com/legacy'
          }
        }),
        id: 'legacy-id'
      },
      query,
      'legacy-model'
    )
    const keywordLegacy = withEmbed(
      {
        ...createBookmarkMemoryItem({
          ownerId: OWNER,
          sourceLocalProfileId: PROFILE,
          payload: {
            title: 'uniquezebra keyword hit bookmark',
            url: 'https://example.com/zebra'
          }
        }),
        id: 'keyword-legacy-id'
      },
      unit(3),
      'legacy-model'
    )

    const parsed: ParsedRecallClue = {
      raw: 'uniquezebra',
      contentTerms: ['uniquezebra'],
      confidence: 'high'
    }

    const fused = await fuseHybridMatches({
      displayClue: 'uniquezebra',
      pairClue: 'uniquezebra',
      items: [current, legacy, keywordLegacy],
      filterClue: 'uniquezebra',
      parsed,
      clueEmbeddingText: 'uniquezebra',
      queryVector: query,
      trace: createRecallFlowTrace('RecallFlow')
    })

    expect(fused).not.toBeNull()
    const ids = [
      ...(fused!.result.topPick ? [fused!.result.topPick.item.id] : []),
      ...fused!.result.alsoPossible.map(m => m.item.id)
    ]
    expect(ids).not.toContain('legacy-id')
    expect(ids).toContain('keyword-legacy-id')
  })
})
