/**
 * 容量压测 harness 批 1：确定性、配额、机制、阈值预注册。
 * 全量设计点带向量跑 CLI；本文件用 skipEmbeddings / 限流保 CI。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CAPACITY_FROZEN } from './frozen-hashes'
import {
  assertClueSetQuotas,
  countUnboundPositiveTargets,
  generateCapacityCluePlan,
  generateCapacityClueSet
} from './clue-generate'
import { generateCapacityCorpus } from './corpus-generate'
import { CAPACITY_EMBEDDING_DIM, CAPACITY_SEED } from './constants'
import { capacityItemEmbedding } from './embeddings'
import { generateCapacityPropositions } from './propositions'
import { runCapacityHarness } from './run-harness'
import { exportStripEmbeddingsOk, paginatePullAllItems } from './sync-export-mech'
import { evaluateDesignGates } from './thresholds'

vi.mock('@/infrastructure/storage/user-settings-storage', () => ({
  getUserSettings: vi.fn(async () => ({
    recallOutcomePairSoftAdjustEnabled: false
  }))
}))

vi.mock('@/infrastructure/storage/recall-outcome-pairs-storage', () => ({
  listRecallOutcomePairs: vi.fn(async () => [])
}))

describe('capacity-harness', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('同 seed 语料内容哈希冻结且可复现', () => {
    const a = generateCapacityCorpus({ ladderId: 'baseline_1k', skipEmbeddings: true })
    const b = generateCapacityCorpus({ ladderId: 'baseline_1k', skipEmbeddings: true })
    expect(a.contentHash).toBe(b.contentHash)
    expect(a.contentHash).toBe(CAPACITY_FROZEN.baseline_1k.corpusHash)
    expect(a.seed).toBe(CAPACITY_SEED)
    expect(a.stats.clusterBucketShares.top5).toBeCloseTo(0.5, 5)
    expect(a.stats.clusterBucketShares.mid15).toBeCloseTo(0.3, 5)
    expect(a.stats.clusterBucketShares.longTail).toBeCloseTo(0.2, 5)
    expect(a.stats.nearDupRate).toBeGreaterThanOrEqual(0.1)
    expect(a.stats.nearDupRate).toBeLessThanOrEqual(0.15)
    expect(a.stats.oldRatio).toBeGreaterThanOrEqual(0.85)
  })

  it('设计点语料哈希冻结', () => {
    const d = generateCapacityCorpus({ ladderId: 'design', skipEmbeddings: true })
    expect(d.contentHash).toBe(CAPACITY_FROZEN.design.corpusHash)
    expect(d.stats.excerptCount).toBe(5000)
    expect(d.stats.bookmarkCount).toBe(15000)
  })

  it('线索计划跨阶梯同哈希；配额与硬负例达标', () => {
    const plan = generateCapacityCluePlan(CAPACITY_SEED)
    expect(plan.hash).toBe(CAPACITY_FROZEN.cluePlanHash)
    const a = generateCapacityClueSet(
      generateCapacityCorpus({ ladderId: 'baseline_1k', skipEmbeddings: true })
    )
    const d = generateCapacityClueSet(
      generateCapacityCorpus({ ladderId: 'design', skipEmbeddings: true })
    )
    assertClueSetQuotas(a)
    assertClueSetQuotas(d)
    expect(a.planHash).toBe(d.planHash)
    expect(countUnboundPositiveTargets(a)).toBe(0)
    expect(countUnboundPositiveTargets(d)).toBe(0)
  })

  it('命题两态：全覆盖与最近 30% 摘录', () => {
    const corpus = generateCapacityCorpus({ ladderId: 'baseline_1k', skipEmbeddings: true })
    const full = generateCapacityPropositions({
      corpus,
      mode: 'full',
      skipEmbeddings: true
    })
    const uneven = generateCapacityPropositions({
      corpus,
      mode: 'uneven',
      skipEmbeddings: true
    })
    expect(full.hash).toBe(CAPACITY_FROZEN.baseline_1k.propositionFullHash)
    expect(uneven.hash).toBe(CAPACITY_FROZEN.baseline_1k.propositionUnevenHash)
    expect(full.excerptCoverage).toBe(1)
    expect(uneven.excerptCoverage).toBeCloseTo(0.3, 5)
  })

  it('fake embedding 维数为生产 1024', () => {
    const v = capacityItemEmbedding('capacity-cluster::top-retrieval', 'aspect-0-retrieval')
    expect(v).toHaveLength(CAPACITY_EMBEDDING_DIM)
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0))
    expect(norm).toBeCloseTo(1, 5)
  })

  it('同步分页拉全 + 导出剥向量机制', () => {
    const corpus = generateCapacityCorpus({ ladderId: 'baseline_1k', skipEmbeddings: true })
    const excerpts = corpus.items.filter(i => i.type === 'text_excerpt')
    const pulled = paginatePullAllItems(excerpts, { pageSize: 100, expectedCount: excerpts.length })
    expect(pulled).toHaveLength(excerpts.length)
    // 注入假向量再剥
    const withEmb = excerpts.map(item => ({
      ...item,
      clues: {
        ...item.clues,
        embedding: [1, 2, 3],
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDim: 3
      }
    }))
    const { ok, residualWithEmbedding } = exportStripEmbeddingsOk(withEmb)
    expect(ok).toBe(true)
    expect(residualWithEmbedding).toBe(0)
  })

  it('阈值预注册：故意跌破时判不过（禁止事后改阈值）', () => {
    const gates = evaluateDesignGates({
      baselinePoolRate: 0.9,
      designPoolRate: 0.8,
      baselineR5: 0.8,
      designR5: 0.7,
      baselineNegFh: 0.05,
      designNegFh: 0.2,
      baselineEchoTop1: 0.9,
      designEchoTop1: 0.8,
      designEchoFalseDisturb: 0.2,
      designEchoP95Ms: 120,
      designRecallP50Ms: 80,
      designRecallP95Ms: 200,
      designPeakHeapMb: 200,
      oomCount: 1
    })
    expect(gates.every(g => g.passed)).toBe(false)
    expect(gates.find(g => g.id === 'pool_rate_drop')?.passed).toBe(false)
    expect(gates.find(g => g.id === 'negfh_abs')?.passed).toBe(false)
    expect(gates.find(g => g.id === 'oom')?.passed).toBe(false)
  })

  it('小样本带向量 harness 冒烟（限流）', async () => {
    const report = await runCapacityHarness({
      seed: CAPACITY_SEED,
      recallLimit: 8,
      echoLimit: 4,
      baselineOnly: true
    })
    expect(report.baseline.itemCount).toBe(1000)
    expect(report.baseline.recall.n).toBe(8)
    expect(report.baseline.echo.n).toBe(4)
    expect(report.baseline.corpusHash).toBe(CAPACITY_FROZEN.baseline_1k.corpusHash)
    expect(report.baseline.planHash).toBe(CAPACITY_FROZEN.cluePlanHash)
    expect(report.embedding.dim).toBe(1024)
    expect(report.disclaimer).toContain('不等于真实用户分布')
    // 共享索引后 idb/deser 应为 0
    const parts = report.baseline.recall.latency.p50Parts
    expect(parts?.idbReadMs).toBe(0)
    expect(parts?.deserMs).toBe(0)
  }, 120_000)
})
