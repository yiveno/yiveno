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

/**
 * 综合进度 0–100（阶段权重占位：import 40 / rules 30 / ai 30）。
 * AI 阶段在超时前可不到 100；ready 时恒为 100。
 * idle/pending 仍返回 0；UI 应优先用 getColdStartProgressDisplay，避免与卡住假 0% 混淆。
 */
export function getColdStartOverallPercent(state: ColdStartPipelineState): number {
  if (state.status === 'ready' || state.stage === 'done') {
    return 100
  }

  if (state.stage === 'idle' || state.status === 'pending') {
    return 0
  }

  if (state.stage === 'import') {
    const total = state.importTotalCount
    if (!total || total <= 0) {
      return 5
    }
    return Math.min(40, Math.round((state.importImportedCount / total) * 40))
  }

  if (state.stage === 'rules') {
    // 规则阶段多为整库扫描；无细粒度时落在区间中部
    if (state.rulesScanned > 0) {
      return 55
    }
    return 42
  }

  if (state.stage === 'ai') {
    const written = state.aiEmbedWritten
    const attempted = state.aiEmbedAttempted
    if (attempted > 0) {
      return Math.min(99, 70 + Math.round((written / attempted) * 25))
    }
    if (state.aiLlmEnqueued > 0) {
      return 78
    }
    return 72
  }

  return 0
}

/** 冷启动门禁进度条展示：确定百分比或不确定动画。 */
export type ColdStartProgressDisplay =
  { mode: 'determinate'; percent: number } | { mode: 'indeterminate' }

/**
 * 门禁进度条展示：仅 ready/done 为确定 100%；进行中一律 indeterminate（无假百分比）。
 * getColdStartOverallPercent 数值契约不变（非 Gate 展示用）。
 */
export function getColdStartProgressDisplay(
  state: ColdStartPipelineState
): ColdStartProgressDisplay {
  if (state.status === 'ready' || state.stage === 'done') {
    return { mode: 'determinate', percent: 100 }
  }
  return { mode: 'indeterminate' }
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
