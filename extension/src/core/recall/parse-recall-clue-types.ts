import { z } from 'zod'

/**
 * Topic / clue embedding 向量。
 * TS 5.7+ 起 `Float32Array` 默认 buffer 为 `ArrayBuffer`；embedding 通道与
 * `new Float32Array(...)` 在部分 lib 下仍产出 `ArrayBufferLike`，用此别名贯通赋值。
 */
export type EmbeddingVector = Float32Array<ArrayBufferLike>

const EmbeddingVectorSchema = z.custom<EmbeddingVector>(
  (v): v is EmbeddingVector => v instanceof Float32Array
)

/**
 * P0 可识别的对象类型（与 enrichment tags 对齐用英文 slug）。
 * - poem：诗
 * - article：文章
 * - song：歌曲
 * - video：视频
 * - code：代码
 * - command：命令
 * - page：页面
 * - password：密码
 * - quote：引文
 * - bookmark：书签（对应 MemoryItem.type=bookmark；非内容主题）
 */
export const RecallObjectTypeSchema = z.enum([
  'poem', // 诗
  'article', // 文章
  'song', // 歌曲
  'video', // 视频
  'code', // 代码
  'command', // 命令
  'page', // 页面
  'password', // 密码
  'quote', // 引文
  'bookmark' // 书签
])

export type RecallObjectType = z.infer<typeof RecallObjectTypeSchema>

/**
 * P0 弱行为提示（无精确阅读进度时仅作加权/追问信号）。
 * - half_read：看了一半 / 未读完
 * - often_opened：常打开 / 反复听
 * - recently_saved：刚保存
 */
export const RecallBehaviorHintSchema = z.enum([
  'half_read', // 未读完
  'often_opened', // 常打开
  'recently_saved' // 刚保存
])

export type RecallBehaviorHint = z.infer<typeof RecallBehaviorHintSchema>

/**
 * 偏好排序算子（仅 LLM 语义识别；规则路径不产）。
 * - most_frequent：最常看 / 看得最多（无标记偏好默认）
 * - favorite：最喜欢（频次衰减近似）
 * - recent_frequent：最近总看
 */
export const PreferenceOperatorSchema = z.enum([
  'most_frequent', // 最常看
  'favorite', // 最喜欢
  'recent_frequent' // 最近总看
])

export type PreferenceOperator = z.infer<typeof PreferenceOperatorSchema>

/**
 * 偏好目标粒度。
 * - site：网站
 * - page：文章 / 具体页面（v1 仍按网站答，并说明）
 */
export const PreferenceTargetSchema = z.enum([
  'site', // 网站
  'page' // 文章 / 页面
])

export type PreferenceTarget = z.infer<typeof PreferenceTargetSchema>

/**
 * 解析置信度：供编排层决定直给 / 候选 / 追问。
 * - high：多槽位齐全
 * - medium：部分约束
 * - low：仅弱信号
 */
export const RecallClueConfidenceSchema = z.enum([
  'high', // 高
  'medium', // 中
  'low' // 低
])

export type RecallClueConfidence = z.infer<typeof RecallClueConfidenceSchema>

/**
 * 用户意图（仅 LLM 路径产出）。
 * - recall：找东西（哪怕含糊）
 * - chitchat：闲聊 / 寒暄 / 与找东西无关
 * - question：事实问题（有直接答案，非找东西）
 * - instruction：指令 / 生成 / 提醒 / 删除（做不了的事）
 */
export const RecallClueIntentSchema = z.enum([
  'recall', // 找东西
  'chitchat', // 闲聊
  'question', // 事实问题
  'instruction' // 指令 / 生成 / 提醒 / 删除
])

export type RecallClueIntent = z.infer<typeof RecallClueIntentSchema>

/**
 * 相对时间约束置信度（ADR-011 · 由 timeLabel 确定性派生）。
 * - high：日历级口语 → 硬筛 timeRange
 * - low：糊时间印象 → 软排加分，禁止仅因时间硬空
 */
export const RecallTimeConfidenceSchema = z.enum([
  'high', // 高置信：硬筛
  'low' // 低置信：软排
])

export type RecallTimeConfidence = z.infer<typeof RecallTimeConfidenceSchema>

/**
 * 条件表达确定度（措辞坚定程度，非事实真假）。
 * - hedge：好像是 / 大概
 * - neutral：无标记
 * - firm：我记得很清楚
 */
export const ConditionCertaintySchema = z.enum([
  'hedge', // 犹豫
  'neutral', // 中性
  'firm' // 坚定
])

export type ConditionCertainty = z.infer<typeof ConditionCertaintySchema>

/**
 * 对话算子（规则表面检测；与 preferenceOperator 分计）。
 * - ascend_widen：升维/放宽（都行 / 也行 / doesn't matter）
 * - hedge_type_substitute：对冲类型替代（好像是电影来着）
 */
export const RecallDialogOperatorSchema = z.enum([
  'ascend_widen', // 升维 / 放宽
  'hedge_type_substitute' // 对冲类型替代
])

export type RecallDialogOperator = z.infer<typeof RecallDialogOperatorSchema>

/**
 * 各槽位表达确定度（LLM 抽取；缺失默认 neutral）。
 * behaviorHints / noteHint 不抽（非用户陈述条件）。
 */
export const ParsedClueCertaintySchema = z.object({
  /** 时间槽确定度 */
  timeRange: ConditionCertaintySchema.optional(),
  /** 偏好算子确定度 */
  preferenceOperator: ConditionCertaintySchema.optional(),
  /** 内容词 → 确定度 */
  contentTerms: z.record(z.string(), ConditionCertaintySchema).optional(),
  /** 对象类型 → 确定度 */
  objectTypes: z.record(z.string(), ConditionCertaintySchema).optional()
})

export type ParsedClueCertainty = z.infer<typeof ParsedClueCertaintySchema>

/**
 * Recall 主题锚（H-topic · 根节点）——Recall 的必要条件，决定候选空间。
 * - source=content：内容大意（C）的非泛词
 * - source=goal：当时目标/附注指向（G）
 * - strength=strong：≥1 具体内容词；weak：仅附注指向
 * 来源/时间/行为/感受不构成主题（它们是 clue / preference，不是 topic）。
 */
export const RecallTopicSchema = z.object({
  terms: z.array(z.string()),
  source: z.enum([
    'content', // 内容大意（C）
    'goal' // 当时目标 / 附注指向（G）
  ]),
  strength: z.enum([
    'strong', // 强：≥1 具体内容词
    'weak' // 弱：仅附注指向等
  ]),
  /**
   * Topic embedding 向量（Gap 5 · D3-C 语义化）。
   * 由 `deriveTopicEmbedding` 产出；undefined 时 topicLookup 走词法路径。
   */
  embedding: EmbeddingVectorSchema.optional()
})

export type RecallTopic = z.infer<typeof RecallTopicSchema>

/**
 * 时间约束字段归属（台账 recall-time-field-layers）。
 * - saved：保存/行为侧（存的/听过/看过/读过）
 * - published：发表/发布（无存储时须降软，禁止静默映射 saved）
 * - highlighted：划重点/批注时刻
 * - ambiguous：裸时间（去年那篇）— 只软加分不硬门
 */
export const RecallTimeFieldSchema = z.enum([
  'saved', // 保存 / 行为侧
  'published', // 发表 / 发布
  'highlighted', // 划重点 / 批注
  'ambiguous' // 裸时间，字段未明示
])

export type RecallTimeField = z.infer<typeof RecallTimeFieldSchema>

/** 相对时间窗（ISO 8601），闭区间 [from, to]。 */
export const RecallTimeRangeSchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  /** 命中的相对时间标签，便于调试与追问模板。 */
  label: z.string().min(1),
  /**
   * 字段归属；缺省按历史三字段 OR（兼容）。
   * 有值时 memoryItemInTimeRange 按 field 收口。
   */
  field: RecallTimeFieldSchema.optional()
})

export type RecallTimeRange = z.infer<typeof RecallTimeRangeSchema>

/**
 * RecallResult 中携带的 Topic 信息（窄子集）。
 *
 * 仅含 Gap 3/5 落地所需的最小字段。
 * - displayName + tokens：Gap 3 落地（供 UI / Debug 展示）。
 * - embedding：Gap 5 落地（供 topicLookup embedding 路径调用）。
 * 不含完整 parsed.topic（source / strength 供管线内部使用，不对外暴露）。
 */
export const TopicDescriptorSchema = z.object({
  /** Topic 词面的规范化表示（供 UI / Debug 展示）。 */
  displayName: z.string(),
  /** Topic 检索词（terms 的子集，用于候选加载先验约束 · Gap 1）。 */
  tokens: z.array(z.string()),
  /**
   * Topic embedding 向量（Gap 5 · D3-C 语义化）。
   * 由 `deriveTopicEmbedding` 产出；undefined 时 topicLookup 走词法路径。
   */
  embedding: EmbeddingVectorSchema.optional()
})

export type TopicDescriptor = z.infer<typeof TopicDescriptorSchema>

/**
 * 口语线索解析结果（P0）。
 * 由 orchestrate-keyword-recall / HybridRecallBackend 消费。
 */
export const ParsedRecallClueSchema = z.object({
  /** 本轮（或合并后）线索原文 */
  raw: z.string(),
  /**
   * Recall 主题锚（H-topic · 根节点）；Recall 的必要条件。
   * 仅内容大意（C · content）/ 当时目标（G · goal）构成；来源/时间/行为/感受不构成。
   * 缺省时由 `deriveRecallTopic` 从 contentTerms / noteHint 派生。
   */
  topic: RecallTopicSchema.optional(),
  /** 相对时间闭合窗；无则不按时间硬筛/软排 */
  timeRange: RecallTimeRangeSchema.optional(),
  /** 有 timeRange 时必有；high=硬筛，low=软排（ADR-011）。 */
  timeConfidence: RecallTimeConfidenceSchema.optional(),
  /** 对象类型闭集（可多选）；缺省 = 未听出类型；检索侧可软排/加权 */
  objectTypes: z.array(RecallObjectTypeSchema).optional(),
  /**
   * 语义类型锚（硬门）：线索点名的形态（歌/视频/文章…）。
   * 与 MemoryItem.type（bookmark / text_excerpt 资产 kind）分计；
   * 与 objectTypes 同源闭集，但本字段专供硬过滤与理解回声，避免类型词仅被剥进 content 后蒸发。
   * 有值时候选须过类型证据硬门；空集 → 按类型诚实弃答。
   */
  typeAnchor: RecallObjectTypeSchema.optional(),
  /**
   * 未知对象类型的原文词（如“播客”“菜谱”）；只进 contentTerms，永不进硬筛。
   * R7：10 类闭集装不下时，模型填这里、不要猜枚举。
   */
  objectTypeOther: z.string().min(1).max(40).optional(),
  /** 行为提示闭集；缺省 = 无行为槽 */
  behaviorHints: z.array(RecallBehaviorHintSchema).optional(),
  /**
   * 偏好排序算子（纯偏好问题）；缺省 = 非偏好排序。
   * 与 behaviorHints（half_read 等）不同：本槽只触发独立行为排序路径。
   */
  preferenceOperator: PreferenceOperatorSchema.optional(),
  /**
   * 偏好目标；有 preferenceOperator 时通常有值；缺省按 site。
   */
  preferenceTarget: PreferenceTargetSchema.optional(),
  /**
   * 对话算子（升维/放宽 / 对冲类型替代）；缺省 = 无算子。
   * 规则表面检测；残片不得进 contentTerms（见 recall-dialog-operators）。
   */
  dialogOperators: z.array(RecallDialogOperatorSchema).optional(),
  /** true = 线索指向附注（MemoryItem.clues.note） */
  noteHint: z.boolean().optional(),
  /** 剥掉时间/类型/行为/附注指向词与填充词后的检索词。 */
  contentTerms: z.array(z.string()),
  /**
   * 跨语言桥接词（retrieval-only）：contentTerms 的跨语言等价词。
   * 仅检索/佐证用；**不**进 UI「理解成」；禁止合并进 contentTerms。
   * 规则解析路径不产本字段。
   */
  bridgeTerms: z.array(z.string()).optional(),
  /**
   * 用户**明确要求排除**的内容词（闭集产品槽）。
   * 仅来自明确否定跨度（如 not the … / except the …）；不得把 uncertain（not sure）或孤立 not 写入。
   * 与 contentTerms 互斥（同词保留正词、移出本槽）；检索侧对命中词面的候选硬过滤。
   */
  excludeContentTerms: z.array(z.string()).optional(),
  /**
   * 用户**明确要求排除**的对象类型（闭集 · 与 objectTypes 同源）。
   * 来自否定+类型表面（不要视频 / not videos / 别给我歌）；不得进 objectTypes / typeAnchor。
   * 与 objectTypes 冲突时本槽优先并摘除正向锚；检索侧硬剔除命中类型的候选（无 soft 回退）。
   */
  excludeObjectTypes: z.array(RecallObjectTypeSchema).optional(),
  /**
   * 处境契合软槽（LLM 抽取；不进检索硬门 / ConditionSlot）。
   * 描述用户当下处境、动机、期望调性；仅供契合重排与理解回声。
   */
  fitContext: z.array(z.string()).optional(),
  /**
   * 软避让调性（LLM 抽取；不硬切、不进 ConditionSlot）。
   * 与 fitContext 配套：冲突候选降队尾，不隐藏。
   */
  softAvoidContext: z.array(z.string()).optional(),
  /** 解析整体置信度；编排据此决定直给 / 弱邻域 / 追问 */
  confidence: RecallClueConfidenceSchema,
  /**
   * 各槽位表达确定度（LLM 抽取；不参与 grounding；缺省 = 全 neutral）。
   * 描述用户措辞坚定程度，不描述库内匹配。
   */
  certainty: ParsedClueCertaintySchema.optional(),
  /**
   * 画像可查性意图（「你了解我多少」）。
   * true → 走画像摘要路径，不进文档池检索；与 behaviorHints/noteHint 无关。
   */
  portraitQuery: z.boolean().optional(),
  /** 用户意图；缺省 = recall（规则路径不产意图） */
  intent: RecallClueIntentSchema.optional(),
  /** intent=chitchat|question|instruction 时的自然回复（LLM 生成，同 clue 语言）；recall 时缺省 */
  assistantReply: z.string().optional(),
  /**
   * LLM crisis_flag：第一人称明确自伤/自杀；true → 出危机卡（L0 未拦时的 L1 兜底）。
   */
  crisisFlag: z.boolean().optional()
})

export type ParsedRecallClue = z.infer<typeof ParsedRecallClueSchema>
