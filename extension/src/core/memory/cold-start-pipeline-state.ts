import { z } from 'zod'

export {
  COLD_START_PIPELINE_STORAGE_KEY,
  COLD_START_PIPELINE_VERSION,
  getColdStartOverallPercent,
  getColdStartProgressDisplay,
  shouldShowColdStartGate,
  shouldShowColdStartPostReleaseBanner,
  type ColdStartPipelineState,
  type ColdStartReleaseReason
} from '@/core/memory/cold-start-pipeline-state-model'

/** 当前所处阶段。 */
export const ColdStartStageSchema = z.enum([
  'idle', // 未开始
  'import', // 导入 Chrome 书签原料
  'rules', // 本地规则 enrichment 全量
  'ai', // embed + LLM 尽力
  'done' // 已放行（含 best-effort / 迁移）
])

/** 放行原因（调试 + UI 弱提示；超时等为占位可调）。 */
export const ColdStartReleaseReasonSchema = z.enum([
  'completed', // 已登录且 AI 尽力短窗走完
  'local_ready', // 未登录：import+规则本地质量门禁完成（产品：本地可用无须登录）
  'ai_best_effort_timeout', // AI 阶段占位超时后放行
  'ai_skipped_no_auth', // 兼容旧落盘；语义同 local_ready
  'ai_skipped_empty', // 已登录但无需 AI 补齐
  'import_failed', // 导入失败仍放行，避免卡死
  'migrated_existing', // 存量用户已完成导入，不重弹门禁
  'ingest_disabled' // 用户关闭书签灌库
])

export const ColdStartPipelineStateSchema = z.object({
  version: z.number().int().positive(),
  status: z.enum([
    'pending', // 待跑
    'running', // 进行中（门禁应展示）
    'ready', // 已放行
    'failed' // 硬失败（少见；仍可带 releaseReason 放行）
  ]),
  stage: ColdStartStageSchema,
  /** 书签导入子进度。 */
  importImportedCount: z.number().int().nonnegative(),
  importTotalCount: z.number().int().nonnegative().optional(),
  /** 规则 enrichment 子进度。 */
  rulesScanned: z.number().int().nonnegative(),
  rulesUpdated: z.number().int().nonnegative(),
  /** AI 尽力子进度（占位可调）。 */
  aiEmbedAttempted: z.number().int().nonnegative(),
  aiEmbedWritten: z.number().int().nonnegative(),
  aiLlmEnqueued: z.number().int().nonnegative(),
  releaseReason: ColdStartReleaseReasonSchema.optional(),
  startedAt: z.string().datetime().optional(),
  readyAt: z.string().datetime().optional(),
  /** 调试用；UI 不得作为主文案。 */
  error: z.string().optional()
})
