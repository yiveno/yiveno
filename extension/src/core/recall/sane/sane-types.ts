/**
 * SANE synopsis 融合层类型（A0 top1 保护 + A1 补位；abstain 双信号门）。
 */

/** SANE 触发/完成状态（结果元数据 + UI 异步补位）。 */
export type SaneFusionStatus =
  | 'pending' // A0 已交付，A1 进行中
  | 'applied' // 已并入 A1 选（或 abstain 门生效）
  | 'skipped' // 未触发（危机/身份/非检索等）
  | 'fallback' // 超时/失败/无配额等静默回落 A0

/** abstain 门 / 融合收口模式。 */
export type SaneFusionMode =
  | 'fuse' // 常规 S4：A0[:1] ⊕ A1 ⊕ A0 余量
  | 'abstain_empty' // abstain ∧ !protected → 诚实空
  | 'abstain_keep_top1' // abstain ∧ protected → 仅留 top1
  | 'a0_only' // 未并入 A1（回落 / 未触发）

/** 词面领先者运行时信号（与 hybrid-fusion 门槛对齐）。 */
export type SaneKeywordLeaderSignal = {
  leaderId: string | null
  leaderScore: number
  margin: number
  /** score≥18 且 margin≥18 */
  protected: boolean
}

/** 喂 LLM 的 synopsis 候选（无原生分 / RRF 序）。 */
export type SaneSynopsisCandidate = {
  id: string
  type: string
  domain: string
  date: string
  title: string
  note: string
  excerpt: string
}

/** LLM structured 解析结果（引用校验后）。 */
export type SaneSelectionParsed = {
  ok: boolean
  abstain: boolean
  /** 有序真实 MemoryItem id（已过滤非法/重复） */
  selectedIds: string[]
  parseError?: string
}

/** 融合产出。 */
export type SaneFusedRanking = {
  rankedIds: string[]
  mode: SaneFusionMode
  abstain: boolean
  keywordLeaderProtected: boolean
}

/** 延迟分桶（埋点；不记 clue 原文）。 */
export type SaneLatencyBucket =
  | 'b0_299' // <300ms
  | 'b300_599'
  | 'b600_999'
  | 'b1000_1499'
  | 'b1500_plus' // ≥1500（含超时放弃）

/** 本机遥测：SANE 观测事件（不记查询原文）。 */
export type SaneFusionTelemetryPayload = {
  triggered: boolean
  status: SaneFusionStatus
  mode: SaneFusionMode | null
  abstain: boolean
  keywordLeaderProtected: boolean
  latencyMs: number | null
  latencyBucket: SaneLatencyBucket | null
  fallbackReason: string | null
}

/** 挂在 RecallResult 上的融合元数据。 */
export type SaneFusionMeta = {
  status: SaneFusionStatus
  mode?: SaneFusionMode
  keywordLeaderProtected?: boolean
  latencyMs?: number
  latencyBucket?: SaneLatencyBucket
  fallbackReason?: string
}
