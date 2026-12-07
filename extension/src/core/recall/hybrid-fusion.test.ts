import { describe, expect, it } from 'vitest'

import {
  cosineSimilarity,
  isKeywordLeaderProtected,
  liftSemanticTopInHybridFusion,
  preferKeywordLeaderInHybridFusion,
  rankIdsByCosineToQuery,
  reciprocalRankFusion,
  scoreFromCosineSimilarity,
  sortIdsByRrf
} from '@/core/recall/hybrid-fusion'

describe('cosineSimilarity', () => {
  it('相同单位向量 → 1', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1)
  })

  it('正交 → 0', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0)
  })

  it('维度不一致 → 0', () => {
    expect(cosineSimilarity([1], [1, 0])).toBe(0)
  })
})

describe('reciprocalRankFusion', () => {
  it('两路都靠前的 id 分更高', () => {
    const scores = reciprocalRankFusion([
      ['a', 'b', 'c'],
      ['a', 'c', 'b']
    ])
    expect(scores.get('a')!).toBeGreaterThan(scores.get('b')!)
    expect(scores.get('a')!).toBeGreaterThan(scores.get('c')!)
  })

  it('sortIdsByRrf 返回降序', () => {
    const ordered = sortIdsByRrf([
      ['x', 'y'],
      ['y', 'x']
    ])
    expect(ordered[0]).toBe('x')
  })

  it('关键词池为空时仍保留语义近邻 id', () => {
    expect(sortIdsByRrf([[], ['semantic-only']])).toEqual(['semantic-only'])
  })
})

describe('rankIdsByCosineToQuery', () => {
  it('收入不在关键词池里、但更贴近 query 的条目', () => {
    const query = [1, 0]
    const ranked = rankIdsByCosineToQuery(query, [
      { id: 'keyword-hit', embedding: [0.2, 0.98] },
      { id: 'semantic-only', embedding: [0.99, 0.1] }
    ])
    expect(ranked[0]?.id).toBe('semantic-only')
    expect(ranked.map(entry => entry.id)).toContain('semantic-only')
  })

  it('低于阈值的噪声不入近邻', () => {
    const ranked = rankIdsByCosineToQuery([1, 0], [{ id: 'noise', embedding: [0, 1] }], {
      minSimilarity: 0.28
    })
    expect(ranked).toEqual([])
  })
})

describe('scoreFromCosineSimilarity', () => {
  it('0.4 余弦映射到可过 Top Pick 下限的分数', () => {
    expect(scoreFromCosineSimilarity(0.4)).toBe(20)
  })
})

describe('preferKeywordLeaderInHybridFusion', () => {
  it('词面领先分差够大时拉回融合首位', () => {
    const fused = [
      { id: 'semantic-rival', score: 100 },
      { id: 'keyword-leader', score: 95 }
    ]
    const keyword = [
      { id: 'keyword-leader', score: 92 },
      { id: 'semantic-rival', score: 66 }
    ]
    const ordered = preferKeywordLeaderInHybridFusion(fused, keyword)
    expect(ordered[0]?.id).toBe('keyword-leader')
    expect(ordered[0]!.score).toBeGreaterThan(ordered[1]!.score)
  })

  it('分差不足时不改序', () => {
    const fused = [
      { id: 'a', score: 80 },
      { id: 'b', score: 78 }
    ]
    const keyword = [
      { id: 'b', score: 50 },
      { id: 'a', score: 48 }
    ]
    expect(preferKeywordLeaderInHybridFusion(fused, keyword).map(e => e.id)).toEqual(['a', 'b'])
  })
})

describe('liftSemanticTopInHybridFusion（AG-OPT-03 Batch 3C）', () => {
  it('语义 Top1 被 RRF 压到后位时抬回首位', () => {
    const fused = [
      { id: 'kw-only-a', score: 90 },
      { id: 'kw-only-b', score: 88 },
      { id: 'semantic-leader', score: 70 }
    ]
    const semantic = [
      { id: 'semantic-leader', score: 40 },
      { id: 'kw-only-a', score: 22 }
    ]
    const ordered = liftSemanticTopInHybridFusion(fused, semantic)
    expect(ordered[0]?.id).toBe('semantic-leader')
  })

  it('语义 Top3 抬到不差于语义名次（变体：中位）', () => {
    const fused = [
      { id: 'a', score: 100 },
      { id: 'b', score: 99 },
      { id: 'c', score: 98 },
      { id: 'd', score: 97 },
      { id: 'sem-3', score: 50 }
    ]
    const semantic = [
      { id: 'a', score: 40 },
      { id: 'b', score: 38 },
      { id: 'sem-3', score: 36 }
    ]
    const ordered = liftSemanticTopInHybridFusion(fused, semantic, { topN: 5 })
    expect(ordered.findIndex(e => e.id === 'sem-3')).toBeLessThanOrEqual(2)
  })

  it('已在语义名次内 → 不改序（变体：无增长）', () => {
    const fused = [
      { id: 's1', score: 80 },
      { id: 's2', score: 70 },
      { id: 'other', score: 60 }
    ]
    const semantic = [
      { id: 's1', score: 40 },
      { id: 's2', score: 35 }
    ]
    expect(liftSemanticTopInHybridFusion(fused, semantic).map(e => e.id)).toEqual([
      's1',
      's2',
      'other'
    ])
  })

  it('词面领先者 reservedHead → 语义抬升不挤掉首位（变体：与 keyword leader 共存）', () => {
    const fused = [
      { id: 'keyword-leader', score: 100 },
      { id: 'noise', score: 90 },
      { id: 'semantic-leader', score: 50 }
    ]
    const semantic = [{ id: 'semantic-leader', score: 40 }]
    const ordered = liftSemanticTopInHybridFusion(fused, semantic, {
      reservedHeadId: 'keyword-leader'
    })
    expect(ordered[0]?.id).toBe('keyword-leader')
    expect(ordered[1]?.id).toBe('semantic-leader')
  })

  it('isKeywordLeaderProtected：分差够大才返回 id', () => {
    expect(
      isKeywordLeaderProtected([
        { id: 'lead', score: 40 },
        { id: 'runner', score: 10 }
      ])
    ).toBe('lead')
    expect(
      isKeywordLeaderProtected([
        { id: 'lead', score: 20 },
        { id: 'runner', score: 19 }
      ])
    ).toBeNull()
  })
})
