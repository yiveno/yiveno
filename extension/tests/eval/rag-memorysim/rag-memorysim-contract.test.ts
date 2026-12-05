/**
 * rag-memorysim 纯函数契约：分档映射 / false-memory 确定性 / 拒答校准 / 指标手算。
 * 不触网、不调生产 Recall。
 */

import { describe, expect, it } from 'vitest'
import { rankOfGold } from '../metrics'
import { calibrateRagBaseAbstainThreshold } from './arms/rag-base'
import { applyFalseMemoryTransform } from './false-memory'
import { stratumFromQueryType } from './stratum'
import { computeMetricBlock } from './metrics-agg'
import type { ArmClueOutput, FrozenClue } from './types'

describe('rag-memorysim contract', () => {
  it('maps user-sim types to strata (E1-03)', () => {
    expect(stratumFromQueryType('concrete')).toBe('exact')
    expect(stratumFromQueryType('paraphrase')).toBe('semi-vague')
    expect(stratumFromQueryType('temporal')).toBe('semi-vague')
    expect(stratumFromQueryType('vague')).toBe('vague-associative')
    expect(stratumFromQueryType('associative')).toBe('vague-associative')
    expect(stratumFromQueryType('negative')).toBe('negative')
  })

  it('false-memory transforms are deterministic per seed+ids', () => {
    const query = {
      id: 'q-001',
      type: 'concrete' as const,
      clue: 'the page about ranking from about 3 weeks ago',
      targetId: 'item-1',
      note: 't',
      distractors: []
    }
    const corpus = [
      {
        id: 'item-1',
        type: 'bookmark' as const,
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        createdAt: '2026-11-01T12:00:00.000Z',
        updatedAt: '2026-11-01T12:00:00.000Z',
        deletedAt: null,
        clues: {
          title: 'Ranking guide',
          keywords: [],
          entities: [],
          tags: [],
          sourceUrl: 'https://example.com/a',
          domain: 'example.com',
          embedding: [],
          openCount: 0,
          lastOpenedAt: null,
          settledCount: 0,
          dismissCount: 0
        },
        payload: {
          title: 'Ranking guide',
          url: 'https://example.com/a',
          domain: 'example.com',
          chromeCreatedAt: '2026-11-01T12:00:00.000Z'
        }
      }
    ]
    const a = applyFalseMemoryTransform({
      query,
      transform: 'author_replace',
      personaId: 'indie-dev-researcher',
      corpus,
      itemTopics: { 'item-1': 'retrieval' }
    })
    const b = applyFalseMemoryTransform({
      query,
      transform: 'author_replace',
      personaId: 'indie-dev-researcher',
      corpus,
      itemTopics: { 'item-1': 'retrieval' }
    })
    expect(a.clue).toBe(b.clue)
    expect(a.transform).toBe('author_replace')
    expect(a.sourceTargetId).toBe('item-1')
  })

  it('calibrates abstain threshold on dev scores only', () => {
    const result = calibrateRagBaseAbstainThreshold({
      positivesTop1: [0.8, 0.7, 0.6, 0.55],
      negativesTop1: [0.2, 0.3, 0.4, 0.45]
    })
    expect(result.threshold).toBeGreaterThan(0)
    expect(result.method).toBe('dev_f1_on_top1_cosine_grid')
  })

  it('hand-computes R@5 matches metric helper', () => {
    const clues: FrozenClue[] = [
      {
        id: 'c1',
        personaId: 'p',
        clue: 'x',
        targetId: 't1',
        stratum: 'exact',
        sourceQueryType: 'concrete',
        split: 'dev',
        distractors: [],
        note: ''
      }
    ]
    const outputs: ArmClueOutput[] = [
      {
        clueId: 'c1',
        arm: 'rag_base',
        personaId: 'p',
        ranked: [
          { id: 'a', score: 0.9 },
          { id: 't1', score: 0.8 },
          { id: 'b', score: 0.7 }
        ],
        abstain: false,
        latencyMs: 1,
        llmCalls: 0,
        embedCalls: 1,
        error: null
      }
    ]
    const block = computeMetricBlock(clues, outputs)
    const handRank = rankOfGold(
      outputs[0]!.ranked.map(r => r.id),
      't1'
    )
    expect(handRank).toBe(2)
    expect(handRank != null && handRank <= 5).toBe(true)
    expect(block.recallAt5).toBe(1)
    expect(block.recallAt1).toBe(0)
  })
})
