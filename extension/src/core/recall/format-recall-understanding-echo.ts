/**
 * 理解回声：把合并后 Parsed 槽位压成可扫芯片（§7.0）。
 * 只露真实闭集槽位 + 线索字面 token；禁止 Thinking / 编造主题。
 * 可纠错切片：类型/时间 Replace；内容词 Exclude（行为/附注本切片只读）。
 */

import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import { filterConceptGrainContentTerms } from '@/core/recall/content-term-concept-grain'
import {
  dropContentTermsNearDuplicateOfExcluded,
  mergeNearDuplicateContentTerms
} from '@/core/recall/content-term-near-duplicate'
import type { RecallRelativeTimeLabel } from '@/core/recall/parse-recall-clue-lexicon'
import type {
  ParsedRecallClue,
  RecallBehaviorHint,
  RecallObjectType
} from '@/core/recall/parse-recall-clue-types'
import type { RecallFramingUnderstood } from '@/core/recall/recall-framing-facts'

const OBJECT_TYPE_LABEL_KEYS: Record<RecallObjectType, MessageKey> = {
  poem: 'framing_object_poem',
  article: 'framing_object_article',
  song: 'framing_object_song',
  video: 'framing_object_video',
  code: 'framing_object_code',
  command: 'framing_object_command',
  page: 'framing_object_page',
  password: 'framing_object_password',
  quote: 'framing_object_quote',
  bookmark: 'framing_object_bookmark'
}

const TIME_LABEL_MESSAGE_KEYS: Record<RecallRelativeTimeLabel, MessageKey> = {
  today: 'framing_time_today',
  yesterday: 'framing_time_yesterday',
  day_before_yesterday: 'framing_time_day_before_yesterday',
  last_week: 'framing_time_last_week',
  recent: 'framing_time_recent',
  a_while_ago: 'framing_time_a_while_ago',
  last_month: 'framing_time_last_month',
  few_months_ago: 'framing_time_few_months_ago',
  long_ago: 'framing_time_long_ago'
}

const BEHAVIOR_LABEL_KEYS: Record<RecallBehaviorHint, MessageKey> = {
  half_read: 'popup_recall_echo_behavior_half_read',
  often_opened: 'popup_recall_echo_behavior_often_opened',
  recently_saved: 'popup_recall_echo_behavior_recently_saved'
}

/** 内容词芯片上限（其余留给气泡 Framing / 用户续打）。 */
const MAX_CONTENT_TERM_CHIPS = 3

/** 回声芯片槽位种类（闭集）。 */
export type RecallUnderstandingEchoChipKind =
  | 'object_type' // 对象类型
  | 'time' // 相对时间
  | 'behavior' // 行为提示（本切片只读）
  | 'note' // 附注指向（本切片只读）
  | 'content_term' // 内容词（须过概念粒度护栏）
  | 'fit_context' // 处境契合摘要（只读）
  | 'undecomposed' // 主题未拆到概念粒度（只读归因；不静默吞）

/** 处境摘要芯片最多展示短语数。 */
const MAX_FIT_CONTEXT_PHRASES_IN_CHIP = 2

/**
 * 理解回声芯片模型。
 * `correctable`：本切片可点开纠错菜单（类型/时间换槽；内容词排除）。
 */
export type RecallUnderstandingEchoChip = {
  id: string
  kind: RecallUnderstandingEchoChipKind
  label: string
  correctable: boolean
  objectType?: RecallObjectType
  timeLabel?: RecallRelativeTimeLabel
  contentTerm?: string
}

export type RecallUnderstandingEchoSource = Pick<
  RecallFramingUnderstood,
  'objectTypes' | 'contentTerms' | 'behaviorHints' | 'noteHint' | 'fitContext'
> & {
  timeLabel?: string
  timeConfidence?: 'high' | 'low'
  /** 已排除主题词：展示时吞掉其 CJK 近重复短词，防排除长词后短 chip 复活 */
  excludeContentTerms?: readonly string[]
}

/** 对象类型 → i18n key（纠错菜单复用）。 */
export function recallObjectTypeLabelKey(type: RecallObjectType): MessageKey {
  return OBJECT_TYPE_LABEL_KEYS[type]
}

/** 相对时间 label → i18n key（纠错菜单复用）。 */
export function recallTimeLabelMessageKey(label: RecallRelativeTimeLabel): MessageKey {
  return TIME_LABEL_MESSAGE_KEYS[label]
}

/** 从 Parsed 抽回声源；无有意义槽位时返回 null。 */
export function recallUnderstandingEchoSourceFromParsed(
  parsed: ParsedRecallClue | null | undefined
): RecallUnderstandingEchoSource | null {
  if (!parsed) {
    return null
  }
  // 类型锚进理解回声：与检索硬门一致，禁止类型词蒸发后只剩属性词
  const objectTypes =
    parsed.objectTypes && parsed.objectTypes.length > 0
      ? parsed.objectTypes
      : parsed.typeAnchor
        ? [parsed.typeAnchor]
        : []
  return {
    objectTypes,
    contentTerms: parsed.contentTerms ?? [],
    behaviorHints: parsed.behaviorHints ?? [],
    noteHint: parsed.noteHint === true,
    ...(parsed.timeRange?.label ? { timeLabel: parsed.timeRange.label } : {}),
    ...(parsed.timeConfidence ? { timeConfidence: parsed.timeConfidence } : {}),
    ...(parsed.fitContext && parsed.fitContext.length > 0 ? { fitContext: parsed.fitContext } : {}),
    ...(parsed.excludeContentTerms && parsed.excludeContentTerms.length > 0
      ? { excludeContentTerms: parsed.excludeContentTerms }
      : {})
  }
}

/**
 * 生成用户可见芯片模型（已翻译 label）。
 * 顺序：类型 → 时间 → 行为 → 附注 → 处境 → 内容词。
 */
export function formatRecallUnderstandingEchoChips(
  source: RecallUnderstandingEchoSource,
  translate: TranslateFn
): RecallUnderstandingEchoChip[] {
  const chips: RecallUnderstandingEchoChip[] = []

  for (const type of source.objectTypes) {
    const key = OBJECT_TYPE_LABEL_KEYS[type as RecallObjectType]
    if (!key) {
      continue
    }
    chips.push({
      id: `object_type:${type}`,
      kind: 'object_type',
      label: translate(key),
      correctable: true,
      objectType: type as RecallObjectType
    })
  }

  if (source.timeLabel) {
    const timeKey = TIME_LABEL_MESSAGE_KEYS[source.timeLabel as RecallRelativeTimeLabel]
    const timePhrase = timeKey ? translate(timeKey) : source.timeLabel.split('_').join(' ')
    const label =
      source.timeConfidence === 'low'
        ? translate('popup_recall_echo_time_soft', [timePhrase])
        : timePhrase
    chips.push({
      id: `time:${source.timeLabel}`,
      kind: 'time',
      label,
      correctable: Boolean(timeKey),
      ...(timeKey ? { timeLabel: source.timeLabel as RecallRelativeTimeLabel } : {})
    })
  }

  for (const hint of source.behaviorHints) {
    const key = BEHAVIOR_LABEL_KEYS[hint as RecallBehaviorHint]
    if (!key) {
      continue
    }
    chips.push({
      id: `behavior:${hint}`,
      kind: 'behavior',
      label: translate(key),
      correctable: false
    })
  }

  if (source.noteHint) {
    chips.push({
      id: 'note',
      kind: 'note',
      label: translate('popup_recall_echo_note'),
      correctable: false
    })
  }

  const fitPhrases = (source.fitContext ?? [])
    .map(p => p.trim())
    .filter(Boolean)
    .slice(0, MAX_FIT_CONTEXT_PHRASES_IN_CHIP)
  if (fitPhrases.length > 0) {
    chips.push({
      id: `fit_context:${fitPhrases.map(p => p.toLowerCase()).join('|')}`,
      kind: 'fit_context',
      label: translate('popup_recall_echo_fit_context', [fitPhrases.join(' · ')]),
      correctable: false
    })
  }

  // 概念粒度护栏 → 近重复合并（只留长者）→ 相对已排除近重复再剔短词；检索词集不动
  const { kept: grainTerms, dropped: grainDropped } = filterConceptGrainContentTerms(
    source.contentTerms
  )
  const withoutExcludedNearDup = dropContentTermsNearDuplicateOfExcluded(
    grainTerms,
    source.excludeContentTerms ?? []
  )
  const { merged: displayTerms } = mergeNearDuplicateContentTerms(withoutExcludedNearDup)
  for (const term of displayTerms.slice(0, MAX_CONTENT_TERM_CHIPS)) {
    const trimmed = term.trim()
    if (!trimmed) {
      continue
    }
    // 内容词 label 裸词面（i18n `$1`）：chip 描边即边界，禁外层书名号/引号
    chips.push({
      id: `content_term:${trimmed.toLowerCase()}`,
      kind: 'content_term',
      label: translate('popup_recall_echo_term', [trimmed]),
      correctable: true,
      contentTerm: trimmed
    })
  }

  // 有内容词候选但全部未过护栏、且本行无其它槽 → 诚实归因「主题未拆解」，禁止静默空行
  const hasOtherSlots =
    source.objectTypes.length > 0 ||
    Boolean(source.timeLabel) ||
    source.behaviorHints.length > 0 ||
    source.noteHint ||
    (source.fitContext?.length ?? 0) > 0
  if (
    grainDropped.length > 0 &&
    displayTerms.length === 0 &&
    !hasOtherSlots &&
    chips.length === 0
  ) {
    chips.push({
      id: 'undecomposed:content_terms',
      kind: 'undecomposed',
      label: translate('popup_recall_echo_undecomposed'),
      correctable: false
    })
  }

  return chips
}

/**
 * 去掉芯片 label 外层引号，避免 aria「改掉「…」」双重包裹。
 * 内容词芯片已改裸词面；本函数仍兼容旧引号 label / 已排除行历史数据。
 */
export function stripEchoChipOuterQuotes(label: string): string {
  const trimmed = label.trim()
  if (trimmed.length < 2) {
    return trimmed
  }
  const start = trimmed[0]
  const end = trimmed[trimmed.length - 1]
  const paired =
    (start === '「' && end === '」') ||
    (start === '\u201c' && end === '\u201d') ||
    (start === '"' && end === '"')
  return paired ? trimmed.slice(1, -1) : trimmed
}

/** 纠错控件 aria/title：恰好包一层引号（经 i18n）。 */
export function formatEchoCorrectAriaLabel(label: string, translate: TranslateFn): string {
  return translate('popup_recall_echo_correct_aria', [stripEchoChipOuterQuotes(label)])
}

/**
 * 已排除芯片（理解行下方独立一排；无项则调用方不挂载）。
 * 词面来自 `excludeContentTerms`；还原图标恢复走 accumulated 突变，不新造过滤。
 */
export type RecallExcludedEchoChip = {
  id: string
  label: string
  contentTerm: string
}

/** 从排除槽生成已排除芯片；空则 []。label 裸词面（虚线框即边界）。 */
export function formatRecallExcludedEchoChips(
  excludeContentTerms: readonly string[] | undefined,
  translate: TranslateFn
): RecallExcludedEchoChip[] {
  if (!excludeContentTerms || excludeContentTerms.length === 0) {
    return []
  }
  // 与理解行同护栏 + 近重复合并：排除行只留更完整形态
  const { kept: grainTerms } = filterConceptGrainContentTerms(excludeContentTerms)
  const { merged: displayTerms } = mergeNearDuplicateContentTerms(grainTerms)
  const chips: RecallExcludedEchoChip[] = []
  const seen = new Set<string>()
  for (const term of displayTerms) {
    const trimmed = term.trim()
    if (!trimmed) {
      continue
    }
    const key = trimmed.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    chips.push({
      id: `exclude_term:${key}`,
      label: translate('popup_recall_echo_term', [trimmed]),
      contentTerm: trimmed
    })
  }
  return chips
}
