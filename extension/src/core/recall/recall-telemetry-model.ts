/**
 * Recall 遥测类型与纯函数（无 Zod）。
 * Schema / parse 仍在 `recall-telemetry.ts`，供 SW / storage 校验路径使用。
 */

/** Recall 流水线分段耗时（理解 vs 检索 vs 后处理）。 */
export type RecallPipelineTiming = {
  /** 线索理解（LLM / 规则 parse）毫秒 */
  understandMs: number
  /** 候选加载（IndexedDB / 倒排本地）毫秒；不含网络 embed */
  candidateLoadMs: number
  /** 排序 / Hybrid 融合 / 折叠毫秒 */
  retrieveMs: number
  /** 追问 / Narrow 举例等后处理毫秒 */
  postProcessMs?: number | undefined
  /** 查询向量 / 语义命题 embed 网络毫秒（与 candidateLoadMs 分计） */
  queryEmbedMs?: number | undefined
  /** 流水线总毫秒（含上述分段） */
  totalMs: number
  /** 理解来源：llm | rules | … */
  understandSource?: string | undefined
  /** 是否走 Hybrid 融合 */
  usedHybrid?: boolean | undefined
  /** 内容佐证空窗后是否做过一次时间 soft 回退（ADR-011 例外） */
  timeSoftReopen?: boolean | undefined
  /**
   * Gate A+ 非召回门处置（dev / 归因；不记 clue 原文）。
   * - short_circuit：闲聊/问答/指令短路
   * - bypass_vault_hit：库内强词面豁免后继续检索
   * - bypass_behavior_follow_up：行为偏好空跟进豁免
   * - n/a：未触非召回门
   */
  nonRecallGate?:
    | 'short_circuit' // 非召回短路
    | 'bypass_vault_hit' // 库内强词面豁免
    | 'bypass_behavior_follow_up' // 行为偏好跟进豁免
    | 'n/a' // 未触非召回门
    | undefined
  /** Gate A+ vault-hit 豁免后是否打捞补过主题词（不记词面）。 */
  topicTermsSalvaged?: boolean | undefined
  /** 打捞/合并后检索词面数（content∪bridge；不记原文）。 */
  retrievalTermCount?: number | undefined
}

/** 可见进展峰值阶段（体验度量 · 非 §5.9 TTE KPI）。 */
export type RecallWaitPeakStage = 'understanding' | 'narrowing' | 'checking'

/** 等待中放弃原因（体验 · 与 TTE 分计）。 */
export type RecallWaitAbandonReason = 'panel_close' | 'new_find' | 'superseded_clue'

/** 可见进展快照（放弃 / 出结果时附带）。 */
export type RecallWaitProgressSnapshot = {
  /** 是否已揭示进度文案（过 500ms 门槛） */
  progressRevealed: boolean
  /** 本轮等待已过毫秒 */
  waitElapsedMs: number
  /** 等待期间到达的最高阶段 */
  peakStage?: RecallWaitPeakStage | undefined
  /**
   * understanding 等待梯级 1–4（§7.0）。
   * 1=初文案；2≥4s；3≥8s；4≥10s 软预期 rules_fallback
   */
  understandingTier?: 1 | 2 | 3 | 4 | undefined
}

/** 遥测事件公共头。 */
type TelemetryBase = {
  taskId: string
  traceId: string
  at: string
}

/** TTE 七事件 + 体验 wait_abandoned + 观察事件。 */
export type RecallTelemetryEvent =
  | (TelemetryBase & { type: 'clue_submitted'; cluePreview: string })
  | (TelemetryBase & {
      type: 'clue_refined'
      cluePreview: string
      priorCluePreview?: string | undefined
    })
  | (TelemetryBase & {
      type: 'result_rendered'
      outcome: 'top_pick' | 'need_a_clue' | 'no_match'
      resultCount: number
      pipelineTiming?: RecallPipelineTiming | undefined
      waitProgress?: RecallWaitProgressSnapshot | undefined
    })
  | (TelemetryBase & {
      type: 'evidence_visible'
      memoryItemId: string
      rank: number
      ecs: number
      reasonCodes?: string[] | undefined
      anchor?: string | undefined
    })
  | (TelemetryBase & {
      type: 'source_opened'
      memoryItemId: string
      rank?: number | undefined
    })
  | (TelemetryBase & {
      type: 'user_confirmed'
      label: 'target' | 'none_in_results' | 'absent' | 'unknown'
      confidence?: 'strong' | 'medium_high' | 'medium' | 'medium_low' | undefined
      source:
        | 'mark'
        | 'dismiss'
        | 'no_match'
        | 'exit_prompt'
        | 'settled_single'
        | 'settled_last'
        | 'copy'
        | 'open_confirm'
        | 'unresolved'
      memoryItemId?: string | undefined
    })
  | (TelemetryBase & {
      type: 'dreaming_note_hit'
      noteId: string
      sourceMemoryItemId: string
      rank: number
      matchedTermsCount: number
      soleCorroboration: boolean
      matchKind?: 'literal' | 'semantic' | undefined
      semanticScoreBucket?: string | undefined
    })
  | (TelemetryBase & { type: 'task_timeout'; timeoutMs: number })
  | (TelemetryBase & {
      type: 'wait_abandoned'
      reason: RecallWaitAbandonReason
      waitProgress: RecallWaitProgressSnapshot
    })
  | (TelemetryBase & {
      type: 'capture_echo_shown'
      memoryItemId: string
      echoTier: 'noted' | 'excerpt' | 'silent_bookmark'
    })
  | (TelemetryBase & { type: 'capture_echo_open_clicked'; memoryItemId: string })
  | (TelemetryBase & {
      type: 'selection_find_clicked'
      /** 普通划词 / 框选确认层 */
      source: 'selection' | 'region_confirm'
    })
  | (TelemetryBase & {
      type: 'sane_fusion'
      /** 是否触发 A1 */
      triggered: boolean
      status: 'pending' | 'applied' | 'skipped' | 'fallback'
      mode: 'fuse' | 'abstain_empty' | 'abstain_keep_top1' | 'a0_only' | null
      abstain: boolean
      keywordLeaderProtected: boolean
      latencyMs: number | null
      latencyBucket: 'b0_299' | 'b300_599' | 'b600_999' | 'b1000_1499' | 'b1500_plus' | null
      fallbackReason: string | null
    })

/** `evidence_visible.anchor` 上限（埋点预览，非 UI 展示宽度）。 */
export const RECALL_TELEMETRY_EVIDENCE_ANCHOR_MAX_CHARS = 200

/** TTE 任务超时默认 180s（Success@180）。 */
export const RECALL_TTE_TASK_TIMEOUT_MS = 180_000

/** 写入埋点前截断 anchor，避免超长摘录/标题撑爆校验。 */
export function truncateRecallTelemetryAnchor(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length <= RECALL_TELEMETRY_EVIDENCE_ANCHOR_MAX_CHARS) {
    return trimmed
  }
  return trimmed.slice(0, RECALL_TELEMETRY_EVIDENCE_ANCHOR_MAX_CHARS)
}

/** 线索预览（日志 / 埋点；不含完整 PII）。 */
export function previewRecallClue(clue: string, maxLen = 120): string {
  const trimmed = clue.trim()
  if (trimmed.length <= maxLen) {
    return trimmed
  }
  return `${trimmed.slice(0, maxLen - 1)}…`
}

/** ECS 打分输入（卡模型字段子集）。 */
export interface RecallEvidenceEcsInput {
  typeLabel: string
  subtitle: string
  title: string
  url: string
  excerpt?: string | undefined
  savedAtIso?: string | undefined
  reasonLine?: string | undefined
}

function hasSourceIdentity(input: RecallEvidenceEcsInput): boolean {
  return Boolean(input.typeLabel.trim()) && Boolean(input.subtitle.trim() || input.title.trim())
}

function hasReachableOriginal(url: string): boolean {
  const trimmed = url.trim()
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.includes('detail.html')
  )
}

function hasContentAnchor(input: RecallEvidenceEcsInput): boolean {
  return Boolean(input.excerpt?.trim()) || Boolean(input.title.trim())
}

function hasSavedTime(savedAtIso: string | undefined): boolean {
  if (!savedAtIso?.trim()) {
    return false
  }
  return Number.isFinite(Date.parse(savedAtIso))
}

function hasHitReason(reasonLine: string | undefined): boolean {
  return Boolean(reasonLine?.trim())
}

/**
 * ECS 快速标注 0–5（对齐 TTE checklist §7）。
 * 1 来源身份 · 2 +可达 · 3 +锚点 · 4 +保存时间 · 5 +命中理由。
 */
export function scoreRecallEvidenceEcs(input: RecallEvidenceEcsInput): number {
  if (!hasSourceIdentity(input)) {
    return 0
  }
  let score = 1
  if (hasReachableOriginal(input.url)) {
    score = 2
  }
  if (score >= 2 && hasContentAnchor(input)) {
    score = 3
  }
  if (score >= 3 && hasSavedTime(input.savedAtIso)) {
    score = 4
  }
  if (score >= 4 && hasHitReason(input.reasonLine)) {
    score = 5
  }
  return score
}
