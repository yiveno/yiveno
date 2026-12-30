import { previewExcerptText } from '@/core/excerpt-format/preview-excerpt-text'
import type { TranslateFn } from '@/core/i18n/translate'
import type { MemoryItem } from '@/core/memory/memory-item'
import { resolveTextExcerptSource } from '@/core/memory/text-excerpt-source'
import { formatSavedTitleForUserDisplay } from '@/core/recall/clue-plain-url'
import { explainRecallMatch, getRecallMatchFieldLabel } from '@/core/recall/explain-recall-match'
import type { ScoredCondition } from '@/core/recall/condition-credibility'
import type { ParsedRecallClue, TopicDescriptor } from '@/core/recall/parse-recall-clue-types'
import type { BehaviorPreferenceRankingMeta } from '@/core/behavior/build-behavior-preference-result'
import type { PortraitSummary } from '@/core/portrait/build-portrait-summary'
import type { RecallFramingFacts } from '@/core/recall/recall-framing-facts'
import type { RecallPipelineTiming } from '@/core/recall/recall-telemetry'
import type {
  ClueLlmFailureKind,
  ClueLlmFailureQuotaSnapshot
} from '@/core/recall/understand/clue-llm-failure-kind'
import type {
  ClueUnderstandingMode,
  ClueUnderstandingSource
} from '@/core/recall/understand/understand-recall-clue'
import type { RecallVisibleProgressStage } from '@/core/recall/visible-progress'
import type { RecallRerankStatus } from '@/core/recall/adjudicate/llm-adjudicate-types'
import type { RecallMatchEvidence } from '@/core/recall/recall-match-evidence'
import type { SaneFusionMeta } from '@/core/recall/sane/sane-types'

export type {
  RecallDimensionGaps,
  RecallFieldHitKind,
  RecallFieldTermHit,
  RecallMatchEvidence,
  RecallTimeEvidence,
  RecallTimeMatchSource
} from '@/core/recall/recall-match-evidence'

/**
 * 命题出处（随 RecallMatch 走；设计稿 §1.1 + 本批扩展）。
 * 可选——无命题命中的匹配不受影响。
 * propositionText / propositionIndex 是本批对设计稿形状的扩展（设计稿缺口）。
 */
export interface NoteProvenance {
  /** 命题行 id（`${ownerId}\0${sourceMemoryItemId}\0${index}`）。 */
  noteId: string
  /** 命题的源条目 id。 */
  sourceMemoryItemId: string
  /** 命题命中的 effective content terms（语义独占可为空——不编造 token）。 */
  matchedTerms: string[]
  /** 该源条目无任何字面佐证、仅靠命题锚通过佐证门时为 true。 */
  soleCorroboration: boolean
  /** 命题文本（≤400；卡面展示时再截到 200）。 */
  propositionText: string
  /** 命题 topicAnchor（虚拟字段计分用；拼进虚拟字段文本）。 */
  topicAnchor: string[]
  /** 命题在源下的序号（组级继承并列决胜：取最小）。 */
  propositionIndex: number
  /** 字面（rule 0）或语义（rule 0b）；缺省按 literal 兼容旧构造。 */
  matchKind?: 'literal' | 'semantic'
  /** 语义命中相似度；字面命中不填。 */
  semanticScore?: number
}

/** 单次召回命中项。 */
export interface RecallMatch {
  /** 命中的 MemoryItem */
  item: MemoryItem
  /** 排序分（越高越靠前） */
  score: number
  /** 命中字段名（title / note / excerpt 等）；供 Explain */
  matchedFields: string[]
  /** 同键折叠组；仅 totalCount≥2 时出现。 */
  duplicateGroup?: RecallDuplicateGroup
  /** 命题出处（有命题命中时才出现）。 */
  noteProvenance?: NoteProvenance
  /** 单卡结构化命中与差异证据（判定层只读透出；零排序副作用）。 */
  evidence?: RecallMatchEvidence
  /**
   * 纯约束媒体分层序（仅交付池保序；越小越靠前）。
   * 有此标记时多样性重排只在同层内按 score，禁止跨层抬升。
   */
  deliveryOrderTier?: number
}

/** Recall 结果中同键重复组（代表项外挂）。 */
export interface RecallDuplicateGroup {
  /** 含代表，≥2。 */
  totalCount: number
  /** 组内除代表外的成员（已按代表规则排序）。 */
  siblings: RecallMatch[]
}

/**
 * Recall 结果形态。
 * - top_pick：高置信头名作**建议**（须配邻域，非神谕唯一答案）
 * - need_a_clue：弱命中，需追问/补线索
 * - no_match：无可用命中
 */
export type RecallOutcome =
  | 'top_pick' // 高置信建议（Top Pick）
  | 'need_a_clue' // 弱命中，需补线索
  | 'no_match' // 无命中

/**
 * no_match 细分（产品文档 §7.0）。
 * - constrained_none：时间+类型等强约束下库内无痕迹（事实空）
 * - unconstrained：约束不足或无法判定约束空
 * - missing_topic：无主题锚（H-topic 必填；未进检索，直接追问主题）
 * - rejected_noise：Gate A 拒绝的硬噪音；未进理解/检索，直接给专属提示
 * - chitchat：闲聊 / 寒暄；未进检索，自然回复并引回找东西
 * - vault_empty：库存探活确认为空；未进理解/检索，空库引导
 * - crisis_support：L0 危机前置；canned 求助卡，零配额零检索零 LLM
 * - behavior_not_imported：偏好问题但尚未开启浏览习惯参考
 * - behavior_empty：已开启但无可统计访问
 * - behavior_topic_unsupported：偏好 + 主题筛选尚未支持
 * - behavior_exhausted：行为候选轮换已到顶
 * - low_relevance_abstain：条件 LLM 裁决弃答（词面擦边但主题对不上；独立 emptyKind）
 */
export type RecallEmptyKind =
  | 'constrained_none' // 强约束下库空
  | 'unconstrained' // 模糊空 / 仍需线索
  | 'missing_topic' // 缺主题，未检索
  | 'rejected_noise' // Gate A 拒绝的硬噪音；未进理解/检索，直接给专属提示
  | 'chitchat' // 闲聊意图短路；未进检索
  | 'vault_empty' // 库存探活确认为空；未进理解/检索
  | 'crisis_support' // L0 危机求助 canned 卡；未进理解/检索
  | 'behavior_not_imported' // 未开启浏览习惯参考
  | 'behavior_empty' // 已开启但 0 行
  | 'behavior_topic_unsupported' // 还不能按主题筛行为
  | 'behavior_exhausted' // 行为轮换到顶
  | 'portrait_inspect' // 画像可查性（「你了解我多少」）
  | 'low_relevance_abstain' // 条件 LLM 裁决：主题不对弃答

/** 关键词 Filter / Hybrid 召回结果（UI 与 eval 共用）。 */
export interface RecallResult {
  /** 结果形态：Top Pick / 弱邻域 / 无命中 */
  outcome: RecallOutcome
  /** 建议首项；need_a_clue / no_match 时可为 null */
  topPick: RecallMatch | null
  /**
   * 排序池中除头名外的其余项（可多于首屏；UI 用 totalRankedCount + 分页展示）。
   * need_a_clue 时头名为空，本数组即完整弱候选池。
   */
  alsoPossible: RecallMatch[]
  /**
   * 折叠+互斥后的相关条数（互异组），供 UI「有 N 条相关」。
   * = (topPick ? 1 : 0) + alsoPossible.length；受池软顶约束。
   */
  totalRankedCount: number
  /** 本轮 clue（对话气泡展示）。 */
  clue: string
  /**
   * 解析后的 Topic 信息（Gap 3 落地）。
   * 仅当 parsed.topic 存在时填充；不含 source/strength 等管线内部字段。
   */
  topic?: TopicDescriptor
  /** 合并后（或单轮）解析结果；供追问模板；噪音拒绝时可能缺省。 */
  parsed?: ParsedRecallClue
  /**
   * A 层会话条件（本轮 merge 后）；供 UI 写入 dialogState。
   * 缺省 = 无会话条件（Omnibox / 噪音短路等）。
   */
  conditions?: ScoredCondition[]
  /** 合并后的有效原文（高亮 / 调试）；单轮时约等于 clue。 */
  effectiveClue?: string
  /**
   * 本轮判定主题明显切换：UI 应重置 priorUserUtterances 为本轮句，
   * 避免旧线索继续拼进下一轮 effectiveRaw。
   */
  threadTopicSwitched?: boolean
  /** 仅 outcome=no_match 时有意义。 */
  emptyKind?: RecallEmptyKind
  /** intent=chitchat 时的自然回复（LLM 生成）；其余缺省。UI 直接渲染，不走文案 key。 */
  assistantReply?: string
  /**
   * 疑似记错时的最近同类真实条目；非 Top Pick。
   * 仅 emptyKind=constrained_none 且库内确有同类时出现。
   */
  relatedGuess?: RecallMatch | null
  /**
   * 追问 NLG / 弱芯片；缺省时 UI 降级静态不确定文案。
   * - llm：模型生成（经 Zod/门禁）
   * - environment：§7.1 环境弱芯片（无 LLM 芯片时才挂）
   */
  assistantFollowUp?: {
    /** 文案来源：模型 NLG | §7.1 环境弱芯片 */
    source: 'llm' | 'environment' // 模型生成 | 环境弱芯片
    /** 追问正文（已门禁） */
    text: string
    /** 可点补线索芯片 */
    suggestions: Array<{
      /** 芯片稳定 id */
      id: string
      /** 展示文案 */
      label: string
      /** 点选后写入 composer / 提交的 clue 片段 */
      value: string
    }>
  }
  /**
   * 列表级邻域说明（Framing）；卡片级 Explain 见 reasonLine。
   * Phase A：规则模板；facts 供 UI 续展时重渲染计数。
   */
  recallFraming?: {
    /** Framing 文案来源 */
    source: 'rules' | 'llm' // 规则模板 | LLM 润色
    /** 展示正文 */
    text: string
    /** 闭集事实（重渲染 / eval） */
    facts: RecallFramingFacts
  }
  /**
   * 宽邻域 Narrow placeholder 的 grounded 举例（可选经 LLM 润色展示形态）。
   * 缺省时 UI 可本端再抽；有芯片让位时通常不附。
   */
  composerNarrowExamples?: string[]
  /** 理解 vs 检索分段耗时（TTE / 性能观测；§5.9）。 */
  pipelineTiming?: RecallPipelineTiming
  /**
   * 本轮真实走过的可见进展阶段（§7.0）。
   * 供 UI 在推送与响应竞态时补全展示；Omnibox 通常不附。
   */
  visibleProgressStages?: RecallVisibleProgressStage[]
  /**
   * 理解层实际引擎（§7.0）。
   * `rules_fallback` 时 Side Panel 可展示 deeper-reading 轻提示。
   */
  understandSource?: ClueUnderstandingSource
  /**
   * 理解模式（lexical / semantic 等；与 source 不同：mode=选型，source=实际引擎）。
   * Side Panel in-Recall 降级段：lexical 轮次不叠 AI 关/未登录提示。
   */
  understandMode?: ClueUnderstandingMode
  /**
   * LLM 失败降级原因（仅 `understandSource === 'rules_fallback'`）。
   * Side Panel deeper-reading tip 按 kind 分流。
   */
  understandErrorKind?: ClueLlmFailureKind
  /** 配额类失败快照（仅 quota_* kind）。 */
  understandQuota?: ClueLlmFailureQuotaSnapshot
  /**
   * 试用令牌鉴权失败面（仅 auth + ytt_）。
   * deeper-reading tip 禁「重新登录」；探针仍按 auth 剔除。
   */
  understandAuthSurface?: 'trial'
  /**
   * 本轮线索是否因超长被截断（R9）。
   * true 时理解层只用了原文前 `MAX_RECALL_CLUE_LENGTH` 字符；
   * Side Panel 据此挂轻提示。缺省 = 未截断。
   */
  clueTruncated?: boolean
  /**
   * 偏好行为排序元数据（独立行为路径；非文档池）。
   * 供 framing 报次数/时间；UI 轮换计数。
   */
  behaviorPreference?: BehaviorPreferenceRankingMeta
  /**
   * 画像可查性摘要（emptyKind=portrait_inspect）。
   * 确定性构建；UI 按状态分组 + 批准/忽略。
   */
  portraitSummary?: PortraitSummary
  /**
   * 条件 LLM 裁决状态（邻域成形后可选复核）。
   * 缺省 = 未走裁决路径；skipped/timeout/degraded 须诚实归因，禁止当强档宣称。
   */
  rerankStatus?: RecallRerankStatus
  /**
   * 裁决证据理由（一句话；供 framing 引用，不暴露分数）。
   * 仅 llm_adjudicate_ok 时可能出现。
   */
  adjudicationEvidenceReason?: string
  /**
   * 处境契合重排结论（fitContext 触发时）。
   * all_conflict → framing 诚实说明库内调性偏差，禁止谎报没找到。
   */
  fitRerankVerdict?: 'has_fit' | 'all_conflict' | 'uncertain_only'
  /**
   * 本轮对话气泡回复语言决策的可钉结果（en|zh）。
   * bilingual 危机卡不钉；UI 写入 activeReplyLanguage。
   */
  replyLanguageSticky?: 'en' | 'zh'
  /**
   * SANE synopsis 融合元数据（A0 先渲染 / A1 异步补位）。
   * 缺省 = 未走 SANE 路径。
   */
  saneFusion?: SaneFusionMeta
}

/** UI 展示用的 MemoryItem 摘要（可见面；非存储契约）。 */
export interface MemoryItemDisplay {
  /**
   * 主标题。
   * 书签：书签名。摘录：空字符串（无标题；正文见 excerpt）。
   */
  title: string
  /**
   * 副信息。
   * 书签：域名。摘录：出处（页名 · 域名），不是标题。
   */
  subtitle: string
  /** 打开原文用的 URL */
  url: string
  /** 摘录正文（主内容）；书签无。 */
  excerpt?: string
  /** 用户自拟附注（`clues.note`）；无则省略。 */
  note?: string
  /** 类型标签（已 i18n，如 Bookmark / Excerpt） */
  typeLabel: string
}

/** 摘录出处行：页名 · 域名；无页名则仅域名。 */
export function formatExcerptProvenance(pageTitle: string, domain: string): string {
  const page = pageTitle.trim()
  const host = domain.trim()
  if (page && host && page !== host) {
    return `${page} · ${host}`
  }
  return page || host
}

/** 提取 MemoryItem 的展示字段（纯函数 · 可见面；契约 payload 不变）。 */
export function getMemoryItemDisplay(item: MemoryItem, translate: TranslateFn): MemoryItemDisplay {
  if (item.type === 'bookmark') {
    return {
      title: formatSavedTitleForUserDisplay(item.payload.title, item.payload.url),
      subtitle: item.payload.domain,
      url: item.payload.url,
      ...(item.clues.note?.trim() ? { note: item.clues.note.trim() } : {}),
      typeLabel: translate('type_label_bookmark')
    }
  }

  const source = resolveTextExcerptSource(item)
  // 正式标题：仅 llm / user；derived / 缺省不冒充正式标题（Vault / Recall 卡）
  const titleSource = item.clues.titleSource
  const formalTitle =
    (titleSource === 'llm' || titleSource === 'user') && item.clues.title?.trim()
      ? item.clues.title.trim()
      : ''
  // 扫读卡显示层去 Markdown 符号；契约面 selectedText 不变
  return {
    title: formalTitle,
    subtitle: source.provenanceLabel,
    url: source.sourceUrl ?? '',
    excerpt: previewExcerptText(item.payload.selectedText, item.clues.captureEntry),
    ...(item.clues.note?.trim() ? { note: item.clues.note.trim() } : {}),
    typeLabel: translate('type_label_excerpt')
  }
}

/**
 * 生成命中解释文案（兼容旧调用）。
 * 仅有字段列表、无线索时退化为字段名列表。
 */
export function formatMatchedFields(
  matchedFields: string[],
  translate: TranslateFn,
  clue = ''
): string {
  if (!clue.trim()) {
    const unique = [
      ...new Set(
        matchedFields
          .map(field => getRecallMatchFieldLabel(field, translate))
          .filter((label): label is string => Boolean(label))
      )
    ]
    if (unique.length === 0) {
      return translate('explain_content_related')
    }
    return translate('explain_matched_prefix', unique.join(translate('explain_list_separator')))
  }

  return explainRecallMatch({ clue, matchedFields }, translate).reasonLine
}
