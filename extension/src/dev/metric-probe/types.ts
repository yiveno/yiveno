/**
 * DEV 探针通信：聚合事件 / 样本 / 注册表类型（纯类型，可单测）。
 * 禁止携带 clue 原文 / 标题 / URL / note / 账号标识。
 */

/** 与中继 ALLOWED_CATEGORIES 对齐 */
export type ProbeCategory = 'geometry' | 'performance' | 'error' | 'link' | 'data'

/** 与中继 ALLOWED_SEVERITIES 对齐 */
export type ProbeSeverity = 'P0' | 'P1' | 'P2'

/** 聚合事件种类 */
export type ProbeAggregateEventKind =
  | 'first' // 新聚合键首报
  | 'window_summary' // 60s 窗末汇总
  | 'escalate' // value 跨更高频率阶梯
  | 'overflow' // 新键首报超每分钟上限
  | 'cumulative' // 文档生命周期累计跨阈

/** 扩展页 → SW 的原始样本（白名单裁剪后） */
export type ProbeRawSample = {
  probeId: string
  value: number
  page?: string
  documentId?: string
  sources?: string[]
  hadRecentInput?: boolean
  startTime?: number
  recordedAt?: number
  synthetic?: boolean
  /** error/warn-fingerprint */
  level?: 'error' | 'warn'
  scope?: string
  templateId?: string
  errorName?: string
  stackTopFrame?: string
  /** HTTP 状态码（不剥） */
  httpStatus?: number
  /**
   * 上游 provider HTTP 状态（仅状态码整数；无内容字段）。
   * 与 httpStatus（Worker/客户端面）分槽，避免上游 429 误剔成用户配额。
   */
  upstreamStatus?: number
  /** 闭集错误码 / 存储错误名槽 */
  errorCode?: string
  storageOp?: 'storage_set' | 'idb_tx' | 'idb_request' | 'idb_open'
  /** 环境族前置：hostname */
  host?: string
  /** 模板可覆盖默认 severity（如环境族 P2） */
  severity?: ProbeSeverity
  /** unhandledrejection 原因形态（闭集；无原文） */
  reasonKind?: 'error' | 'dom_exception' | 'string' | 'object' | 'other'
  /** link-failure-rate / sync-backlog */
  linkName?: string
  cause?: string
  sampleCount?: number
  failureCount?: number
  consecutiveFailures?: number
  backlogAgeMinutes?: number
  backlogCount?: number
  /** bridge-corroboration：聚合计数（无词集原文） */
  bridgeTermCount?: number
  sameLanguageBridgeCount?: number
  contentHitZeroCount?: number
  contentHitPositiveCount?: number
  bridgeHitZeroCount?: number
  bridgeHitOneCount?: number
  bridgeHitTwoPlusCount?: number
  corroboratedDeliveryCount?: number
  pureSemanticDeliveryCount?: number
  strongCount?: number
  candidateCount?: number
  /** selection-gesture：手势来源（闭集） */
  selectionSource?: 'drag' | 'dblclick-drag' | 'dblclick-suppressed' | 'keyboard'
  /** selection-gesture：选区 trim 长度桶（闭集；无原文） */
  selectionLengthBucket?: '1-4' | '5-12' | '13-40' | '41+'
  /** selection-gesture：菜单结果（闭集） */
  selectionMenuOutcome?: 'shown' | 'action' | 'none'
}

/** 上报 / console 共用的聚合事件 */
export type ProbeAggregateEvent = {
  eventId: string
  probeId: string
  category: ProbeCategory
  severity: ProbeSeverity
  aggregateKey: string
  page?: string | null
  synthetic?: boolean
  replayed?: boolean
  kind: ProbeAggregateEventKind
  value: number
  maxValue: number
  /** 本窗 / 本事件计数 */
  count: number
  /** 该 documentId 会话内最高累计分 */
  maxSessionCumulative?: number
  /** 该聚合键跨会话累计观测次数 */
  lifetimeCount?: number
  buildId: string
  ts: number
  /** cls console 文案用（可选） */
  sources?: string[]
  hadRecentInput?: boolean
  startTime?: number
  cumulative?: number
  repeatCount?: number
  /** error fingerprint 透传（白名单字段；无 message） */
  templateId?: string
  errorName?: string
  stackTopFrame?: string
  httpStatus?: number
  upstreamStatus?: number
  errorCode?: string
  storageOp?: string
  host?: string
  level?: 'error' | 'warn'
  scope?: string
  reasonKind?: 'error' | 'dom_exception' | 'string' | 'object' | 'other'
  /** link-failure-rate / sync-backlog 透传 */
  linkName?: string
  cause?: string
  sampleCount?: number
  failureCount?: number
  consecutiveFailures?: number
  backlogAgeMinutes?: number
  backlogCount?: number
  /** bridge-corroboration 透传（仅计数） */
  bridgeTermCount?: number
  sameLanguageBridgeCount?: number
  contentHitZeroCount?: number
  contentHitPositiveCount?: number
  bridgeHitZeroCount?: number
  bridgeHitOneCount?: number
  bridgeHitTwoPlusCount?: number
  corroboratedDeliveryCount?: number
  pureSemanticDeliveryCount?: number
  strongCount?: number
  candidateCount?: number
  /** selection-gesture 透传（闭集枚举；无选区原文） */
  selectionSource?: 'drag' | 'dblclick-drag' | 'dblclick-suppressed' | 'keyboard'
  selectionLengthBucket?: '1-4' | '5-12' | '13-40' | '41+'
  selectionMenuOutcome?: 'shown' | 'action' | 'none'
}

/** 开窗态（内存 / storage） */
export type ProbeWindowState = {
  aggregateKey: string
  probeId: string
  firstValue: number
  maxValue: number
  count: number
  windowStartedAt: number
  page?: string
  sources?: string[]
  hadRecentInput?: boolean
  startTime?: number
  documentId?: string
  synthetic?: boolean
  /** 已发出的最高阶梯下标；-1=尚未因阶梯发出 first/escalate */
  emittedLadderIndex: number
  /** 是否已发过 first 事件 */
  emittedFirst: boolean
}

/** 持久聚合器状态（chrome.storage.local） */
export type ProbeAggregatorPersistedState = {
  windows: Record<string, ProbeWindowState>
  /** 每探针：近一分钟新键首报时间戳 */
  newKeyFirstTimestamps: Record<string, number[]>
  /** overflow 暂存：超限新键归并 */
  overflowPending: Record<
    string,
    { count: number; maxValue: number; droppedKeys: number; page?: string }
  >
  sessionCumulativeByDoc: Record<string, number>
  maxSessionCumulativeByDoc: Record<string, number>
  cumulativeWarnedDocs: Record<string, true>
  lifetimeCountByKey: Record<string, number>
  /** 验收基线：重置时记下的 buildId */
  buildIdBaseline?: string
  /** 白名单丢弃字段累计 */
  droppedUnknownFields: number
}

export function createEmptyAggregatorState(): ProbeAggregatorPersistedState {
  return {
    windows: {},
    newKeyFirstTimestamps: {},
    overflowPending: {},
    sessionCumulativeByDoc: {},
    maxSessionCumulativeByDoc: {},
    cumulativeWarnedDocs: {},
    lifetimeCountByKey: {},
    droppedUnknownFields: 0
  }
}
