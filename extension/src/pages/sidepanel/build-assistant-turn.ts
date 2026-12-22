import type { PortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import type {
  RecallExcludedEchoChip,
  RecallUnderstandingEchoChip
} from '@/core/recall/format-recall-understanding-echo'
import type { RecallFramingFacts } from '@/core/recall/recall-framing-facts'
import type { RecallShellTextSegment } from '@/core/recall/recall-shell-empty-copy'
import type {
  ConversationTurn,
  AssistantTurn,
  RecallSuggestion
} from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

export function createAssistantTurn(input: {
  id: string
  tone: AssistantTurn['tone']
  text: string
  textSegments?: RecallShellTextSegment[]
  contextStatus?: string
  primaryCard?: RecallCardModel | null
  relatedGuessCard?: RecallCardModel | null
  relatedGuessLabel?: string
  candidateCards?: RecallCardModel[]
  visibleCount?: number
  rankedTotalCount?: number
  candidateSectionLabel?: string
  suggestions?: RecallSuggestion[]
  composerNarrowExamples?: string[]
  recallFramingFacts?: RecallFramingFacts
  understandingEcho?: RecallUnderstandingEchoChip[]
  excludedEcho?: RecallExcludedEchoChip[]
  deeperReadingTip?: string
  showTrialSignInPrompt?: boolean
  clueTruncatedTip?: string
  /** 系统样式轻提示行（dismiss 等）；不伪造用户发言 */
  systemNote?: string
  /** 失败轮重试用的原线索；仅 tone 为 error 时设置 */
  retryClue?: string
  /** 行为偏好跟进提示（已翻译） */
  behaviorTryAnotherHint?: string
  /** 画像可查性摘要视图 */
  portraitSummaryView?: PortraitSummaryViewModel
  /** SANE A1 pending */
  saneFusionPending?: boolean
  /** SANE 固定几何占位槽数 */
  sanePlaceholderCount?: number
  allowDismiss?: boolean
}): ConversationTurn {
  return {
    id: input.id,
    role: 'assistant',
    tone: input.tone,
    text: input.text,
    ...(input.textSegments === undefined ? {} : { textSegments: input.textSegments }),
    ...(input.contextStatus === undefined ? {} : { contextStatus: input.contextStatus }),
    ...(input.primaryCard === undefined ? {} : { primaryCard: input.primaryCard }),
    ...(input.relatedGuessCard === undefined ? {} : { relatedGuessCard: input.relatedGuessCard }),
    ...(input.relatedGuessLabel === undefined
      ? {}
      : { relatedGuessLabel: input.relatedGuessLabel }),
    ...(input.candidateCards === undefined ? {} : { candidateCards: input.candidateCards }),
    ...(input.visibleCount === undefined ? {} : { visibleCount: input.visibleCount }),
    ...(input.rankedTotalCount === undefined ? {} : { rankedTotalCount: input.rankedTotalCount }),
    ...(input.candidateSectionLabel === undefined
      ? {}
      : { candidateSectionLabel: input.candidateSectionLabel }),
    ...(input.suggestions === undefined ? {} : { suggestions: input.suggestions }),
    ...(input.composerNarrowExamples === undefined
      ? {}
      : { composerNarrowExamples: input.composerNarrowExamples }),
    ...(input.recallFramingFacts === undefined
      ? {}
      : { recallFramingFacts: input.recallFramingFacts }),
    ...(input.understandingEcho === undefined
      ? {}
      : { understandingEcho: input.understandingEcho }),
    ...(input.excludedEcho === undefined ? {} : { excludedEcho: input.excludedEcho }),
    ...(input.deeperReadingTip === undefined ? {} : { deeperReadingTip: input.deeperReadingTip }),
    ...(input.showTrialSignInPrompt === undefined
      ? {}
      : { showTrialSignInPrompt: input.showTrialSignInPrompt }),
    ...(input.clueTruncatedTip === undefined ? {} : { clueTruncatedTip: input.clueTruncatedTip }),
    ...(input.systemNote === undefined ? {} : { systemNote: input.systemNote }),
    ...(input.retryClue === undefined ? {} : { retryClue: input.retryClue }),
    ...(input.behaviorTryAnotherHint === undefined
      ? {}
      : { behaviorTryAnotherHint: input.behaviorTryAnotherHint }),
    ...(input.portraitSummaryView === undefined
      ? {}
      : { portraitSummaryView: input.portraitSummaryView }),
    ...(input.saneFusionPending === undefined
      ? {}
      : { saneFusionPending: input.saneFusionPending }),
    ...(input.sanePlaceholderCount === undefined
      ? {}
      : { sanePlaceholderCount: input.sanePlaceholderCount }),
    allowDismiss: input.allowDismiss ?? false
  }
}
