/**
 * 容量指标聚合：复用 eval/metrics 的 R@K；negFH / 入池率 / 延迟分位与既有口径对齐。
 */

import { percentile } from '@yiveno/probe'
import { meanRecallAtK } from '../metrics'
import type { CapacityRecallClue } from './clue-generate'
import type {
  CapacityEchoCaseOut,
  CapacityLatencyParts,
  CapacityRecallCaseOut
} from './hybrid-runner'

export type CapacityRecallMetrics = {
  n: number
  poolRate: number | null
  recallAt1: number | null
  recallAt5: number | null
  negativeFalseHitRate: number | null
  negativeAbstainRate: number | null
  latency: {
    p50TotalMs: number | null
    p95TotalMs: number | null
    p50Parts: CapacityLatencyParts | null
    p95Parts: CapacityLatencyParts | null
  }
  errorCount: number
}

export type CapacityEchoMetrics = {
  n: number
  anchoredTop1Rate: number | null
  falseDisturbRate: number | null
  p50Ms: number | null
  p95Ms: number | null
}

function partsAt(rows: CapacityLatencyParts[], p: number): CapacityLatencyParts | null {
  if (rows.length === 0) return null
  const pick = (key: keyof CapacityLatencyParts): number => {
    const sorted = rows.map(r => r[key]).sort((a, b) => a - b)
    return percentile(sorted, p)
  }
  return {
    idbReadMs: pick('idbReadMs'),
    deserMs: pick('deserMs'),
    keywordMs: pick('keywordMs'),
    cosineMs: pick('cosineMs'),
    fusionMs: pick('fusionMs'),
    totalMs: pick('totalMs')
  }
}

export function aggregateRecallMetrics(
  clues: readonly CapacityRecallClue[],
  outputs: readonly CapacityRecallCaseOut[]
): CapacityRecallMetrics {
  const byId = new Map(outputs.map(o => [o.clueId, o]))
  const paired = clues
    .map(c => {
      const o = byId.get(c.id)
      return o ? { clue: c, out: o } : null
    })
    .filter((x): x is { clue: CapacityRecallClue; out: CapacityRecallCaseOut } => x != null)

  const positives = paired.filter(
    p => p.clue.stratum !== 'negative' && p.clue.stratum !== 'false_memory'
  )
  // false_memory 计入正例 R@K（目标仍存在）
  const rankedPositives = paired.filter(p => p.clue.stratum !== 'negative')
  const negatives = paired.filter(p => p.clue.stratum === 'negative')

  const poolEligible = rankedPositives.filter(p => p.clue.targetId)
  const poolHits = poolEligible.filter(p => p.out.inPool).length

  const posQueries = rankedPositives.map(p => ({
    rankedIds: p.out.abstain ? [] : p.out.rankedIds,
    goldId: p.clue.targetId ?? ''
  }))
  const r1 = meanRecallAtK(posQueries, 1)
  const r5 = meanRecallAtK(posQueries, 5)

  const negFalseHits = negatives.filter(p => !p.out.abstain && p.out.rankedIds.length > 0).length
  const negAbstain = negatives.filter(p => p.out.abstain || p.out.rankedIds.length === 0).length

  const lats = paired.map(p => p.out.latency)
  const totals = lats.map(l => l.totalMs).sort((a, b) => a - b)

  return {
    n: paired.length,
    poolRate: poolEligible.length === 0 ? null : poolHits / poolEligible.length,
    recallAt1: r1.mean,
    recallAt5: r5.mean,
    negativeFalseHitRate: negatives.length === 0 ? null : negFalseHits / negatives.length,
    negativeAbstainRate: negatives.length === 0 ? null : negAbstain / negatives.length,
    latency: {
      p50TotalMs: totals.length ? percentile(totals, 0.5) : null,
      p95TotalMs: totals.length ? percentile(totals, 0.95) : null,
      p50Parts: partsAt(lats, 0.5),
      p95Parts: partsAt(lats, 0.95)
    },
    errorCount: paired.filter(p => p.out.error).length
  }
}

export function aggregateEchoMetrics(outputs: readonly CapacityEchoCaseOut[]): CapacityEchoMetrics {
  const anchored = outputs.filter(o => o.kind === 'anchored')
  const novel = outputs.filter(o => o.kind === 'novel')
  const lats = outputs.map(o => o.latencyMs).sort((a, b) => a - b)
  return {
    n: outputs.length,
    anchoredTop1Rate:
      anchored.length === 0 ? null : anchored.filter(o => o.top1Hit).length / anchored.length,
    falseDisturbRate:
      novel.length === 0 ? null : novel.filter(o => o.falseDisturb).length / novel.length,
    p50Ms: lats.length ? percentile(lats, 0.5) : null,
    p95Ms: lats.length ? percentile(lats, 0.95) : null
  }
}

/** 粗定位掉分阶段（只报告，不修产品码）。 */
export type DropStage =
  | 'posting_truncation' // 倒排/词面池截断
  | 'semantic_crowd' // 语义近邻拥挤
  | 'fusion_rank' // 融合排序
  | 'proposition_coverage' // 命题覆盖不均
  | 'unknown'

export function diagnoseRecallDrop(input: {
  baseline: CapacityRecallMetrics
  design: CapacityRecallMetrics
  designOutputs: readonly CapacityRecallCaseOut[]
  clues: readonly CapacityRecallClue[]
}): { stages: DropStage[]; evidence: string[] } {
  const stages: DropStage[] = []
  const evidence: string[] = []
  const poolDrop = (input.baseline.poolRate ?? 0) - (input.design.poolRate ?? 0)
  const r5Drop = (input.baseline.recallAt5 ?? 0) - (input.design.recallAt5 ?? 0)

  if (poolDrop > 0.03) {
    stages.push('posting_truncation')
    evidence.push(
      `入池率跌 ${poolDrop.toFixed(4)}：更可能词面池/语义 K 截断（HYBRID_KEYWORD_POOL=100 / semantic K=24）`
    )
  }

  const designMissInPool = input.clues.filter(c => {
    if (!c.targetId || c.stratum === 'negative') return false
    const o = input.designOutputs.find(x => x.clueId === c.id)
    return o != null && o.inPool && !o.rankedIds.slice(0, 5).includes(c.targetId)
  }).length
  if (r5Drop > 0.03 && designMissInPool > 0) {
    stages.push('fusion_rank')
    evidence.push(`入池未进 Top5 共 ${designMissInPool}：偏向融合排序拥挤`)
  }

  if (poolDrop > 0.03 && designMissInPool === 0) {
    stages.push('semantic_crowd')
    evidence.push('入池跌但 Top5 条件命中仍在池外：语义近邻拥挤/阈值挤出')
  }

  if (stages.length === 0 && (poolDrop > 0 || r5Drop > 0)) {
    stages.push('unknown')
    evidence.push('有跌幅但未命中明确阶段启发；需人工看逐案')
  }

  // 命题覆盖不均：本批 Recall 主路径未接命题臂时仅作提示位
  if (input.design.poolRate != null && input.baseline.poolRate != null) {
    evidence.push('命题覆盖两态对照见 propositions 指标；Recall 主路径未强制命题臂')
  }

  return { stages: [...new Set(stages)], evidence }
}
