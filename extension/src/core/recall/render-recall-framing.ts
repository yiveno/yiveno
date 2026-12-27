/**
 * 将 RecallFramingFacts 渲染为助手气泡静态文案（P1→P6 优先级）。
 */
import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import type {
  RecallFramingBucket,
  RecallFramingFacts,
  RecallFramingRetrievalPath,
  RecallFramingUnderstood
} from '@/core/recall/recall-framing-facts'

const OBJECT_TYPE_LABEL_KEYS: Record<string, MessageKey> = {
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

/** 内部 timeLabel → 用户可见美式英语短语（经 i18n；禁止把 snake_case 原样露出）。 */
const TIME_LABEL_MESSAGE_KEYS: Record<string, MessageKey> = {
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

function joinSentences(parts: string[]): string {
  return parts.filter(part => part.trim().length > 0).join(' ')
}

/** 拼接 Framing 句子（LLM 润色后与 P6 计数拼接）。 */
export function joinRecallFramingSentences(parts: string[]): string {
  return joinSentences(parts)
}

function renderUnderstood(understood: RecallFramingUnderstood, translate: TranslateFn): string {
  const segments: string[] = []

  if (understood.objectTypes.length > 0) {
    const labels = understood.objectTypes.map(type =>
      translate(OBJECT_TYPE_LABEL_KEYS[type] ?? 'framing_object_generic', [type])
    )
    segments.push(
      translate('framing_p1_object_types', [labels.join(translate('framing_list_sep'))])
    )
  }

  if (understood.timeLabel) {
    const timeKey = TIME_LABEL_MESSAGE_KEYS[understood.timeLabel]
    const timePhrase = timeKey ? translate(timeKey) : understood.timeLabel.split('_').join(' ')
    const timeFrameKey: MessageKey =
      understood.timeConfidence === 'low' ? 'framing_p1_time_soft' : 'framing_p1_time'
    segments.push(translate(timeFrameKey, [timePhrase]))
  }

  if (understood.contentTerms.length > 0) {
    const terms = understood.contentTerms.slice(0, 3).join(translate('framing_list_sep'))
    segments.push(translate('framing_p1_terms', [terms]))
  } else if (segments.length === 0) {
    segments.push(translate('framing_p1_generic'))
  }

  if (understood.noteHint) {
    segments.push(translate('framing_p1_note_hint'))
  }

  return segments.join(' ')
}

function renderRetrievalPath(path: RecallFramingRetrievalPath, translate: TranslateFn): string {
  // P2 始终报实际匹配来源（检索路径）；弱档把握度交给 P4，勿在此再套「可能相关」以免与 P4 重复。
  const keyByPath: Record<RecallFramingRetrievalPath, MessageKey> = {
    literal: 'framing_p2_literal',
    constraint_neighborhood: 'framing_p2_constraint',
    hybrid: 'framing_p2_hybrid',
    memory_note: 'framing_p2_memory_note',
    mixed: 'framing_p2_mixed'
  }
  return translate(keyByPath[path])
}

function renderBucket(bucket: RecallFramingBucket, translate: TranslateFn): string {
  if (bucket.labelKey === 'framing_bucket_domain' && bucket.domain) {
    return translate(bucket.labelKey, [bucket.domain, String(bucket.count)])
  }
  return translate(bucket.labelKey, [String(bucket.count)])
}

function renderBuckets(buckets: RecallFramingBucket[], translate: TranslateFn): string {
  if (buckets.length === 0) {
    return ''
  }
  const labels = buckets.map(bucket => renderBucket(bucket, translate))
  return translate('framing_p3_prefix', [labels.join(translate('framing_list_sep'))])
}

/**
 * 立场句：由真实理解证据参数化；禁止置信百分比；无证据不编造「不错的起点」。
 * - 有 stanceEvidenceTerms（卡字段含校验）→ 「对上了…这类措辞」
 * - contentTerms 未过卡字段校验 → 不得声称对上；改走类型/时间/弱档
 * - 弱候选且无槽位证据 → framing_p4_weak（可能相关、不够钉死）
 * - 强邻域且无槽位证据 → 省略立场句
 */
function renderStance(
  stance: 'confident_neighborhood' | 'weak_candidates',
  understood: RecallFramingUnderstood,
  translate: TranslateFn,
  stanceEvidenceTerms?: readonly string[]
): string {
  // 弱候选优先弱标注（纠错十九 · S4）：不因 contentTerms 冒充「对上了」
  if (stance === 'weak_candidates') {
    return translate('framing_p4_weak')
  }
  // 显式传入（含空数组）时以卡字段校验结果为准；未传则兼容旧调用用 contentTerms
  const claimTerms =
    stanceEvidenceTerms !== undefined ? stanceEvidenceTerms : understood.contentTerms
  if (claimTerms.length > 0) {
    const terms = claimTerms.slice(0, 3).join(translate('framing_list_sep'))
    return translate('framing_p4_evidence_terms', [terms])
  }
  if (understood.objectTypes.length > 0) {
    const labels = understood.objectTypes.map(type =>
      translate(OBJECT_TYPE_LABEL_KEYS[type] ?? 'framing_object_generic', [type])
    )
    return translate('framing_p4_evidence_type', [labels.join(translate('framing_list_sep'))])
  }
  if (understood.timeLabel) {
    const timeKey = TIME_LABEL_MESSAGE_KEYS[understood.timeLabel]
    const timePhrase = timeKey ? translate(timeKey) : understood.timeLabel.split('_').join(' ')
    return translate('framing_p4_evidence_time', [timePhrase])
  }
  return ''
}

function renderAmbiguity(
  promptKey: MessageKey,
  translate: TranslateFn,
  objectType?: string
): string {
  if (promptKey === 'framing_ambiguity_type_mix' && objectType) {
    const typeLabel = translate(OBJECT_TYPE_LABEL_KEYS[objectType] ?? 'framing_object_generic', [
      objectType
    ])
    return translate(promptKey, [typeLabel])
  }
  return translate(promptKey)
}

function renderCounts(total: number, shown: number, translate: TranslateFn): string {
  if (total <= 0) {
    return ''
  }
  if (shown >= total) {
    return translate('framing_p6_all', [String(total)])
  }
  return translate('framing_p6_partial', [String(total), '1', String(shown)])
}

/** P6：仅计数句（LLM 润色后 deterministic 拼接）。 */
export function renderRecallFramingCounts(
  facts: RecallFramingFacts,
  translate: TranslateFn
): string {
  if (facts.kind !== 'candidates') {
    return ''
  }
  return renderCounts(facts.counts.total, facts.counts.shown, translate)
}

export type RenderRecallFramingOptions = {
  /**
   * 跳过 P1「听成了什么」散文（由 Side Panel 理解回声芯片承接，避免重复）。
   */
  omitUnderstood?: boolean
  /**
   * 跳过 P6 计数句（有邻域卡时由卡前紧凑计数承接，避免卡后说明书再报一遍）。
   */
  omitCounts?: boolean
}

/** P1–P5 规则正文（不含 P6 计数）。 */
export function renderRecallFramingRulesBody(
  facts: RecallFramingFacts,
  translate: TranslateFn,
  options: RenderRecallFramingOptions = {}
): string {
  const includeUnderstood = options.omitUnderstood !== true

  if (facts.kind === 'missing_topic') {
    // 与 miss 层 R11 长版同一句，避免 Framing / miss 分流两套文案
    return translate('popup_reply_miss_missing_topic')
  }

  if (facts.kind === 'guess') {
    if (facts.emptyKind === 'constrained_none') {
      // with-guess 版 miss 文案已含「只是猜测，不是答案」，勿再拼 disclaimer
      const parts = [
        ...(includeUnderstood ? [renderUnderstood(facts.understood, translate)] : []),
        translate('popup_followup_miss_constrained_empty_with_guess')
      ]
      return joinSentences(parts)
    }
    const parts = [
      ...(includeUnderstood ? [renderUnderstood(facts.understood, translate)] : []),
      translate('framing_guess_unconstrained'),
      translate('framing_guess_disclaimer')
    ]
    return joinSentences(parts)
  }

  const parts: string[] = [
    ...(includeUnderstood ? [renderUnderstood(facts.understood, translate)] : []),
    renderRetrievalPath(facts.retrievalPath, translate),
    renderBuckets(facts.buckets, translate),
    renderStance(facts.stance, facts.understood, translate, facts.stanceEvidenceTerms)
  ]

  if (facts.ambiguity) {
    parts.push(renderAmbiguity(facts.ambiguity.promptKey, translate, facts.ambiguity.objectType))
  }

  // 配额降级：明示本机规则 + 契合排序暂不可用；不假装智能排序（配额 tip 另保留）
  if (facts.rulesQuotaDegraded === true) {
    parts.push(translate('framing_rules_quota_degraded'))
  }
  if (facts.rulesFallbackDegraded === true) {
    parts.push(translate('framing_rules_fallback_degraded'))
  }

  return joinSentences(parts)
}

/** 将 Framing 事实渲染为单段气泡文案。 */
export function renderRecallFraming(
  facts: RecallFramingFacts,
  translate: TranslateFn,
  options: RenderRecallFramingOptions = {}
): string {
  if (facts.kind === 'guess' || facts.kind === 'missing_topic') {
    return renderRecallFramingRulesBody(facts, translate, options)
  }

  const body = renderRecallFramingRulesBody(facts, translate, options)
  if (options.omitCounts === true) {
    return body
  }
  return joinSentences([body, renderRecallFramingCounts(facts, translate)])
}
