import type { PortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import type {
  RecallExcludedEchoChip,
  RecallUnderstandingEchoChip
} from '@/core/recall/format-recall-understanding-echo'
import type { RecallFramingFacts } from '@/core/recall/recall-framing-facts'
import type { RecallShellTextSegment } from '@/core/recall/recall-shell-empty-copy'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

export type RecallSuggestion = {
  id: string
  label: string
  value: string
}

export type UserTurn = {
  id: string
  role: 'user'
  text: string
}

export type AssistantTurn = {
  id: string
  role: 'assistant'
  tone: 'confident' | 'uncertain' | 'miss' | 'error'
  text: string
  /**
   * 空库 miss 等：正文可点片段（如「同步书签」→ Settings 同步行）。
   * 有则优先于纯 `text` 渲染；`text` 仍为拼接纯文本回退。
   */
  textSegments?: RecallShellTextSegment[]
  /** 续找线程时展示：标明仍在本找，非新一轮 */
  contextStatus?: string
  primaryCard?: RecallCardModel | null
  /** 最近同类猜测卡（非 Top Pick）；与 primaryCard 互斥使用场景 */
  relatedGuessCard?: RecallCardModel | null
  /** 猜测卡上方硬标签文案 */
  relatedGuessLabel?: string
  /**
   * 排序池全量卡片（可多于首屏；展示用 visibleCount 截取）。
   */
  candidateCards?: RecallCardModel[]
  /** 当前可见条数（首屏 PAGE_SIZE，Show more 递增） */
  visibleCount?: number
  /** 相关总数（与 candidateCards.length 对齐；文案报 N） */
  rankedTotalCount?: number
  /** 可选列表眉题；高置信排序列表通常省略，由 reply 文案承担 */
  candidateSectionLabel?: string
  suggestions?: RecallSuggestion[]
  /**
   * SW 返回的 grounded Narrow 举例（可选经 LLM 润色）。
   * 缺省时 Side Panel 对本轮 candidateCards 再抽。
   */
  composerNarrowExamples?: string[]
  /** 列表级 Framing 事实；Show more 时重渲染 P6 计数。 */
  recallFramingFacts?: RecallFramingFacts
  /**
   * 理解回声芯片（已翻译）：本轮合并 Parsed 的真实槽位。
   * 可纠芯片点开菜单 → 合成英文 refine；与 Framing P1 互斥展示。
   */
  understandingEcho?: RecallUnderstandingEchoChip[]
  /**
   * 已排除内容词芯片（理解行下方独立一排；来自 excludeContentTerms）。
   * 无项不挂载；× 恢复正词并立刻重跑。
   */
  excludedEcho?: RecallExcludedEchoChip[]
  /**
   * LLM 失败/超时降级后的结果轻提示（已翻译）。
   * 仅 `rules_fallback`；断网 omit LLM（source=`rules`）不叠。
   * 与 `showTrialSignInPrompt` 互斥（登录块自带文案）。
   */
  deeperReadingTip?: string
  /**
   * 试用 LLM 配额用尽：本回合展示登录入口。
   */
  showTrialSignInPrompt?: boolean
  /**
   * 线索超长截断后的轻提示（已翻译）。
   * 仅 `clueTruncated`；与 `deeperReadingTip` 可叠加（两者独立）。
   */
  clueTruncatedTip?: string
  /**
   * 系统样式轻提示行（已翻译）：记录一次 dismiss 动作，不伪造用户发言。
   */
  systemNote?: string
  /**
   * 失败轮重试用的原线索；仅 tone 为 error 时设置。
   */
  retryClue?: string
  /**
   * 行为偏好结果下方独立跟进提示（已翻译；不进 LLM 正文）。
   */
  behaviorTryAnotherHint?: string
  /**
   * 画像可查性摘要视图（已翻译分组/措辞；批准/忽略交互）。
   */
  portraitSummaryView?: PortraitSummaryViewModel
  /**
   * SANE A1 异步补位中：首屏固定槽几何，缺卡位用 placeholder 占位。
   */
  saneFusionPending?: boolean
  /** 固定几何占位槽数（与真实卡合计 = 首屏 PAGE_SIZE）；完成后为 0（不留灰块）。 */
  sanePlaceholderCount?: number
  /**
   * SANE 曾挂几何：补位/fallback 后用 CSS 定高承接，避免卸 ol / 灰块消失导致跳动。
   */
  saneGeometryRetain?: boolean
  allowDismiss: boolean
}

export type ConversationTurn = UserTurn | AssistantTurn
