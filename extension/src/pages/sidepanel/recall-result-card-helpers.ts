/**
 * Side Panel 结果卡派生：可见截取、Framing/回声文案、match→卡映射。
 * 从 SidePanel.vue 机械抽出的纯辅助；行为与原文一致。
 */

import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { renderRecallFraming, renderRecallFramingCounts } from '@/core/recall/render-recall-framing'
import type { RecallFramingFacts } from '@/core/recall/recall-framing-facts'
import {
  formatRecallExcludedEchoChips,
  formatRecallUnderstandingEchoChips,
  recallUnderstandingEchoSourceFromParsed,
  type RecallExcludedEchoChip,
  type RecallUnderstandingEchoChip
} from '@/core/recall/format-recall-understanding-echo'
import { formatRecallVisibleProgressBasis } from '@/core/recall/format-recall-visible-progress-basis'
import {
  selectBasisKindsForResultCopy,
  selectRecallVisibleProgressBasisKinds
} from '@/core/recall/visible-progress-basis'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { t } from '@/infrastructure/i18n/t'
import { type RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'
import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import { toRecallMatchCard } from '@/pages/sidepanel/recall-match-card'

/** 助手轮次当前可见的候选卡（Show more 截取）。 */
export function visibleCandidateCards(turn: AssistantTurn): RecallCardModel[] {
  const cards = turn.candidateCards ?? []
  const limit = turn.visibleCount ?? cards.length
  return cards.slice(0, Math.max(0, limit))
}

/** 排序短名单回复文案：报总数 N，并标明当前展示区间。 */
export function formatRankedReplyText(
  total: number,
  visible: number,
  outcome?: 'top_pick' | 'need_a_clue'
): string {
  if (total <= 0) {
    return t('popup_reply_confident')
  }
  const shown = Math.min(visible, total)
  const weak = outcome === 'need_a_clue'
  if (shown >= total) {
    return t(weak ? 'popup_reply_ranked_weak_all' : 'popup_reply_ranked_all', [String(total)])
  }
  return t(weak ? 'popup_reply_ranked_weak_partial' : 'popup_reply_ranked_partial', [
    String(total),
    '1',
    String(shown)
  ])
}

/** 有真实槽位时生成理解回声芯片；无则 undefined。 */
export function resolveUnderstandingEchoChips(
  parsed: ParsedRecallClue | undefined
): RecallUnderstandingEchoChip[] | undefined {
  const source = recallUnderstandingEchoSourceFromParsed(parsed)
  if (!source) {
    return undefined
  }
  const chips = formatRecallUnderstandingEchoChips(source, t)
  return chips.length > 0 ? chips : undefined
}

/** 有排除槽时生成已排除芯片；无则 undefined（调用方不挂载空行）。 */
export function resolveExcludedEchoChips(
  parsed: ParsedRecallClue | undefined
): RecallExcludedEchoChip[] | undefined {
  if (!parsed) {
    return undefined
  }
  const chips = formatRecallExcludedEchoChips(parsed.excludeContentTerms, t)
  return chips.length > 0 ? chips : undefined
}

/**
 * 有卡 omitCounts 时去掉后端拼在 LLM 正文末尾的 P6，避免与卡前计数重复。
 * 匹配失败则原样返回（不臆造截断）。
 */
function stripTrailingFramingCounts(
  text: string,
  facts: RecallFramingFacts,
  total: number,
  visibleCount: number
): string {
  if (facts.kind !== 'candidates') {
    return text
  }
  const candidates = [
    renderRecallFramingCounts(facts, t),
    renderRecallFramingCounts(
      {
        ...facts,
        counts: { total, shown: Math.min(visibleCount, total) }
      },
      t
    )
  ]
  for (const part of candidates) {
    const trimmed = part.trim()
    if (!trimmed) {
      continue
    }
    if (text.endsWith(trimmed)) {
      return text.slice(0, text.length - trimmed.length).trimEnd()
    }
  }
  return text
}

/** 列表级 Framing 文案；有理解回声时省略 P1 / 「主要依据」；有卡时省略 P6（卡前计数承接）。 */
export function resolveListReplyText(
  result: RecallResult,
  total: number,
  visibleCount: number,
  fallback: string,
  options: { omitUnderstood?: boolean; omitCounts?: boolean } = {}
): { text: string; recallFramingFacts?: RecallFramingFacts } {
  const omitUnderstood = options.omitUnderstood === true
  const omitCounts = options.omitCounts === true
  const facts = result.recallFraming?.facts
  // 行为路径：attachBehaviorPreferenceFraming 恒挂 facts，但 .text 才是点名 top1+次数的基线/抛光结果。
  // 有行为元数据且 .text 非空时优先用 .text，勿从 facts 重渲通用 P2+P4（与回声芯片不重复，omitUnderstood 仍可展示）。
  const behaviorFramingText =
    result.behaviorPreference && result.recallFraming?.text.trim()
      ? result.recallFraming.text.trim()
      : ''
  // 在线 LLM 润色：source=llm 的正文优先；规则模板仅无 LLM 正文时降级（勿用 facts 静默盖掉）。
  const rawLlmFramingText =
    result.recallFraming?.source === 'llm' && result.recallFraming.text.trim()
      ? result.recallFraming.text.trim()
      : ''
  const llmFramingText =
    rawLlmFramingText && omitCounts && facts
      ? stripTrailingFramingCounts(rawLlmFramingText, facts, total, visibleCount)
      : rawLlmFramingText
  // 裁决已拼诚实句的 framing.text：优先保留，勿被 facts 重渲盖掉（纠错十九 · S4）
  const adjudicateFramingText =
    result.rerankStatus === 'llm_adjudicate_ok' &&
    result.recallFraming?.text.trim() &&
    (Boolean(result.adjudicationEvidenceReason?.trim()) || result.outcome === 'need_a_clue')
      ? omitCounts && facts
        ? stripTrailingFramingCounts(result.recallFraming.text.trim(), facts, total, visibleCount)
        : result.recallFraming.text.trim()
      : ''

  let text: string
  if (behaviorFramingText) {
    text = behaviorFramingText
  } else if (llmFramingText) {
    text = llmFramingText
  } else if (adjudicateFramingText) {
    text = adjudicateFramingText
  } else if (facts) {
    text = renderFramingWithShownCount(facts, total, visibleCount, {
      omitUnderstood,
      omitCounts
    })
  } else if (result.recallFraming?.text.trim() && !omitUnderstood) {
    text = result.recallFraming.text
  } else if (omitCounts) {
    // 无 facts 且卡前已报计数：勿再塞纯计数 fallback
    text = ''
  } else {
    text = fallback
  }

  // 有 Heard as：仅保留回声未覆盖的 source；无回声：完整 Mainly based on
  {
    const framingForBasis = facts ?? result.recallFraming?.facts
    const basisKinds = selectBasisKindsForResultCopy(
      selectRecallVisibleProgressBasisKinds({
        ...(result.parsed !== undefined ? { parsed: result.parsed } : {}),
        ...(framingForBasis !== undefined ? { framingFacts: framingForBasis } : {})
      }),
      { omitEchoOverlap: omitUnderstood }
    )
    const basis = formatRecallVisibleProgressBasis(basisKinds, t)
    if (basis) {
      text = `${text} ${basis}`
    }
  }

  if (facts) {
    return { text, recallFramingFacts: facts }
  }
  if (result.recallFraming?.facts) {
    return { text, recallFramingFacts: result.recallFraming.facts }
  }
  return { text }
}

export function renderFramingWithShownCount(
  facts: RecallFramingFacts,
  total: number,
  shown: number,
  options: { omitUnderstood?: boolean; omitCounts?: boolean } = {}
): string {
  if (facts.kind !== 'candidates') {
    return renderRecallFraming(facts, t, options)
  }
  return renderRecallFraming(
    {
      ...facts,
      counts: { total, shown: Math.min(shown, total) }
    },
    t,
    options
  )
}

/** Match → 结果卡模型（`url`=详情页主激活；`sourceUrl`=原文三出口）。 */
export function toMatchCard(
  match: RecallMatch,
  resultClue: string,
  options: { includeSiblings?: boolean; rank?: number } = {},
  detailPageUrl: string = chrome.runtime.getURL('detail.html')
): RecallCardModel {
  return toRecallMatchCard(match, resultClue, t, {
    ...options,
    detailPageUrl
  })
}
