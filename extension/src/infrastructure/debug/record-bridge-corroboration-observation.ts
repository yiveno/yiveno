/**
 * DEV：Hybrid 交付后记录本机判定 + 触发聚合探针钩子（零交付行为变更）。
 * 生产 import.meta.env.DEV=false → 整函数空操作。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  aggregateBridgeCorroborationCounts,
  buildBridgeCorroborationObsSnapshot,
  type BridgeCorroborationItemsSource,
  type BridgeCorroborationPoolSourceCounts,
  type BridgeCorroborationSemanticCosSummary,
  type BridgeCorroborationSemanticCosTable,
  type HybridQueryEmbedErrorInfo,
  type HybridQueryEmbedNullDetail,
  type HybridRecallAbortReason
} from '@/core/recall/bridge-corroboration-obs'
import type { NoteMatchSet } from '@/core/recall/note-match'
import type { RecallClueIntent, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { recordBridgeCorroborationDevDecision } from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'
import { invokeBridgeCorroborationProbeHook } from '@/infrastructure/dev-hooks/bridge-corroboration-probe-hook'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 异步记录最近一次 bridge 佐证观测（本机词集 + telemetry 计数钩子）。
 * 失败只打日志，不抛、不改 Recall 结果。
 * clueEmbeddingText 仅本机 session，严禁进 telemetry 白名单。
 */
export function recordBridgeCorroborationObservation(input: {
  contentTerms: readonly string[]
  bridgeTerms: readonly string[]
  candidates: readonly RecallMatch[]
  result: RecallResult
  strongSemanticItemIds?: ReadonlySet<string>
  objectTypes?: readonly RecallObjectType[]
  matchesObjectType?: (item: MemoryItem, objectType: RecallObjectType) => boolean
  semanticSimilarityById?: ReadonlyMap<string, number>
  noteMatches?: NoteMatchSet
  /** DEV：入池来源聚合计数（keyword/semantic/other × bookmark/excerpt） */
  poolSourceCounts?: BridgeCorroborationPoolSourceCounts
  /** DEV：listForKeywordRecall items 盘点 */
  itemsSource?: BridgeCorroborationItemsSource
  itemsTotal?: number
  itemsBookmarkCount?: number
  itemsExcerptCount?: number
  itemsBookmarkTitles?: readonly string[]
  itemsBookmarkTitlesTruncated?: number
  /** DEV：语义 cos 全表（复用融合已算分数） */
  semanticCosTable?: BridgeCorroborationSemanticCosTable
  /** DEV：Hybrid 早退原因 */
  hybridAbortReason?: HybridRecallAbortReason
  queryEmbedDetail?: HybridQueryEmbedNullDetail
  queryEmbedError?: HybridQueryEmbedErrorInfo
  semanticCosSummary?: BridgeCorroborationSemanticCosSummary
  /**
   * 关键词降级写入：合并保留同轮 hybrid 观测（cos/原因/摘要）。
   * hybrid 早退与成功路径勿开。
   */
  mergeHybridObservation?: boolean
  /** 与交付同口径 df（content∪bridge） */
  termDocumentFrequency?: ReadonlyMap<string, number>
  corpusDocumentCount?: number
  /** DEV 死因九字段（本机 session） */
  rawIntent?: RecallClueIntent | null
  resolvedIntent?: RecallClueIntent | null
  gateA?: string | null
  typeAnchor?: RecallObjectType
  clueEmbeddingText?: string
  a0Outcome?: string
  saneOutcome?: string
  adjudicateOutcome?: string
  finalOutcome?: string
}): void {
  if (!import.meta.env.DEV) {
    return
  }
  void (async () => {
    try {
      const snapshot = buildBridgeCorroborationObsSnapshot(input)
      await recordBridgeCorroborationDevDecision({
        ...snapshot,
        ...(input.mergeHybridObservation ? { mergeHybridObservation: true } : {})
      })
      const counts = aggregateBridgeCorroborationCounts(snapshot)
      invokeBridgeCorroborationProbeHook(counts)
    } catch (error) {
      logger.warn('DevProbe', 'bridge 佐证观测记录失败', { error })
    }
  })()
}
