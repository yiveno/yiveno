import { z } from 'zod'

import type { PortraitSummary } from '@/core/portrait/build-portrait-summary'
import type { PortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import type { PortraitClusterPartitionCluster } from '@/core/portrait/validate-portrait-clusters'
import { UI_LOCALE_IDS } from '@/core/i18n/ui-locale'
import { ScoredConditionSchema } from '@/core/recall/condition-credibility'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'
import { PAGE_CONTEXT_MODES } from '@/core/recall/page-context-mode'
import { RECALL_CLUE_MAX_CHARS } from '@/core/recall/recall-clue-limits'
import { RECALL_SOURCE_SCOPES } from '@/core/recall/recall-source-scope'
import type { RecallResult } from '@/core/recall/recall-result'
import type { BackgroundMessageScope } from '@/core/messaging/constants'

export { RECALL_CLUE_MAX_CHARS } from '@/core/recall/recall-clue-limits'

/**
 * 多轮 accumulated 入站预处理：剥掉 topic.embedding。
 * UI→SW 消息边界上 Float32Array 常导致 Zod `instanceof` 失败（RECALL_FAILED）；
 * embedding 是检索派生态（主路径不再联网产出 topic embed）；跨消息剥掉防 Float32Array 克隆失败。
 */
function stripAccumulatedTopicEmbedding(value: unknown): unknown {
  if (!value || typeof value !== 'object') {
    return value
  }
  const record = value as Record<string, unknown>
  const topic = record.topic
  if (!topic || typeof topic !== 'object') {
    return value
  }
  const topicRecord = topic as Record<string, unknown>
  if (!('embedding' in topicRecord)) {
    return value
  }
  const { embedding: _omit, ...topicRest } = topicRecord
  return { ...record, topic: topicRest }
}

/** Side Panel 多轮会话上下文（Omnibox 不传）。 */
export const recallDialogContextSchema = z.object({
  /** 本轮之前已发送的用户原文（有序；最多 5）。 */
  priorUserUtterances: z.array(z.string().max(RECALL_CLUE_MAX_CHARS)).max(5).optional(),
  /** 上一轮合并后的 ParsedRecallClue 快照（不含 topic.embedding）。 */
  accumulated: z.preprocess(stripAccumulatedTopicEmbedding, ParsedRecallClueSchema).optional(),
  /** 本会话已否定的 MemoryItem id（硬排除）。 */
  dismissedIds: z.array(z.string().uuid()).max(50).optional(),
  /**
   * A 层会话条件（可信度计分；关 Panel 丢弃）。
   * 检索侧作加权 boost，永不硬过滤。
   */
  conditions: z.array(ScoredConditionSchema).max(80).optional(),
  /**
   * 行为偏好轮换：本会话已展示过的候选位数（会话内；不入 IDB）。
   */
  behaviorShownCount: z.number().int().nonnegative().max(20).optional(),
  /**
   * 当前标签页域名（§7.1 Contextual Clue；不含路径）。
   * 仅在 pageContextMode 为 boost/restrict 时参与检索；none 时忽略。
   */
  currentTabDomain: z.string().max(253).optional(),
  /**
   * 当前页上下文模式（默认 none）。
   * none=不参与；boost=同域软抬；restrict=同域硬筛。
   */
  pageContextMode: z.enum(PAGE_CONTEXT_MODES).optional(),
  /**
   * 来源范围（默认 all）。
   * text_excerpt / bookmark 在候选加载后按 MemoryItem.type 硬筛。
   */
  sourceScope: z.enum(RECALL_SOURCE_SCOPES).optional(),
  /**
   * 活跃查找会话已钉回复语言（ambiguous 继承；topic switch / New find / 关 Panel 清零）。
   */
  activeReplyLanguage: z.enum(['en', 'zh']).optional()
})

export type RecallDialogContext = z.infer<typeof recallDialogContextSchema>

/**
 * Recall 来源（用于 activeRecallId 命名空间隔离）。
 * - sidepanel：Side Panel 主壳
 * - omnibox：地址栏
 * - extension-page：扩展内页（Settings 等）
 */
export const RECALL_SOURCE = {
  sidepanel: 'sidepanel', // Side Panel
  omnibox: 'omnibox', // Omnibox
  extensionPage: 'extension-page' // 扩展内页
} as const

export type RecallSource = (typeof RECALL_SOURCE)[keyof typeof RECALL_SOURCE]

const recallWithCluePayloadSchema = z.object({
  /** 用户本轮 clue 原文 */
  clue: z.string().min(1).max(RECALL_CLUE_MAX_CHARS),
  /** 多轮会话上下文（Omnibox 通常不传） */
  context: recallDialogContextSchema.optional(),
  /**
   * 来源标记（用于 active recall 命名空间隔离，避免 Side Panel cancel Omnibox）。
   * Side Panel / Omnibox / 扩展页各自独立追踪；UI 层填。
   */
  source: z.enum([
    RECALL_SOURCE.sidepanel, // Side Panel
    RECALL_SOURCE.omnibox, // Omnibox
    RECALL_SOURCE.extensionPage // 扩展内页
  ]),
  /**
   * 本轮请求 id。SW 用它做 in-flight 追踪：
   * - 同 source 收到新 RECALL_WITH_CLUE 自动覆盖 activeRecallId
   * - 收到 RECALL_CANCEL{ recallId } 时清除
   * - handler 入口若 recallId !== activeRecallId → 直接早退（不调 LLM / 不写 telemetry）
   * 必填；UI 层生成（递增数字或 UUID）。
   */
  recallId: z.string().min(1).max(64),
  /**
   * Side Panel 可见进展：本轮请求 id，SW 经 RECALL_VISIBLE_PROGRESS 回推阶段。
   * Omnibox / 无 UI 监听时可省略。
   */
  progressRequestId: z.string().min(1).max(128).optional()
})

/** Recall 主动取消信号。Side Panel 提交新 clue 时同步发出，旧 in-flight 早退。 */
const recallCancelPayloadSchema = z.object({
  source: z.enum([
    RECALL_SOURCE.sidepanel, // Side Panel
    RECALL_SOURCE.omnibox, // Omnibox
    RECALL_SOURCE.extensionPage // 扩展内页
  ]),
  /** 要取消的 in-flight recallId */
  recallId: z.string().min(1).max(64)
})

/** Recall 面向 UI 的稳定错误码。 */
export const RecallErrorCodeSchema = z.enum([
  'RECALL_FAILED' // Recall 流水线失败
])

export type RecallErrorCode = z.infer<typeof RecallErrorCodeSchema>

/** 根据线索执行 Recall。 */
export type RecallWithClueMessage = {
  scope: BackgroundMessageScope
  type: 'RECALL_WITH_CLUE'
  payload: z.infer<typeof recallWithCluePayloadSchema>
}

/** Recall 主动取消（Side Panel → SW）。 */
export type RecallCancelMessage = {
  scope: BackgroundMessageScope
  type: 'RECALL_CANCEL'
  payload: z.infer<typeof recallCancelPayloadSchema>
}

/** 读取当前浏览页域名（composer 页上下文开关展示；不参与检索）。 */
export type GetRecallPageContextMessage = {
  scope: BackgroundMessageScope
  type: 'GET_RECALL_PAGE_CONTEXT'
}

export type GetRecallPageContextResponse =
  | {
      ok: true
      /** 规范化前的 host；无可用 http(s) Tab 时为 null */
      domain: string | null
    }
  | {
      ok: false
      errorCode: 'RECALL_FAILED'
      error?: string
    }

/** composer URL 芯片：异步解析展示标题（本机库优先，其次打开中的 tab；不联网抓页）。 */
const resolveClueUrlDisplayPayloadSchema = z.object({
  /** 规范化后的 http(s) URL；单次最多 8 条。 */
  urls: z.array(z.string().url().max(2000)).min(1).max(8)
})

export type ResolveClueUrlDisplayPayload = z.infer<typeof resolveClueUrlDisplayPayloadSchema>

export type ResolveClueUrlDisplayMessage = {
  scope: BackgroundMessageScope
  type: 'RESOLVE_CLUE_URL_DISPLAY'
  payload: ResolveClueUrlDisplayPayload
}

/**
 * 单条解析来源。
 * - vault：本机 Memory（书签 title / 摘录 pageTitle）
 * - tab：当前浏览器已打开标签的 title
 * - none：未命中（UI 保持缩短 host/path）
 */
export type ClueUrlDisplaySource =
  | 'vault' // 本机库标题
  | 'tab' // 打开中的标签标题
  | 'none' // 无标题，回退缩短 URL

export type ResolveClueUrlDisplayEntry = {
  /** 请求中的规范化 URL */
  url: string
  /** 解析到的展示标题；无则 null（UI 回退缩短 URL） */
  title: string | null
  /** 标题来源：本机库 / 打开中的 tab / 无 */
  source: ClueUrlDisplaySource
}

export type ResolveClueUrlDisplayResponse =
  | {
      ok: true
      /** 与请求 urls 对齐的解析结果 */
      entries: ResolveClueUrlDisplayEntry[]
    }
  | {
      ok: false
      errorCode: 'RECALL_FAILED'
      error?: string
    }

/** 打开确认 → B 层晋升。 */
export type PortraitPromoteOnConfirmMessage = {
  scope: BackgroundMessageScope
  type: 'PORTRAIT_PROMOTE_ON_CONFIRM'
  payload: {
    conditions: z.infer<typeof ScoredConditionSchema>[]
  }
}

/** dismiss → B 层矛盾。 */
export type PortraitRefuteOnDismissMessage = {
  scope: BackgroundMessageScope
  type: 'PORTRAIT_REFUTE_ON_DISMISS'
  payload: {
    conditions?: z.infer<typeof ScoredConditionSchema>[]
    domainValues?: string[]
    factIds?: string[]
  }
}

/** 批准推断画像事实。 */
export type PortraitApproveFactMessage = {
  scope: BackgroundMessageScope
  type: 'PORTRAIT_APPROVE_FACT'
  payload: { factId: string }
}

/** 忽略推断画像事实。 */
export type PortraitDeclineFactMessage = {
  scope: BackgroundMessageScope
  type: 'PORTRAIT_DECLINE_FACT'
  payload: { factId: string }
}

/** Side Panel 常驻入口直达画像摘要（本机确定性，不经意图解析）。 */
export type GetPortraitSummaryMessage = {
  scope: BackgroundMessageScope
  type: 'GET_PORTRAIT_SUMMARY'
}

/** Side Panel → SW：待确认项语义聚类（LLM / 缓存 / 共现回退）。 */
export type GeneratePortraitClustersMessage = {
  scope: BackgroundMessageScope
  type: 'GENERATE_PORTRAIT_CLUSTERS'
  payload: {
    items: Array<{
      factId: string
      value: string
      credibility: number
      state: string
      sourceNoteRefs: string[]
    }>
    locale: (typeof UI_LOCALE_IDS)[number]
  }
}

/**
 * 叙事跨消息精简视图：只含 LLM 内容点所需字段，不传 hiddenPendingItems 全量。
 * SW 侧补 `hiddenPendingItems: []` 再调 application。
 */
export type PortraitNarrativeWireView = Omit<PortraitSummaryViewModel, 'hiddenPendingItems'>

/** Side Panel → SW：画像总述 LLM 叙事（失败回退确定性文案）。 */
export type GeneratePortraitNarrativeMessage = {
  scope: BackgroundMessageScope
  type: 'GENERATE_PORTRAIT_NARRATIVE'
  payload: {
    view: PortraitNarrativeWireView
    locale: (typeof UI_LOCALE_IDS)[number]
  }
}

export type PortraitOkResponse = { ok: true }
export type PortraitErrorResponse = {
  ok: false
  errorCode: 'PORTRAIT_FAILED'
  error?: string
}
export type PortraitMutationResponse = PortraitOkResponse | PortraitErrorResponse

export type GetPortraitSummaryResponse =
  { ok: true; summary: PortraitSummary } | PortraitErrorResponse

export type GeneratePortraitClustersResponse =
  | {
      ok: true
      clusters: PortraitClusterPartitionCluster[]
      source: 'cache' | 'llm' | 'cooccurrence'
      signature: string
    }
  | PortraitErrorResponse

export type GeneratePortraitNarrativeResponse =
  | {
      ok: true
      text: string
      source: 'cache' | 'llm' | 'deterministic'
    }
  | PortraitErrorResponse

export type RecallBackgroundMessage =
  | RecallWithClueMessage
  | RecallCancelMessage
  | GetRecallPageContextMessage
  | ResolveClueUrlDisplayMessage
  | PortraitPromoteOnConfirmMessage
  | PortraitRefuteOnDismissMessage
  | PortraitApproveFactMessage
  | PortraitDeclineFactMessage
  | GetPortraitSummaryMessage
  | GeneratePortraitClustersMessage
  | GeneratePortraitNarrativeMessage

const portraitPromotePayloadSchema = z.object({
  conditions: z.array(ScoredConditionSchema).max(40)
})

const portraitRefutePayloadSchema = z.object({
  conditions: z.array(ScoredConditionSchema).max(40).optional(),
  domainValues: z.array(z.string().min(1).max(200)).max(20).optional(),
  factIds: z.array(z.string().min(1).max(400)).max(40).optional()
})

const portraitFactIdPayloadSchema = z.object({
  factId: z.string().min(1).max(400)
})

/** 与 portrait-facts sources 并集上限（64）对齐。 */
const PORTRAIT_WIRE_SOURCE_NOTE_REFS_MAX = 64
/** 与 PORTRAIT_CLUSTER_INPUT_CAP（60）对齐。 */
const PORTRAIT_WIRE_CLUSTER_MAX = 60

const portraitClusterItemSchema = z.object({
  factId: z.string().min(1).max(400),
  value: z.string().max(2000),
  credibility: z.number(),
  state: z.string().min(1).max(64),
  sourceNoteRefs: z.array(z.string().max(400)).max(PORTRAIT_WIRE_SOURCE_NOTE_REFS_MAX)
})

const generatePortraitClustersPayloadSchema = z.object({
  items: z.array(portraitClusterItemSchema).max(PORTRAIT_WIRE_CLUSTER_MAX),
  locale: z.enum(UI_LOCALE_IDS)
})

/** 画像视图模型跨消息边界（UI→SW）；叙事精简，不含 hiddenPendingItems。 */
const portraitSummaryViewItemSchema = z.object({
  factId: z.string().min(1).max(400),
  line: z.string().max(4000),
  inPortrait: z.boolean(),
  pendingInference: z.boolean(),
  value: z.string().max(2000),
  credibility: z.number(),
  state: z.string().min(1).max(64)
})

const portraitPendingClusterViewSchema = z.object({
  clusterId: z.string().min(1).max(200),
  label: z.string().max(500),
  count: z.number().int().nonnegative(),
  items: z
    .array(
      z.object({
        factId: z.string().min(1).max(400),
        line: z.string().max(4000),
        value: z.string().max(2000),
        credibility: z.number()
      })
    )
    .max(PORTRAIT_WIRE_CLUSTER_MAX)
})

const generatePortraitNarrativePayloadSchema = z.object({
  view: z.object({
    empty: z.boolean(),
    emptyText: z.string().max(2000),
    introText: z.string().max(4000),
    summaryText: z.string().max(8000),
    groups: z
      .array(
        z.object({
          key: z.enum(['verified', 'corroborated', 'unconfirmed', 'contested']),
          title: z.string().max(200),
          narrative: z.string().max(4000),
          items: z.array(portraitSummaryViewItemSchema).max(80)
        })
      )
      .max(8),
    pendingNarrative: z.string().max(4000),
    clusters: z.array(portraitPendingClusterViewSchema).max(PORTRAIT_WIRE_CLUSTER_MAX),
    hiddenPendingCount: z.number().int().nonnegative(),
    factSignature: z.string().max(2000)
  }),
  locale: z.enum(UI_LOCALE_IDS)
})

export function parsePortraitPromotePayload(value: unknown) {
  return portraitPromotePayloadSchema.parse(value)
}

export function parsePortraitRefutePayload(value: unknown) {
  return portraitRefutePayloadSchema.parse(value)
}

export function parsePortraitFactIdPayload(value: unknown) {
  return portraitFactIdPayloadSchema.parse(value)
}

export function parseGeneratePortraitClustersPayload(value: unknown) {
  return generatePortraitClustersPayloadSchema.parse(value)
}

export function parseGeneratePortraitNarrativePayload(value: unknown) {
  return generatePortraitNarrativePayloadSchema.parse(value)
}

export type RecallSuccessResponse = {
  ok: true
  /** 邻域结果（Top Pick / 弱候选 / no_match） */
  result: RecallResult
}

export type RecallErrorResponse = {
  ok: false
  /** 稳定错误码（UI 经 t() 展示） */
  errorCode: RecallErrorCode
  /** 开发者向细节；禁止当 UI 分支依据 */
  error?: string
}

export type RecallBackgroundResponse = RecallSuccessResponse | RecallErrorResponse

/** Recall 取消响应（Side Panel → SW → Side Panel；Side Panel 通常不再消费）。 */
export type RecallCancelResponse = {
  ok: true
  /** 是否清掉了匹配的 in-flight recallId */
  cleared: boolean
}

export function parseRecallWithCluePayload(value: unknown) {
  return recallWithCluePayloadSchema.parse(value)
}

export function parseRecallCancelPayload(value: unknown) {
  return recallCancelPayloadSchema.parse(value)
}

export function parseResolveClueUrlDisplayPayload(value: unknown) {
  return resolveClueUrlDisplayPayloadSchema.parse(value)
}
