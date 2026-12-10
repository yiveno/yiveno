/**
 * 容量压测 harness 主入口：1k 基线 + 设计点对齐态。
 * 同线索配额结构、同 seed 派生；禁止改阈值迁就结果。
 * 阶段进度写 stdout（flush）；禁止静默长跑。
 */

import {
  CAPACITY_LADDER,
  CAPACITY_PROPOSITION_MODES,
  CAPACITY_SEED,
  type CapacityLadderId,
  type CapacityPropositionMode
} from './constants'
import {
  assertClueSetQuotas,
  generateCapacityClueSet,
  type CapacityRecallClue
} from './clue-generate'
import { generateCapacityCorpus } from './corpus-generate'
import { CAPACITY_EMBEDDING_META } from './embeddings'
import {
  buildCapacityLadderIndex,
  runCapacityEchoBatch,
  runCapacityRecallBatch,
  type CapacityEchoCaseOut,
  type CapacityRecallCaseOut
} from './hybrid-runner'
import {
  aggregateEchoMetrics,
  aggregateRecallMetrics,
  diagnoseRecallDrop,
  type CapacityEchoMetrics,
  type CapacityRecallMetrics
} from './metrics'
import { capacityLog, capacityStageEnd, capacityStageStart } from './progress'
import { generateCapacityPropositions } from './propositions'
import { measureCapacityStorage, type CapacityStorageFootprint } from './storage-footprint'
import { runSyncExportMechanism, type CapacitySyncExportMechReport } from './sync-export-mech'
import { evaluateDesignGates, type CapacityGateResult } from './thresholds'

export type CapacityLadderResult = {
  ladderId: CapacityLadderId
  label: string
  corpusHash: string
  clueHash: string
  planHash: string
  itemCount: number
  peakHeapMb: number
  recall: CapacityRecallMetrics
  echo: CapacityEchoMetrics
  storage: CapacityStorageFootprint
  propositionHashes: Record<CapacityPropositionMode, string>
  propositionCoverage: Record<CapacityPropositionMode, number>
  syncExport: CapacitySyncExportMechReport
  recallClues: CapacityRecallClue[]
  recallOutputs: CapacityRecallCaseOut[]
  echoOutputs: CapacityEchoCaseOut[]
  durationMs: number
  stageMs: {
    corpusMs: number
    indexMs: number
    recallMs: number
    echoMs: number
    propsStorageMs: number
  }
}

export type CapacityHarnessReport = {
  seed: number
  embedding: typeof CAPACITY_EMBEDDING_META
  machine: {
    note: string
    heapUsedMbAtStart: number
  }
  baseline: CapacityLadderResult
  design: CapacityLadderResult
  gates: CapacityGateResult[]
  dropDiagnosis: { stages: string[]; evidence: string[] }
  disclaimer: string
  totalDurationMs: number
}

function heapUsedMb(): number {
  if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
    return process.memoryUsage().heapUsed / (1024 * 1024)
  }
  return 0
}

function runLadder(input: {
  ladderId: CapacityLadderId
  seed: number
  recallLimit?: number
  echoLimit?: number
  skipEmbeddings?: boolean
}): CapacityLadderResult {
  const ladderLabel = CAPACITY_LADDER[input.ladderId].label
  const started = Date.now()
  capacityLog(`阶梯开始 · ${ladderLabel}`, { ladderId: input.ladderId })

  const corpusStarted = capacityStageStart(`语料生成 · ${ladderLabel}`)
  const corpus = generateCapacityCorpus({
    ladderId: input.ladderId,
    seed: input.seed,
    ...(input.skipEmbeddings ? { skipEmbeddings: true } : {})
  })
  const corpusMs = Date.now() - corpusStarted
  capacityStageEnd(`语料生成 · ${ladderLabel}`, corpusStarted, {
    itemCount: corpus.items.length,
    corpusHash: corpus.contentHash.slice(0, 12)
  })

  const clues = generateCapacityClueSet(corpus)
  assertClueSetQuotas(clues)

  const indexStarted = Date.now()
  const index = buildCapacityLadderIndex(corpus.items)
  const indexMs = Date.now() - indexStarted

  const propsStorageStarted = Date.now()
  const [propsFull, propsUneven] = CAPACITY_PROPOSITION_MODES.map(mode =>
    generateCapacityPropositions({
      corpus,
      mode,
      seed: input.seed,
      skipEmbeddings: true
    })
  ) as [
    ReturnType<typeof generateCapacityPropositions>,
    ReturnType<typeof generateCapacityPropositions>
  ]
  const storage = measureCapacityStorage({
    items: corpus.items,
    notes: propsFull.notes
  })
  const syncExport = runSyncExportMechanism({
    items: corpus.items,
    excerptTarget: Math.min(5000, corpus.stats.excerptCount)
  })
  const propsStorageMs = Date.now() - propsStorageStarted

  const recallClues = input.recallLimit ? clues.recall.slice(0, input.recallLimit) : clues.recall
  const echoCases = input.echoLimit ? clues.echo.slice(0, input.echoLimit) : clues.echo

  const recallStarted = Date.now()
  const recallOutputs = runCapacityRecallBatch({
    clues: recallClues,
    index,
    label: `Recall · ${ladderLabel}`
  })
  const recallMs = Date.now() - recallStarted

  const echoStarted = Date.now()
  const echoOutputs = runCapacityEchoBatch({
    cases: echoCases,
    items: corpus.items,
    label: `回响专项 · ${ladderLabel}`
  })
  const echoMs = Date.now() - echoStarted

  const peakHeapMb = heapUsedMb()
  capacityLog(`阶梯结束 · ${ladderLabel}`, {
    elapsedMs: Date.now() - started,
    peakHeapMb: Math.round(peakHeapMb * 10) / 10,
    recallP50: recallOutputs.length
      ? Math.round(
          [...recallOutputs.map(o => o.latency.totalMs)].sort((a, b) => a - b)[
            Math.floor(recallOutputs.length / 2)
          ]! * 10
        ) / 10
      : null
  })

  return {
    ladderId: input.ladderId,
    label: ladderLabel,
    corpusHash: corpus.contentHash,
    clueHash: clues.hash,
    planHash: clues.planHash,
    itemCount: corpus.items.length,
    peakHeapMb,
    recall: aggregateRecallMetrics(recallClues, recallOutputs),
    echo: aggregateEchoMetrics(echoOutputs),
    storage,
    propositionHashes: { full: propsFull.hash, uneven: propsUneven.hash },
    propositionCoverage: {
      full: propsFull.excerptCoverage,
      uneven: propsUneven.excerptCoverage
    },
    syncExport,
    recallClues,
    recallOutputs,
    echoOutputs,
    durationMs: Date.now() - started,
    stageMs: { corpusMs, indexMs, recallMs, echoMs, propsStorageMs }
  }
}

export async function runCapacityHarness(input?: {
  seed?: number
  recallLimit?: number
  echoLimit?: number
  skipEmbeddings?: boolean
  baselineOnly?: boolean
}): Promise<CapacityHarnessReport> {
  const seed = input?.seed ?? CAPACITY_SEED
  const totalStarted = Date.now()
  const heapUsedMbAtStart = heapUsedMb()
  capacityLog('harness 开始', {
    seed,
    recallLimit: input?.recallLimit ?? 'all',
    echoLimit: input?.echoLimit ?? 'all',
    baselineOnly: input?.baselineOnly === true
  })

  const shared = {
    seed,
    ...(input?.recallLimit !== undefined ? { recallLimit: input.recallLimit } : {}),
    ...(input?.echoLimit !== undefined ? { echoLimit: input.echoLimit } : {}),
    ...(input?.skipEmbeddings ? { skipEmbeddings: true } : {})
  }

  const baselineStarted = capacityStageStart('1k 基线态')
  const baseline = runLadder({ ladderId: 'baseline_1k', ...shared })
  capacityStageEnd('1k 基线态', baselineStarted, { durationMs: baseline.durationMs })

  let design: CapacityLadderResult
  if (input?.baselineOnly) {
    design = baseline
  } else {
    const designStarted = capacityStageStart('设计点对齐态')
    design = runLadder({ ladderId: 'design', ...shared })
    capacityStageEnd('设计点对齐态', designStarted, { durationMs: design.durationMs })
  }

  const gates = evaluateDesignGates({
    baselinePoolRate: baseline.recall.poolRate,
    designPoolRate: design.recall.poolRate,
    baselineR5: baseline.recall.recallAt5,
    designR5: design.recall.recallAt5,
    baselineNegFh: baseline.recall.negativeFalseHitRate,
    designNegFh: design.recall.negativeFalseHitRate,
    baselineEchoTop1: baseline.echo.anchoredTop1Rate,
    designEchoTop1: design.echo.anchoredTop1Rate,
    designEchoFalseDisturb: design.echo.falseDisturbRate,
    designEchoP95Ms: design.echo.p95Ms,
    designRecallP50Ms: design.recall.latency.p50TotalMs,
    designRecallP95Ms: design.recall.latency.p95TotalMs,
    designPeakHeapMb: design.peakHeapMb,
    oomCount: 0
  })

  const dropDiagnosis = diagnoseRecallDrop({
    baseline: baseline.recall,
    design: design.recall,
    designOutputs: design.recallOutputs,
    clues: design.recallClues
  })

  capacityLog('harness 结束', {
    totalDurationMs: Date.now() - totalStarted,
    gatesPassed: gates.filter(g => g.passed).length,
    gatesTotal: gates.length
  })

  return {
    seed,
    embedding: CAPACITY_EMBEDDING_META,
    machine: {
      note: 'Apple M4 Pro · 24 GB · darwin arm64（Step 0 实测）',
      heapUsedMbAtStart
    },
    baseline,
    design,
    gates,
    dropDiagnosis,
    disclaimer:
      '合成语料与线索由固定 seed 确定性生成；结论为机制证据，明示不等于真实用户分布。Ground truth 未进入 MemoryItem 可见检索字段。',
    totalDurationMs: Date.now() - totalStarted
  }
}

/** 剖析摘要：每线索均耗与构成。 */
export function summarizeLatencyProfile(ladder: CapacityLadderResult): {
  n: number
  avgTotalMs: number
  avgKeywordMs: number
  avgCosineMs: number
  avgFusionMs: number
  p50: CapacityRecallMetrics['latency']['p50Parts']
  p95: CapacityRecallMetrics['latency']['p95Parts']
} {
  const rows = ladder.recallOutputs.map(o => o.latency)
  const n = rows.length
  const sum = (key: keyof (typeof rows)[0]): number => rows.reduce((s, r) => s + r[key], 0)
  return {
    n,
    avgTotalMs: n ? sum('totalMs') / n : 0,
    avgKeywordMs: n ? sum('keywordMs') / n : 0,
    avgCosineMs: n ? sum('cosineMs') / n : 0,
    avgFusionMs: n ? sum('fusionMs') / n : 0,
    p50: ladder.recall.latency.p50Parts,
    p95: ladder.recall.latency.p95Parts
  }
}

export function compactCapacityReport(report: CapacityHarnessReport): unknown {
  const slimLadder = (l: CapacityLadderResult) => ({
    ladderId: l.ladderId,
    label: l.label,
    corpusHash: l.corpusHash,
    clueHash: l.clueHash,
    planHash: l.planHash,
    itemCount: l.itemCount,
    peakHeapMb: l.peakHeapMb,
    recall: l.recall,
    echo: l.echo,
    storage: l.storage,
    propositionHashes: l.propositionHashes,
    propositionCoverage: l.propositionCoverage,
    syncExport: l.syncExport,
    durationMs: l.durationMs,
    stageMs: l.stageMs,
    latencyProfile: summarizeLatencyProfile(l)
  })
  return {
    seed: report.seed,
    embedding: report.embedding,
    machine: report.machine,
    baseline: slimLadder(report.baseline),
    design: slimLadder(report.design),
    gates: report.gates,
    dropDiagnosis: report.dropDiagnosis,
    disclaimer: report.disclaimer,
    totalDurationMs: report.totalDurationMs
  }
}
