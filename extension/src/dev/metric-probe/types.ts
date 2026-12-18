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
