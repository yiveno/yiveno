/**
 * rag-memorysim E1 类型（仅 harness）。
 */

import type { RagMsArmId, RagMsFalseMemoryTransform, RagMsStratum } from './constants'
import type { UserSimClueType } from '../user-sim/generate'

/** 统一臂输出：每线索最多 10 条 + 置信度 + abstain。 */
export type ArmRankedHit = {
  id: string
  score: number
}

export type ArmClueOutput = {
  clueId: string
  arm: RagMsArmId
  personaId: string
  ranked: ArmRankedHit[]
  abstain: boolean
  latencyMs: number
  llmCalls: number
  embedCalls: number
  error: string | null
  /** E1-07：Strong 行必须带冻结配置 id；缺省/不匹配 → 作废不可复用 */
  strongConfigId?: string
  /**
   * E2 Stage0.4：本行是否为缓存命中（embed/LLM 查询路径无网络）。
   * true → 不计入冷查询中位延迟。
   */
  cacheHit?: boolean
  /** E2 Stage0.4：Yiveno-Current 理解源（llm / rules_fallback / …） */
  understandSource?: string
  /** E2 Stage0.2：rerank 池外 ID 丢弃计数 */
  outOfPoolDiscardCount?: number
  /**
   * E2.1-3：可核查缓存状态（Yiveno / base / core）。
   * parseHostedReuse：hosted 理解结果是否本地可证复用；无法观测 → unverifiable。
   */
  cacheState?: {
    queryEmbedCacheHit: boolean | null
    parseHostedReuse: 'hit' | 'miss' | 'unverifiable' | 'n/a'
    llmCacheHit?: boolean | null
  }
}

/** 冻结线索。 */
export type FrozenClue = {
  id: string
  personaId: string
  clue: string
  /** 金标目标；negative / false-memory 救援仍带源目标供救援率，negative 期望无命中 */
  targetId: string | null
  stratum: RagMsStratum
  /** 原始 user-sim type；false-memory 为源 type */
  sourceQueryType: UserSimClueType | 'false_memory'
  split: 'dev' | 'holdout'
  /** 负例近邻干扰 id（可空） */
  distractors: string[]
  falseMemory?: {
    transform: RagMsFalseMemoryTransform
    sourceClueId: string
    /** 源正例目标；救援率用 */
    sourceTargetId: string
  }
  note: string
}

export type FrozenCorpusItemRef = {
  personaId: string
  itemCount: number
  file: string
  sha256: string
}

export type RagMsManifest = {
  schemaVersion: 1
  kind: 'rag-memorysim-e1'
  createdAt: string
  codeHead: string
  corpusSeed: number
  endIso: string
  splitSeed: number
  embedModel: string
  llmModel: string
  llmTemperature: number
  corpusFiles: FrozenCorpusItemRef[]
  cluesDevSha256: string
  cluesHoldoutSha256: string
  cluesDevPath: string
  cluesHoldoutPath: string
  stratumCountsDev: Record<RagMsStratum, number>
  stratumCountsHoldout: Record<RagMsStratum, number>
  falseMemoryTransformCounts: Record<RagMsFalseMemoryTransform, number>
  falseMemoryRules: Record<RagMsFalseMemoryTransform, string>
  stratumMapping: Record<string, string>
  armParams: Record<string, unknown>
  prompts: {
    ragStrongRewrite: string
    ragStrongRerank: string
  }
  yivenoCurrentAllowedExclusions: string[]
  yivenoCurrentRequiredInPipeline: string[]
  embedCachePath: string
  embedCacheSha256: string | null
  embedCacheCommand: string
  ragBaseAbstainCalibration: {
    method: string
    threshold: number | null
    heldOutUnused: true
    details: unknown
  }
  notes: string[]
  /** E2 Stage0.5 */
  harnessContentSha256?: string
  finalHead?: string
  recallProdUnchanged?: {
    baselineHead: string
    finalHead: string
    unchanged: boolean
    changedPaths: string[]
    command: string
  }
  /** E2 Stage1：语义复用 / MemorySim 声明 */
  e2ArmDeclarations?: Record<string, unknown>
}

export type MetricBlock = {
  n: number
  recallAt1: number | null
  recallAt5: number | null
  mrr: number | null
  ndcgAt5: number | null
  negativeFalseHitRate: number | null
  negativeAbstainRate: number | null
  positiveFalseAbstainRate: number | null
  falseMemoryRescueRate: number | null
  medianLatencyMs: number | null
  /** E2 Stage0.4：非缓存命中行的中位延迟 */
  medianColdLatencyMs: number | null
  meanLlmCalls: number | null
  /** E2 Stage0.1：error 非空行数 */
  errorCount: number
}

export type ArmMetricsReport = {
  arm: RagMsArmId
  micro: MetricBlock
  byStratum: Record<RagMsStratum, MetricBlock>
  bySourceQueryType: Record<string, MetricBlock>
  personaMacro: MetricBlock
  perPersona: Record<string, MetricBlock>
}
