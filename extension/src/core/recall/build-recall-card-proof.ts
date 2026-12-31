/**
 * Recall 结果卡「对上行 + 差异行」渲染构建（纯函数，直接消费判定层透出 evidence，不做展示层反查）。
 *
 * 红线：
 * - 无预期槽位的维度不编差异句
 * - 空维整行不显
 * - 书签无正文维（既不输出正文对上，也不输出正文缺失差异）
 * - outcomePair 正负未分不渲染
 */

import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import {
  formatDatedNoteExplain,
  formatExplainInterpolationForDisplay,
  getRecallMatchFieldLabel,
  pickPrimaryMatchedField
} from '@/core/recall/explain-recall-match'
import { recallTimeLabelMessageKey } from '@/core/recall/format-recall-understanding-echo'
import type { RecallRelativeTimeLabel } from '@/core/recall/parse-recall-clue-lexicon'
import {
  mergeFieldTermHits,
  type RecallFieldHitKind,
  type RecallFieldTermHit,
  type RecallTimeEvidence
} from '@/core/recall/recall-match-evidence'
import type { RecallMatch } from '@/core/recall/recall-result'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_TERMS_PER_LINE = 3

/** 卡片依据行的语义维度。 */
export type RecallCardProofDimension =
  'title' | 'body' | 'source' | 'time' | 'note' | 'semantic' | 'constraint' | 'behavior'

/** 单条对上行或差异行。 */
export interface RecallCardProofLine {
  dimension: RecallCardProofDimension
  text: string
}

/** 卡片完整依据结果。 */
export interface RecallCardProof {
  /** 对上行列表（逐维命中理由） */
  matchLines: RecallCardProofLine[]
  /** 差异行列表（仅确有真值差异时出现） */
  diffLines: RecallCardProofLine[]
  /** 单行汇总（供 TTE ECS / aria-label 兼容；空时为空串） */
  summaryLine: string
}

const HIT_KIND_LABEL_KEYS: Partial<Record<RecallFieldHitKind, MessageKey>> = {
  inflection: 'recall_proof_hit_kind_inflection',
  acronym: 'recall_proof_hit_kind_acronym',
  fuzzy: 'recall_proof_hit_kind_fuzzy',
  bridge: 'recall_proof_hit_kind_bridge'
}

const KNOWN_TIME_LABELS = new Set<string>([
  'today',
  'yesterday',
  'day_before_yesterday',
  'last_week',
  'recent',
  'a_while_ago',
  'last_month',
  'few_months_ago',
  'long_ago'
])

function translateTimeTargetLabel(label: string, translate: TranslateFn): string {
  if (KNOWN_TIME_LABELS.has(label)) {
    return translate(recallTimeLabelMessageKey(label as RecallRelativeTimeLabel))
  }
  return label.split('_').join(' ')
}

/**
 * 将条目保存时刻转为相对距今时长（用于「存自 3 周前（非上周）」差异句）。
 * 无效时间或未来时间返回 null（不编造）。
 */
export function formatTimeDiffAgeLabel(
  savedAtIso: string | undefined,
  nowMs: number,
  translate: TranslateFn
): string | null {
  if (!savedAtIso?.trim()) {
    return null
  }
  const savedMs = Date.parse(savedAtIso)
  if (Number.isNaN(savedMs)) {
    return null
  }
  const diffMs = nowMs - savedMs
  if (diffMs < 0) {
    return null
  }
  const days = Math.floor(diffMs / DAY_MS)
  if (days <= 0) {
    return translate('recall_proof_age_today')
  }
  if (days === 1) {
    return translate('recall_proof_age_yesterday')
  }
  if (days === 2) {
    return translate('recall_proof_age_day_before_yesterday')
  }
  if (days < 7) {
    return translate('recall_proof_age_days_ago', [String(days)])
  }
  if (days < 28) {
    const weeks = Math.max(1, Math.floor(days / 7))
    return weeks === 1
      ? translate('recall_proof_age_week_one')
      : translate('recall_proof_age_weeks_ago', [String(weeks)])
  }
  if (days < 365) {
    const months = Math.max(1, Math.round(days / 30))
    return months === 1
      ? translate('recall_proof_age_month_one')
      : translate('recall_proof_age_months_ago', [String(months)])
  }
  const years = Math.max(1, Math.floor(days / 365))
  return years === 1
    ? translate('recall_proof_age_year_one')
    : translate('recall_proof_age_years_ago', [String(years)])
}

function formatSingleHitTerm(hit: RecallFieldTermHit, translate: TranslateFn): string {
  const displayTerm = formatExplainInterpolationForDisplay(hit.term)
  const kindKey = HIT_KIND_LABEL_KEYS[hit.kind]
  if (!kindKey) {
    return displayTerm
  }
  return translate('recall_proof_term_with_kind', [displayTerm, translate(kindKey)])
}

function formatHitTermsList(hits: readonly RecallFieldTermHit[], translate: TranslateFn): string {
  const deduped = mergeFieldTermHits(undefined, hits).slice(0, MAX_TERMS_PER_LINE)
  return deduped
    .map(hit => formatSingleHitTerm(hit, translate))
    .join(translate('explain_list_separator'))
}

function formatPlainTermsList(terms: readonly string[], translate: TranslateFn): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of terms) {
    const trimmed = raw.trim()
    if (!trimmed) {
      continue
    }
    const key = trimmed.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(formatExplainInterpolationForDisplay(trimmed))
    if (out.length >= MAX_TERMS_PER_LINE) {
      break
    }
  }
  return out.join(translate('explain_list_separator'))
}

function buildFieldContainsMatchLine(
  dimension: RecallCardProofDimension,
  fieldKey: string,
  hits: readonly RecallFieldTermHit[] | undefined,
  translate: TranslateFn
): RecallCardProofLine | null {
  const label = getRecallMatchFieldLabel(fieldKey, translate)
  if (!label) {
    return null
  }
  if (hits && hits.length > 0) {
    const termsText = formatHitTermsList(hits, translate)
    if (termsText) {
      const detail = translate('recall_proof_field_contains', [label, termsText])
      return {
        dimension,
        text: translate('recall_proof_match_line', [detail])
      }
    }
  }
  const related = translate('explain_reason_field_related', [label])
  return {
    dimension,
    text: translate('recall_proof_match_line', [related])
  }
}

function buildTimeProofLines(
  time: RecallTimeEvidence,
  nowMs: number,
  translate: TranslateFn
): { matchLine?: RecallCardProofLine; diffLine?: RecallCardProofLine } {
  const targetText = translateTimeTargetLabel(time.targetLabel, translate)
  if (!targetText) {
    return {}
  }
  if (time.inRange) {
    const key: MessageKey =
      time.matchedSource === 'lastOpenedAt'
        ? 'recall_proof_time_opened_match'
        : 'recall_proof_time_saved_match'
    const detail = translate(key, [targetText])
    return {
      matchLine: {
        dimension: 'time',
        text: translate('recall_proof_match_line', [detail])
      }
    }
  }

  const effectiveNow = time.nowMs ?? nowMs
  const ageLabel = formatTimeDiffAgeLabel(time.savedAtIso, effectiveNow, translate)
  if (!ageLabel) {
    return {}
  }
  const detail = translate('recall_proof_time_diff', [ageLabel, targetText])
  return {
    diffLine: {
      dimension: 'time',
      text: translate('recall_proof_diff_line', [detail])
    }
  }
}

/**
 * 构建单张结果卡的「对上行 + 差异行」结构。
 * 只消费判定层在 match / match.evidence 上透出的真实信号，不反查 clue、不编造未声明维度的差异。
 */
export function buildRecallCardProof(
  match: RecallMatch,
  translate: TranslateFn,
  options: { nowMs?: number } = {}
): RecallCardProof {
  const nowMs = options.nowMs ?? Date.now()
  const isBookmark = match.item.type === 'bookmark'
  const fieldHits = match.evidence?.fieldHits ?? {}
  // 红线：outcomePair 正负未分不渲染；hybridRrf / related_guess 属内部标记不直接当对上行
  const matchedSet = new Set(
    match.matchedFields.filter(
      field => field !== 'outcomePair' && field !== 'hybridRrf' && field !== 'related_guess'
    )
  )

  const matchLines: RecallCardProofLine[] = []
  const diffLines: RecallCardProofLine[] = []

  // 1. 特殊主路径：行为偏好 / 约束邻域（R1b：仅 primary 为邻域时才出「符合此类型」，禁虚标）
  const primaryField = pickPrimaryMatchedField(
    [...matchedSet],
    match.noteProvenance?.soleCorroboration === undefined
      ? undefined
      : { soleNoteCorroboration: match.noteProvenance.soleCorroboration }
  )
  if (primaryField === 'behavior_preference') {
    const detail = translate('explain_reason_behavior_preference')
    matchLines.push({
      dimension: 'behavior',
      text: translate('recall_proof_match_line', [detail])
    })
  } else if (primaryField === 'constraint_neighborhood') {
    const detail = translate('explain_reason_constraint_neighborhood')
    matchLines.push({
      dimension: 'constraint',
      text: translate('recall_proof_match_line', [detail])
    })
  }

  // 2. 标题维对上（书签 title / 摘录 excerptTitle）
  const titleHits = mergeFieldTermHits(fieldHits.title, fieldHits.excerptTitle ?? [])
  const hasTitleField = matchedSet.has('title') || matchedSet.has('excerptTitle')
  if (titleHits.length > 0 || hasTitleField) {
    const titleFieldKey =
      matchedSet.has('title') || fieldHits.title?.length ? 'title' : 'excerptTitle'
    const line = buildFieldContainsMatchLine('title', titleFieldKey, titleHits, translate)
    if (line) {
      matchLines.push(line)
    }
  }

  // 3. 正文维对上（红线：书签无正文维，仅 text_excerpt 可渲染正文对上）
  if (!isBookmark) {
    const bodyHits = mergeFieldTermHits(fieldHits.textExcerpt, fieldHits.excerptContext ?? [])
    const hasBodyField = matchedSet.has('textExcerpt') || matchedSet.has('excerptContext')
    if (bodyHits.length > 0 || hasBodyField) {
      const bodyFieldKey =
        matchedSet.has('textExcerpt') || fieldHits.textExcerpt?.length
          ? 'textExcerpt'
          : 'excerptContext'
      const line = buildFieldContainsMatchLine('body', bodyFieldKey, bodyHits, translate)
      if (line) {
        matchLines.push(line)
      }
    }
  }

  // 4. 来源维对上（domain / url / pageTitle / sourceLabel 合并，外加 currentTabDomain）
  const sourceFields = ['pageTitle', 'sourceLabel', 'domain', 'url'] as const
  const sourceHits = sourceFields.reduce<RecallFieldTermHit[]>(
    (acc, key) => mergeFieldTermHits(acc, fieldHits[key] ?? []),
    []
  )
  const matchedSourceField = sourceFields.find(
    key => (fieldHits[key]?.length ?? 0) > 0 || matchedSet.has(key)
  )
  if (sourceHits.length > 0 || matchedSourceField) {
    const line = buildFieldContainsMatchLine(
      'source',
      matchedSourceField ?? 'domain',
      sourceHits,
      translate
    )
    if (line) {
      matchLines.push(line)
    }
  }
  if (matchedSet.has('currentTabDomain') || match.evidence?.currentTabDomain) {
    const domain = match.evidence?.currentTabDomain?.trim()
    const detail = domain
      ? translate('recall_proof_current_tab_domain', [formatExplainInterpolationForDisplay(domain)])
      : translate('recall_proof_current_tab_domain_generic')
    matchLines.push({
      dimension: 'source',
      text: translate('recall_proof_match_line', [detail])
    })
  }

  // 4b. 类型未确认差异（V5 有界未知层：matchedFields 含 type_unconfirmed；不挂 Fits this type）
  if (matchedSet.has('type_unconfirmed')) {
    const detail = translate('recall_proof_type_unconfirmed_diff')
    diffLines.push({
      dimension: 'constraint',
      text: translate('recall_proof_diff_line', [detail])
    })
  }

  // 5. 时间维对上 / 差异（仅当判定层透出相对时间比对时输出）
  // J5：time_soft_out_of_range 由判定层写入 matchedFields；解释层经 evidence.time.inRange=false
  // 走既有 recall_proof_time_diff 明示保存时间差（不新增术语 / 不映射 Search）
  if (match.evidence?.time) {
    const timeLines = buildTimeProofLines(match.evidence.time, nowMs, translate)
    if (timeLines.matchLine) {
      matchLines.push(timeLines.matchLine)
    }
    if (timeLines.diffLine) {
      diffLines.push(timeLines.diffLine)
    }
  }

  // 6. 附注 / 命题转述 / 摘要 / 标签 / 关键词对上
  const noteHits = fieldHits.note ?? []
  if (noteHits.length > 0 || matchedSet.has('note')) {
    const firstNoteToken = noteHits[0]?.term ?? null
    const dated = formatDatedNoteExplain({
      item: match.item,
      token: firstNoteToken,
      translate
    })
    if (dated) {
      matchLines.push({
        dimension: 'note',
        text: translate('recall_proof_match_line', [dated])
      })
    } else {
      const line = buildFieldContainsMatchLine('note', 'note', noteHits, translate)
      if (line) {
        matchLines.push(line)
      }
    }
  }

  const memoryNoteHits =
    fieldHits.memory_note && fieldHits.memory_note.length > 0
      ? fieldHits.memory_note
      : (match.noteProvenance?.matchedTerms ?? []).map<RecallFieldTermHit>(term => ({
          term,
          kind: 'exact'
        }))
  if (memoryNoteHits.length > 0 || matchedSet.has('memory_note')) {
    const line = buildFieldContainsMatchLine('note', 'memory_note', memoryNoteHits, translate)
    if (line) {
      matchLines.push(line)
    }
  }

  for (const extraField of ['summary', 'tags', 'keywords'] as const) {
    const hits = fieldHits[extraField] ?? []
    if (hits.length > 0 || matchedSet.has(extraField)) {
      const line = buildFieldContainsMatchLine('note', extraField, hits, translate)
      if (line) {
        matchLines.push(line)
      }
    }
  }

  // 7. 语义近邻（无字面对上行时，或显式命中 embedding 且尚无其他对上行时展示，避免噪音刷屏）
  if (matchedSet.has('embedding') && matchLines.length === 0) {
    const label = getRecallMatchFieldLabel('embedding', translate)
    if (label) {
      const detail = translate('explain_reason_field_related', [label])
      matchLines.push({
        dimension: 'semantic',
        text: translate('recall_proof_match_line', [detail])
      })
    }
  }

  // 8. 标题 / 正文客观词面缺失差异 + 显式 host 来源差异
  const gaps = match.evidence?.gaps
  if (gaps?.titleMissingTerms && gaps.titleMissingTerms.length > 0) {
    const termsText = formatPlainTermsList(gaps.titleMissingTerms, translate)
    if (termsText) {
      const detail = translate('recall_proof_title_missing', [termsText])
      diffLines.push({
        dimension: 'title',
        text: translate('recall_proof_diff_line', [detail])
      })
    }
  }
  // 红线：书签无正文维，即使外部误构造 gaps.bodyMissingTerms 也绝不渲染
  if (!isBookmark && gaps?.bodyMissingTerms && gaps.bodyMissingTerms.length > 0) {
    const termsText = formatPlainTermsList(gaps.bodyMissingTerms, translate)
    if (termsText) {
      const detail = translate('recall_proof_body_missing', [termsText])
      diffLines.push({
        dimension: 'body',
        text: translate('recall_proof_diff_line', [detail])
      })
    }
  }
  if (gaps?.sourceHostMismatch) {
    const { actualDomain, expectedHost } = gaps.sourceHostMismatch
    if (actualDomain.trim() && expectedHost.trim()) {
      const detail = translate('recall_proof_source_host_diff', [
        formatExplainInterpolationForDisplay(actualDomain.trim()),
        formatExplainInterpolationForDisplay(expectedHost.trim())
      ])
      diffLines.push({
        dimension: 'source',
        text: translate('recall_proof_diff_line', [detail])
      })
    }
  }

  const allLines = [...matchLines.map(line => line.text), ...diffLines.map(line => line.text)]
  const summaryLine = allLines.join(translate('explain_reason_joiner'))

  return {
    matchLines,
    diffLines,
    summaryLine
  }
}
