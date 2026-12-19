/**
 * 冷启动门禁：类型与纯函数（无 Zod）。
 * Schema 仍在 `cold-start-pipeline-state.ts`。
 */

import {
  shouldShowColdStartEnrichmentBatchProgress,
  type ColdStartEnrichmentBatch
} from '@/core/memory/cold-start-enrichment-batch-model'

/** 冷启动三阶段门禁状态（chrome.storage.local）。 */
export const COLD_START_PIPELINE_STORAGE_KEY = 'yiveno.coldStartPipeline' as const

/**
 * 冷启动契约版本。阶段语义大变时递增，触发再跑（存量迁移策略见 pipeline service）。
 */
export const COLD_START_PIPELINE_VERSION = 1

/** 当前所处阶段。 */
export type ColdStartStage = 'idle' | 'import' | 'rules' | 'ai' | 'done'

/** 放行原因（调试 + UI 弱提示；超时等为占位可调）。 */
export type ColdStartReleaseReason =
  | 'completed'
  | 'local_ready'
  | 'ai_best_effort_timeout'
  | 'ai_skipped_no_auth'
  | 'ai_skipped_empty'
  | 'import_failed'
  | 'migrated_existing'
  | 'ingest_disabled'

export type ColdStartPipelineStatus = 'pending' | 'running' | 'ready' | 'failed'

export type ColdStartPipelineState = {
  version: number
  status: ColdStartPipelineStatus
  stage: ColdStartStage
  /** 书签导入子进度。 */
  importImportedCount: number
  importTotalCount?: number | undefined
  /** 规则 enrichment 子进度。 */
  rulesScanned: number
  rulesUpdated: number
  /** AI 尽力子进度（占位可调）。 */
  aiEmbedAttempted: number
  aiEmbedWritten: number
  aiLlmEnqueued: number
  releaseReason?: ColdStartReleaseReason | undefined
  startedAt?: string | undefined
  readyAt?: string | undefined
  /** 调试用；UI 不得作为主文案。 */
  error?: string | undefined
}

/** 是否应展示 Side Panel 全屏门禁。 */
export function shouldShowColdStartGate(state: ColdStartPipelineState | null): boolean {
  if (!state) {
    return false
  }
  return state.status === 'running' || state.status === 'pending'
}

/** 放行后轻条兜底可见窗口（自 readyAt 起；仅 composable 预约刷新用，展示判定不靠 TTL）。 */
export const COLD_START_POST_RELEASE_BANNER_TTL_MS = 5 * 60_000

export type ShouldShowColdStartPostReleaseBannerInput = {
  state: ColdStartPipelineState | null
  /** 当前时间（ms）；可注入便于单测。 */
  nowMs: number
  /** 本会话已对应该次 readyAt 点过关闭。 */
  dismissedReadyAt?: string | null | undefined
  /**
   * 本轮冷启动 LLM enrichment 批次进度。
   * 仅批次驱动：存在且 shouldShowColdStartEnrichmentBatchProgress 为真才展示。
   */
  enrichmentBatch?: ColdStartEnrichmentBatch | null | undefined
}

/**
 * 门禁已放行、主壳可用，且 enrichment 批次仍有可见进度时，展示非阻挡轻条。
 * 禁止挡 Recall；仅批次驱动，无 TTL / 原因集合启发式。
 */
export function shouldShowColdStartPostReleaseBanner(
  input: ShouldShowColdStartPostReleaseBannerInput
): boolean {
  const { state, dismissedReadyAt = null, enrichmentBatch = null } = input
  if (!state || state.status !== 'ready' || state.stage !== 'done') {
    return false
  }

  const readyAt = state.readyAt
  if (!readyAt) {
    return false
  }

  if (dismissedReadyAt && dismissedReadyAt === readyAt) {
    return false
  }

  const readyMs = Date.parse(readyAt)
  if (!Number.isFinite(readyMs)) {
    return false
  }

  if (!enrichmentBatch) {
    return false
  }

  return shouldShowColdStartEnrichmentBatchProgress(enrichmentBatch)
}
