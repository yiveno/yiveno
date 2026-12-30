import type { TranslateFn } from '@/core/i18n/translate'
import type { RecallMatch } from '@/core/recall/recall-result'
import { getMemoryItemDisplay } from '@/core/recall/recall-result'
import {
  explainRecallMatch,
  getRecallMatchFieldShortLabel,
  truncateRecallExplainText
} from '@/core/recall/explain-recall-match'
import { buildRecallCardHighlightParts } from '@/core/recall/highlight-recall-text'
import { formatRecallSavedTime } from '@/core/recall/format-recall-saved-time'
import { getMemoryItemOpenHref } from '@/core/recall/memory-open-href'
import { getUILanguage } from '@/infrastructure/i18n/t'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

/** `toRecallMatchCard` 可选行为。 */
export interface RecallMatchCardOptions {
  includeSiblings?: boolean
  rank?: number
  /** detail 页绝对 URL（`chrome.runtime.getURL('detail.html')`）。 */
  detailPageUrl: string
}

/**
 * 将 RecallMatch 映射为结果卡展示模型（含可选折叠组与 TTE rank）。
 */
export function toRecallMatchCard(
  match: RecallMatch,
  resultClue: string,
  t: TranslateFn,
  options: RecallMatchCardOptions
): RecallCardModel {
  const display = getMemoryItemDisplay(match.item, t)
  const explanation = explainRecallMatch(
    {
      clue: resultClue,
      matchedFields: match.matchedFields,
      item: match.item,
      ...(match.noteProvenance
        ? {
            noteMatchedTerms: match.noteProvenance.matchedTerms,
            soleNoteCorroboration: match.noteProvenance.soleCorroboration
          }
        : {})
    },
    t
  )
  const highlights = buildRecallCardHighlightParts({
    clue: resultClue,
    matchedFields: match.matchedFields,
    item: match.item,
    title: display.title,
    subtitle: display.subtitle,
    ...(display.excerpt === undefined ? {} : { excerpt: display.excerpt }),
    ...(display.note === undefined ? {} : { note: display.note })
  })

  const duplicateTotalCount = match.duplicateGroup?.totalCount
  const duplicateLabel =
    duplicateTotalCount !== undefined && duplicateTotalCount >= 2
      ? match.item.type === 'bookmark'
        ? t('popup_duplicate_group_bookmark', String(duplicateTotalCount))
        : t('popup_duplicate_group_excerpt', String(duplicateTotalCount))
      : undefined

  // 行为合成卡：无真实保存时间；有最近访问则展示「最近访问」，否则隐藏该行
  const isBehaviorPreferenceCard = match.matchedFields.includes('behavior_preference')
  const behaviorLastVisitIso = match.item.clues.lastOpenedAt?.trim() || undefined
  const savedTimeIso = isBehaviorPreferenceCard ? behaviorLastVisitIso : match.item.createdAt
  const savedLabels = savedTimeIso
    ? formatRecallSavedTime(savedTimeIso, {
        t,
        locale: getUILanguage()
      })
    : null

  const siblings =
    options.includeSiblings !== false && match.duplicateGroup
      ? match.duplicateGroup.siblings.map(sibling =>
          toRecallMatchCard(sibling, resultClue, t, {
            detailPageUrl: options.detailPageUrl,
            includeSiblings: false
          })
        )
      : undefined

  const isManualSource =
    match.item.type === 'text_excerpt' &&
    !match.item.payload.sourceUrl?.trim() &&
    !match.item.payload.domain?.trim() &&
    !match.item.payload.sourceLabel?.trim()

  return {
    id: match.item.id,
    ownerId: match.item.ownerId,
    itemKind: match.item.type === 'bookmark' ? 'bookmark' : 'text_excerpt',
    title: display.title,
    subtitle: display.subtitle,
    url: getMemoryItemOpenHref(match.item, {
      detailPageUrl: options.detailPageUrl
    }),
    ...(match.item.type === 'text_excerpt' && match.item.payload.sourceUrl?.trim()
      ? { sourceUrl: match.item.payload.sourceUrl.trim() }
      : {}),
    ...(isManualSource ? { isManualSource: true } : {}),
    ...(isBehaviorPreferenceCard ? { isBehaviorSynthetic: true } : {}),
    typeLabel: display.typeLabel,
    ...(savedTimeIso ? { savedAtIso: savedTimeIso } : {}),
    reasonLine: explanation.reasonLine,
    reasonCodes: [...new Set(match.matchedFields)],
    ...(savedLabels
      ? {
          savedAtLabel: t(
            isBehaviorPreferenceCard ? 'recall_card_last_visited' : 'recall_card_saved',
            savedLabels.relative
          ),
          savedAtTitle: savedLabels.absolute
        }
      : {}),
    titleParts: highlights.titleParts,
    subtitleParts: highlights.subtitleParts,
    excerptParts: highlights.excerptParts,
    noteParts: highlights.noteParts,
    ...(display.excerpt === undefined ? {} : { excerpt: display.excerpt }),
    ...(display.note === undefined ? {} : { note: display.note }),
    ...(duplicateTotalCount !== undefined &&
    duplicateTotalCount >= 2 &&
    duplicateLabel !== undefined
      ? { duplicateTotalCount, duplicateLabel }
      : {}),
    ...(siblings && siblings.length > 0 ? { siblings } : {}),
    // Q1（已决策）：命题文本 1 行、≤200 字符，置于源摘录之下，前缀 memory_note 字段短标签。
    // sourceQuote 不另起行，走既有 evidence anchor。
    ...(match.noteProvenance
      ? {
          noteProvenanceLine: {
            label: getRecallMatchFieldShortLabel('memory_note', t) ?? '',
            text: truncateRecallExplainText(match.noteProvenance.propositionText, 200)
          }
        }
      : {}),
    ...(options.rank !== undefined ? { telemetryRank: options.rank } : {})
  }
}
