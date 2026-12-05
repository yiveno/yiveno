/**
 * 开发集指标聚合：微平均 / persona 宏平均 / 分档 / 原始 query type 子表。
 */

import { meanMrr, meanNdcgAtK, meanRecallAtK, rankOfGold } from '../metrics'
import type { RagMsArmId, RagMsStratum } from './constants'
import type { ArmClueOutput, ArmMetricsReport, FrozenClue, MetricBlock } from './types'

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}

function emptyBlock(): MetricBlock {
  return {
    n: 0,
    recallAt1: null,
    recallAt5: null,
    mrr: null,
    ndcgAt5: null,
    negativeFalseHitRate: null,
    negativeAbstainRate: null,
    positiveFalseAbstainRate: null,
    falseMemoryRescueRate: null,
    medianLatencyMs: null,
    meanLlmCalls: null
  }
}

export function computeMetricBlock(
  clues: readonly FrozenClue[],
  outputs: readonly ArmClueOutput[]
): MetricBlock {
  const byId = new Map(outputs.map(o => [o.clueId, o]))
  const paired = clues
    .map(c => {
      const o = byId.get(c.id)
      return o ? { clue: c, out: o } : null
    })
    .filter((x): x is { clue: FrozenClue; out: ArmClueOutput } => x != null)

  if (paired.length === 0) return emptyBlock()

  const positives = paired.filter(
    p => p.clue.stratum !== 'negative' && p.clue.stratum !== 'false-memory'
  )
  const negatives = paired.filter(p => p.clue.stratum === 'negative')
  const falseMem = paired.filter(p => p.clue.stratum === 'false-memory')

  // 正例：abstain 视为未命中；非 abstain 用 ranked
  const posQueries = positives.map(p => ({
    rankedIds: p.out.abstain ? [] : p.out.ranked.map(r => r.id),
    goldId: p.clue.targetId ?? ''
  }))
  const r1 = meanRecallAtK(posQueries, 1)
  const r5 = meanRecallAtK(posQueries, 5)
  const mrr = meanMrr(posQueries)
  const ndcg = meanNdcgAtK(posQueries, 5)

  const negFalseHits = negatives.filter(p => !p.out.abstain && p.out.ranked.length > 0).length
  const negAbstain = negatives.filter(p => p.out.abstain || p.out.ranked.length === 0).length
  const posFalseAbstain = positives.filter(p => p.out.abstain).length

  // 错误线索救援：false-memory 在非 abstain 的 Top-5 含源目标
  const rescueHits = falseMem.filter(p => {
    if (p.out.abstain) return false
    const target = p.clue.falseMemory?.sourceTargetId ?? p.clue.targetId
    if (!target) return false
    const rank = rankOfGold(
      p.out.ranked.map(r => r.id),
      target
    )
    return rank != null && rank <= 5
  }).length

  return {
    n: paired.length,
    recallAt1: r1.mean,
    recallAt5: r5.mean,
    mrr: mrr.mean,
    ndcgAt5: ndcg.mean,
    negativeFalseHitRate: negatives.length === 0 ? null : negFalseHits / negatives.length,
    negativeAbstainRate: negatives.length === 0 ? null : negAbstain / negatives.length,
    positiveFalseAbstainRate: positives.length === 0 ? null : posFalseAbstain / positives.length,
    falseMemoryRescueRate: falseMem.length === 0 ? null : rescueHits / falseMem.length,
    medianLatencyMs: median(paired.map(p => p.out.latencyMs)),
    meanLlmCalls: paired.reduce((s, p) => s + p.out.llmCalls, 0) / paired.length
  }
}

export function buildArmMetricsReport(
  arm: RagMsArmId,
  clues: readonly FrozenClue[],
  outputs: readonly ArmClueOutput[]
): ArmMetricsReport {
  const byStratum = {} as Record<RagMsStratum, MetricBlock>
  for (const stratum of [
    'exact',
    'semi-vague',
    'vague-associative',
    'false-memory',
    'negative'
  ] as const) {
    byStratum[stratum] = computeMetricBlock(
      clues.filter(c => c.stratum === stratum),
      outputs
    )
  }

  const typeKeys = [...new Set(clues.map(c => c.sourceQueryType))]
  const bySourceQueryType: Record<string, MetricBlock> = {}
  for (const key of typeKeys) {
    bySourceQueryType[key] = computeMetricBlock(
      clues.filter(c => c.sourceQueryType === key),
      outputs
    )
  }

  const personas = [...new Set(clues.map(c => c.personaId))]
  const perPersona: Record<string, MetricBlock> = {}
  for (const personaId of personas) {
    perPersona[personaId] = computeMetricBlock(
      clues.filter(c => c.personaId === personaId),
      outputs
    )
  }
  const personaBlocks = personas.map(p => perPersona[p]!).filter(b => b.n > 0)
  const avg = (pick: (b: MetricBlock) => number | null): number | null => {
    const vals = personaBlocks.map(pick).filter((v): v is number => v != null)
    if (vals.length === 0) return null
    return vals.reduce((a, b) => a + b, 0) / vals.length
  }

  return {
    arm,
    micro: computeMetricBlock(clues, outputs),
    byStratum,
    bySourceQueryType,
    personaMacro: {
      n: personaBlocks.length,
      recallAt1: avg(b => b.recallAt1),
      recallAt5: avg(b => b.recallAt5),
      mrr: avg(b => b.mrr),
      ndcgAt5: avg(b => b.ndcgAt5),
      negativeFalseHitRate: avg(b => b.negativeFalseHitRate),
      negativeAbstainRate: avg(b => b.negativeAbstainRate),
      positiveFalseAbstainRate: avg(b => b.positiveFalseAbstainRate),
      falseMemoryRescueRate: avg(b => b.falseMemoryRescueRate),
      medianLatencyMs: avg(b => b.medianLatencyMs),
      meanLlmCalls: avg(b => b.meanLlmCalls)
    },
    perPersona
  }
}
