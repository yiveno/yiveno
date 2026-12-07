/**
 * rag-memorysim 纯函数契约：分档映射 / false-memory 确定性 / 拒答校准 / 指标手算。
 * E2：negAbstain 排 error、rerank 池白名单、abstain 必填。
 * 不触网、不调生产 Recall。
 */

import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rankOfGold } from '../metrics'
import { calibrateRagBaseAbstainThreshold } from './arms/rag-base'
import { normalizeRerank } from './arms/rag-strong'
import { isBatch3Coverable, type CandidateStageRow } from './candidate-stage-diag'
import { applyFalseMemoryTransform } from './false-memory'
import {
  HOLDOUT_EXPECTED,
  buildClueRunSplitMeta,
  countHoldoutStrata,
  holdoutContentSha256,
  loadFrozenHoldoutClues
} from './holdout-split'
import { assertRerankAbstainField, extractJsonObject } from './llm-client'
import { computeMetricBlock } from './metrics-agg'
import { isTraceableQuote } from './source-text'
import { stratumFromQueryType } from './stratum'
import type { ArmClueOutput, FrozenClue } from './types'
import {
  VALIDATION_2026_12_07_CLUES_PATH,
  VALIDATION_2026_12_07_MANIFEST_PATH,
  VALIDATION_GENERATION_METHOD,
  assertValidation20261207Integrity,
  loadValidation20261207Manifest
} from './validation-2026-12-07'
import {
  VALIDATION_2026_12_07_V2_CLUES_PATH,
  VALIDATION_2026_12_07_V2_MANIFEST_PATH,
  VALIDATION_V2_GENERATION_METHOD,
  assertValidation20261207V2Integrity,
  loadValidation20261207V2Manifest
} from './validation-2026-12-07-v2'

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
        error: null,
        cacheHit: false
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
    expect(block.errorCount).toBe(0)
  })

  it('excludes errored negatives from abstain rate (E2 Stage0.1)', () => {
    const clues: FrozenClue[] = [
      {
        id: 'n1',
        personaId: 'p',
        clue: 'never saved',
        targetId: null,
        stratum: 'negative',
        sourceQueryType: 'negative',
        split: 'dev',
        distractors: [],
        note: ''
      },
      {
        id: 'n2',
        personaId: 'p',
        clue: 'also never',
        targetId: null,
        stratum: 'negative',
        sourceQueryType: 'negative',
        split: 'dev',
        distractors: [],
        note: ''
      }
    ]
    const outputs: ArmClueOutput[] = [
      {
        clueId: 'n1',
        arm: 'rag_strong',
        personaId: 'p',
        ranked: [],
        abstain: true,
        latencyMs: 10,
        llmCalls: 2,
        embedCalls: 1,
        error: 'llm_empty_response',
        cacheHit: false
      },
      {
        clueId: 'n2',
        arm: 'rag_strong',
        personaId: 'p',
        ranked: [],
        abstain: true,
        latencyMs: 10,
        llmCalls: 2,
        embedCalls: 1,
        error: null,
        cacheHit: false
      }
    ]
    const block = computeMetricBlock(clues, outputs)
    expect(block.errorCount).toBe(1)
    expect(block.negativeAbstainRate).toBe(1)
  })

  it('drops out-of-pool rerank ids and counts them (E2 Stage0.2)', () => {
    const pool = new Set(['a', 'b'])
    const parsed = normalizeRerank(
      {
        abstain: false,
        ranking: [
          { id: 'a', score: 0.9 },
          { id: 'evil', score: 0.95 },
          { id: 'b', score: 0.8 }
        ]
      },
      pool
    )
    expect(parsed.ranking.map(r => r.id)).toEqual(['a', 'b'])
    expect(parsed.outOfPoolDiscardCount).toBe(1)
  })

  it('requires abstain boolean after truncated repair (E2 Stage0.3)', () => {
    const repaired = extractJsonObject('{"ranking":[{"id":"a","score":0.1}')
    expect(repaired.repaired).toBe(true)
    expect(() => assertRerankAbstainField(repaired.value, true)).toThrow(
      /llm_rerank_abstain_missing/
    )
    assertRerankAbstainField({ abstain: false, ranking: [] }, true)
  })

  it('traceable quote assertion for memory anchors', () => {
    expect(isTraceableQuote('Hello Wasm bundle size', 'Wasm bundle')).toBe(true)
    expect(isTraceableQuote('Hello Wasm bundle size', 'invented fact')).toBe(false)
  })

  it('holdout frozen identity: n=404 strata + content sha (E3-0)', () => {
    const clues = loadFrozenHoldoutClues()
    expect(clues.length).toBe(HOLDOUT_EXPECTED.n)
    expect(clues.every(c => c.split === 'holdout')).toBe(true)
    expect(countHoldoutStrata(clues)).toEqual(HOLDOUT_EXPECTED.stratumCounts)
    expect(holdoutContentSha256(clues)).toBe(HOLDOUT_EXPECTED.contentSha256)
  })

  it('holdout run meta marks split + holdoutNotRun=false (E3-0)', () => {
    const holdout = buildClueRunSplitMeta('holdout')
    expect(holdout.split).toBe('holdout')
    expect(holdout.holdoutNotRun).toBe(false)
    expect(holdout.kind).toBe('rag-memorysim-e3-holdout')
    const dev = buildClueRunSplitMeta('dev')
    expect(dev.split).toBe('dev')
    expect(dev.holdoutNotRun).toBe(true)
    expect(dev.kind).toBe('rag-memorysim-e2-dev')
  })

  it('validation run meta keeps holdoutNotRun=true and uses validation-v2 kind', () => {
    const validation = buildClueRunSplitMeta('validation')
    expect(validation.split).toBe('validation')
    expect(validation.holdoutNotRun).toBe(true)
    expect(validation.kind).toBe('rag-memorysim-validation-2026-12-07-v2')
  })

  it('cold median excludes cacheHit rows (E2.1-3)', () => {
    const clues: FrozenClue[] = [
      {
        id: 'c1',
        personaId: 'p',
        clue: 'a',
        targetId: 't1',
        stratum: 'exact',
        sourceQueryType: 'concrete',
        split: 'dev',
        distractors: [],
        note: ''
      },
      {
        id: 'c2',
        personaId: 'p',
        clue: 'b',
        targetId: 't2',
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
        ranked: [{ id: 't1', score: 1 }],
        abstain: false,
        latencyMs: 100,
        llmCalls: 0,
        embedCalls: 1,
        error: null,
        cacheHit: true
      },
      {
        clueId: 'c2',
        arm: 'rag_base',
        personaId: 'p',
        ranked: [{ id: 't2', score: 1 }],
        abstain: false,
        latencyMs: 250,
        llmCalls: 0,
        embedCalls: 1,
        error: null,
        cacheHit: false,
        cacheState: { queryEmbedCacheHit: false, parseHostedReuse: 'n/a' }
      }
    ]
    const block = computeMetricBlock(clues, outputs)
    expect(block.medianLatencyMs).toBe(175)
    expect(block.medianColdLatencyMs).toBe(250)
  })

  it('validation-2026-12-07 (v1 historical) manifest sha is reproducible and disjoint from holdout', () => {
    expect(existsSync(VALIDATION_2026_12_07_CLUES_PATH)).toBe(true)
    expect(existsSync(VALIDATION_2026_12_07_MANIFEST_PATH)).toBe(true)
    const manifest = loadValidation20261207Manifest()
    expect(manifest.kind).toBe('rag-memorysim-validation-2026-12-07')
    expect(manifest.validationSeed).toBe(20261207)
    expect(manifest.generationMethod).toBe(VALIDATION_GENERATION_METHOD)
    expect(manifest.generationMethod.includes('no-llm')).toBe(true)
    const integrity = assertValidation20261207Integrity()
    expect(integrity.cluesSha256).toBe(manifest.cluesSha256)
    expect(integrity.holdoutOverlapIds).toBe(0)
    expect(integrity.holdoutOverlapTextHashes).toBe(0)
    expect(manifest.clueCount).toBeGreaterThan(0)
  })

  it('validation-2026-12-07-v2 negatives are short-form and disjoint from holdout', () => {
    expect(existsSync(VALIDATION_2026_12_07_V2_CLUES_PATH)).toBe(true)
    expect(existsSync(VALIDATION_2026_12_07_V2_MANIFEST_PATH)).toBe(true)
    const manifest = loadValidation20261207V2Manifest()
    expect(manifest.kind).toBe('rag-memorysim-validation-2026-12-07-v2')
    expect(manifest.generationMethod).toBe(VALIDATION_V2_GENERATION_METHOD)
    expect(manifest.generationMethod.includes('no-llm')).toBe(true)
    expect(manifest.stratumCounts.negative).toBe(156)
    const integrity = assertValidation20261207V2Integrity()
    expect(integrity.cluesSha256).toBe(manifest.cluesSha256)
    expect(integrity.holdoutOverlapIds).toBe(0)
    expect(integrity.holdoutOverlapTextHashes).toBe(0)
    expect(integrity.nonNegativeDrift).toBe(0)
    expect(integrity.negativeQuality.contentTermsMean).toBeGreaterThanOrEqual(2.5)
    expect(integrity.negativeQuality.contentTermsMean).toBeLessThanOrEqual(4.5)
    expect(integrity.negativeQuality.functionWordFalseCorroborationRate).toBeLessThan(0.2)
  })

  it('Batch 3 coverable predicate requires bookmark+inverted+miss+not score/corroboration', () => {
    const base: CandidateStageRow = {
      clueId: 'c',
      personaId: 'p',
      stratum: 'exact',
      sourceQueryType: 'concrete',
      goldId: 'g',
      goldType: 'bookmark',
      postingHit: false,
      invertedPool: false,
      mergedCandidate: false,
      probeSource: 'inverted',
      keywordScore: 24,
      keywordScoreReach10: true,
      corroborationPass: true,
      finalRank: null,
      missReason: 'not_in_inverted_base'
    }
    expect(isBatch3Coverable(base)).toBe(true)
    expect(isBatch3Coverable({ ...base, goldType: 'text_excerpt' })).toBe(false)
    expect(isBatch3Coverable({ ...base, probeSource: 'scan' })).toBe(false)
    expect(
      isBatch3Coverable({ ...base, missReason: 'score_gate', keywordScoreReach10: false })
    ).toBe(false)
    expect(
      isBatch3Coverable({
        ...base,
        missReason: 'corroboration_gate',
        corroborationPass: false
      })
    ).toBe(false)
  })
})
