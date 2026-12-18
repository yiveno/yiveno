/**
 * Recall TTE 埋点 schema（§5.9 · §5.10.3）。
 * 类型与纯函数见 `recall-telemetry-model.ts`（无 Zod，供 Side Panel 首帧）。
 */

import { z } from 'zod'

import { RECALL_TELEMETRY_EVIDENCE_ANCHOR_MAX_CHARS } from '@/core/recall/recall-telemetry-model'
import type { RecallTelemetryEvent } from '@/core/recall/recall-telemetry-model'

export {
  RECALL_TELEMETRY_EVIDENCE_ANCHOR_MAX_CHARS,
  previewRecallClue,
  scoreRecallEvidenceEcs,
  type RecallPipelineTiming,
  type RecallTelemetryEvent
} from '@/core/recall/recall-telemetry-model'

/** Recall 流水线分段耗时（理解 vs 检索 vs 后处理）。 */
export const RecallPipelineTimingSchema = z.object({
  /** 线索理解（LLM / 规则 parse）毫秒 */
  understandMs: z.number().int().nonnegative(),
  /** 候选加载（IndexedDB / 倒排本地）毫秒；不含网络 embed */
  candidateLoadMs: z.number().int().nonnegative(),
  /** 排序 / Hybrid 融合 / 折叠毫秒 */
  retrieveMs: z.number().int().nonnegative(),
  /** 追问 / Narrow 举例等后处理毫秒 */
  postProcessMs: z.number().int().nonnegative().optional(),
  /** 查询向量 / 语义命题 embed 网络毫秒（与 candidateLoadMs 分计） */
  queryEmbedMs: z.number().int().nonnegative().optional(),
  /** 流水线总毫秒（含上述分段） */
  totalMs: z.number().int().nonnegative(),
  /** 理解来源：llm | rules | … */
  understandSource: z.string().optional(),
  /** 是否走 Hybrid 融合 */
  usedHybrid: z.boolean().optional(),
  /** 内容佐证空窗后是否做过一次时间 soft 回退（ADR-011 例外） */
  timeSoftReopen: z.boolean().optional(),
  /** Gate A+ 非召回门处置（不记 clue） */
  nonRecallGate: z
    .enum(['short_circuit', 'bypass_vault_hit', 'bypass_behavior_follow_up', 'n/a'])
    .optional(),
  /** vault-hit 豁免后是否打捞补主题词 */
  topicTermsSalvaged: z.boolean().optional(),
  /** 检索词面数（不记词面本身） */
  retrievalTermCount: z.number().int().nonnegative().optional()
})

/** 遥测事件公共头。 */
const telemetryBaseSchema = z.object({
  /** 一次找会话 / 任务 id */
  taskId: z.uuid(),
  /** 本轮请求追踪 id */
  traceId: z.uuid(),
  /** 事件时间（ISO） */
  at: z.iso.datetime()
})

/** 可见进展峰值阶段（体验度量 · 非 §5.9 TTE KPI）。 */
export const RecallWaitPeakStageSchema = z.enum([
  'understanding', // 理解印象
  'narrowing', // 库内收窄
  'checking' // 核对最接近
])

/** 等待中放弃原因（体验 · 与 TTE 分计）。 */
export const RecallWaitAbandonReasonSchema = z.enum([
  'panel_close', // 关 Side Panel
  'new_find', // 新找清空线程
  'superseded_clue' // 等待中改发另一条 clue
])

/** 可见进展快照（放弃 / 出结果时附带）。 */
export const RecallWaitProgressSnapshotSchema = z.object({
  /** 是否已揭示进度文案（过 500ms 门槛） */
  progressRevealed: z.boolean(),
  /** 本轮等待已过毫秒 */
  waitElapsedMs: z.number().int().nonnegative(),
  /** 等待期间到达的最高阶段 */
  peakStage: RecallWaitPeakStageSchema.optional(),
  /**
   * understanding 等待梯级 1–4（§7.0）。
   * 1=初文案；2≥4s；3≥8s；4≥10s 软预期 rules_fallback
   */
  understandingTier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional()
})

/**
 * TTE 七事件 + 体验 `wait_abandoned`（§5.9 最小埋点 ∪ §7.0 可见进展度量）。
 * `wait_abandoned` **不得**计入 Success@180 / TTE 达标。
 * `dreaming_note_hit` 是 Dreaming 观察事件（Phase 4），与 TTE 分计，不改现有事件 schema。
 * `capture_echo_*` 是保存时回响观察事件（与 TTE 分计；点开率 = open_clicked / shown）。
 */
export const RecallTelemetryEventSchema = z.discriminatedUnion('type', [
  telemetryBaseSchema.extend({
    type: z.literal('clue_submitted'),
    cluePreview: z.string().max(120)
  }),
  telemetryBaseSchema.extend({
    type: z.literal('clue_refined'),
    cluePreview: z.string().max(120),
    priorCluePreview: z.string().max(120).optional()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('result_rendered'),
    outcome: z.enum([
      'top_pick', // 有 Top Pick 建议
      'need_a_clue', // 弱邻域，需补线索
      'no_match' // 无命中
    ]),
    resultCount: z.number().int().nonnegative(),
    pipelineTiming: RecallPipelineTimingSchema.optional(),
    /** 可见进展快照（体验 A/B；可选） */
    waitProgress: RecallWaitProgressSnapshotSchema.optional()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('evidence_visible'),
    memoryItemId: z.uuid(),
    rank: z.number().int().nonnegative(),
    ecs: z.number().int().min(0).max(5),
    reasonCodes: z.array(z.string()).optional(),
    /** 可见证据锚点预览（摘录/标题）；写入前须 ≤ 上限 */
    anchor: z.string().max(RECALL_TELEMETRY_EVIDENCE_ANCHOR_MAX_CHARS).optional()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('source_opened'),
    memoryItemId: z.uuid(),
    rank: z.number().int().nonnegative().optional()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('user_confirmed'),
    label: z.enum([
      'target', // 目标条目
      'none_in_results', // 以上都不是
      'absent', // 库内没有
      'unknown' // 未知
    ]),
    confidence: z
      .enum([
        'strong', // 强
        'medium_high', // 中高
        'medium', // 中
        'medium_low' // 中低
      ])
      .optional(),
    source: z.enum([
      'mark', // 兼容旧落盘；不再由 UI 产生
      'dismiss', // dismiss
      'no_match', // no_match 出口
      'exit_prompt', // 出口条
      'settled_single', // C1 单条 settled
      'settled_last', // C2 末条 settled
      'copy', // 复制等弱确认
      'open_confirm', // 点击打开即确认
      'unresolved' // 未决议
    ]),
    memoryItemId: z.uuid().optional()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('dreaming_note_hit'),
    noteId: z.string(),
    sourceMemoryItemId: z.uuid(),
    rank: z.number().int().nonnegative(),
    matchedTermsCount: z.number().int().nonnegative(),
    soleCorroboration: z.boolean(),
    /** Phase 4.1：字面 / 语义；旧事件可缺省。 */
    matchKind: z.enum(['literal', 'semantic']).optional(),
    /**
     * 语义相似度分桶（仅 semantic）：`lt_0.50` / `0.50_0.60` / … / `ge_0.80`。
     * 不写原始浮点，便于聚合且降敏。
     */
    semanticScoreBucket: z.string().min(1).optional()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('task_timeout'),
    timeoutMs: z.number().int().positive()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('wait_abandoned'),
    reason: RecallWaitAbandonReasonSchema,
    waitProgress: RecallWaitProgressSnapshotSchema
  }),
  telemetryBaseSchema.extend({
    type: z.literal('capture_echo_shown'),
    memoryItemId: z.uuid(),
    /** 命中档：附注 / 摘录词面 / 静默书签强匹配 */
    echoTier: z.enum([
      'noted', // 带附注
      'excerpt', // 主动摘录
      'silent_bookmark' // 静默书签强匹配
    ])
  }),
  telemetryBaseSchema.extend({
    type: z.literal('capture_echo_open_clicked'),
    memoryItemId: z.uuid()
  }),
  telemetryBaseSchema.extend({
    type: z.literal('selection_find_clicked'),
    /** 普通划词 / 框选确认层；不含选区或 clue 文本 */
    source: z.enum([
      'selection', // 普通划词工具条
      'region_confirm' // 框选确认层
    ])
  }),
  telemetryBaseSchema.extend({
    type: z.literal('sane_fusion'),
    /** 是否触发 A1（不记 clue 原文） */
    triggered: z.boolean(),
    status: z.enum([
      'pending', // A0 已交付
      'applied', // 已并入 / abstain 门生效
      'skipped', // 未触发
      'fallback' // 超时/失败回落
    ]),
    mode: z
      .enum([
        'fuse', // S4 融合
        'abstain_empty', // 诚实空
        'abstain_keep_top1', // 仅 top1
        'a0_only' // 未并入 A1
      ])
      .nullable(),
    abstain: z.boolean(),
    keywordLeaderProtected: z.boolean(),
    latencyMs: z.number().int().nonnegative().nullable(),
    latencyBucket: z
      .enum(['b0_299', 'b300_599', 'b600_999', 'b1000_1499', 'b1500_plus'])
      .nullable(),
    fallbackReason: z.string().max(120).nullable()
  })
])

/** 校验单条 TTE 事件。 */
export function parseRecallTelemetryEvent(value: unknown): RecallTelemetryEvent {
  return RecallTelemetryEventSchema.parse(value) as RecallTelemetryEvent
}
