/**
 * Gate A+ 本地兜底：云端把 how-to 判成 world question 时，
 * 若库内已有强词面命中，仍走检索，不给纯问答答复。
 *
 * 豁免后若模型按非召回约定掏空 content/bridge，会掉进 H-topic `missing_topic`
 * （「我还不知道你要找什么」无卡）。此处确定性打捞线索里的拉丁实体词
 * 与规则路径中文内容词补回主题锚（不新造内容别名灰名单）。
 */
import { filterKeywordMatchesBeforeCollapse } from '@/core/recall/build-recall-result'
import {
  buildContentTermDocumentFrequency,
  itemHasStrongDeliveryCorroboration,
  retrievalContentTerms
} from '@/core/recall/content-term-corroboration'
import {
  cosineSimilarity,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter-weights'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { ParsedRecallClue, RecallClueIntent } from '@/core/recall/parse-recall-clue-types'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { RECALL_RULES_CONTENT_RESIDUAL_NOISE } from '@/core/recall/parse-recall-clue-lexicon'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { isGenericTopicTerm } from '@/core/recall/recall-topic'
import { preservePlatformChannelTerms } from '@/core/recall/understand/ground-llm-parse-slots'

/** 词面是否含汉字（CJK 统一表意文字块）。 */
function termHasCjk(term: string): boolean {
  return /[\u3400-\u9fff]/.test(term)
}

export type BypassNonRecallForVaultHitInput = {
  /** 理解层 intent（仅 question 触发探库）。 */
  intent: RecallClueIntent | null | undefined
  /** 原始线索（trim 后）。 */
  clue: string
  /** 本机有效条目（探库用）。 */
  items: readonly MemoryItem[]
}

/**
 * how-to / 问句虚词：打捞时剔除，避免把 how/to 当主题锚。
 * 不含 status / notifications / set 等可对齐标题的实词。
 */
const LATIN_QUESTION_FUNCTION_WORDS = new Set(
  [
    'how',
    'to',
    'a',
    'an',
    'the',
    'and',
    'or',
    'of',
    'in',
    'on',
    'for',
    'with',
    'is',
    'are',
    'was',
    'were',
    'do',
    'does',
    'did',
    'can',
    'could',
    'should',
    'would',
    'what',
    'who',
    'why',
    'when',
    'where',
    'which',
    'my',
    'me',
    'you',
    'your',
    'i',
    'we',
    'our',
    'it',
    'its',
    'this',
    'that',
    'these',
    'those',
    'please'
  ].map(term => normalizeRecallText(term))
)

const RULES_RESIDUAL_NOISE = new Set(
  RECALL_RULES_CONTENT_RESIDUAL_NOISE.map(term => normalizeRecallText(term)).filter(Boolean)
)

/**
 * 是否因库内强词面命中而豁免非召回短路。
 * - 仅 intent=question（how-to / 事实问被误路由时）
 * - Top1 关键词分 ≥ Top Pick 门槛
 */
/** how-to / 疑问线索：词面未过强词面门槛时可走语义探库（纠错十六 Gate A+）。 */
export function clueEligibleForVaultSemanticProbe(clue: string): boolean {
  const trimmed = clue.trim()
  if (!trimmed) {
    return false
  }
  return /怎么|如何|怎样|咋|如何才能/u.test(trimmed) || /\bhow\s+to\b/i.test(trimmed)
}

/** 库内条目 embedding 对 query 向量的最高 cos（只读；不发 embed）。 */
export function maxVaultSemanticProbeCosine(
  queryVector: readonly number[],
  items: readonly MemoryItem[]
): number {
  let max = 0
  for (const item of items) {
    const embedding = item.clues.embedding
    if (!embedding?.length) {
      continue
    }
    const cos = cosineSimilarity(queryVector, embedding)
    if (cos > max) {
      max = cos
    }
  }
  return max
}

/**
 * 语义探库豁免：最高 cos≥0.60，或 Top1 过强佐证（纠错十九 · S5）。
 */
export function shouldBypassNonRecallGateForVaultSemanticProbe(input: {
  queryVector: readonly number[]
  items: readonly MemoryItem[]
  minSimilarity?: number
  contentTerms?: readonly string[]
  bridgeTerms?: readonly string[]
}): boolean {
  const min = input.minSimilarity ?? HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
  let bestItem: MemoryItem | null = null
  let bestCos = 0
  for (const item of input.items) {
    const embedding = item.clues.embedding
    if (!embedding?.length) {
      continue
    }
    const cos = cosineSimilarity(input.queryVector, embedding)
    if (cos > bestCos) {
      bestCos = cos
      bestItem = item
    }
  }
  if (bestCos >= min) {
    return true
  }
  if (!bestItem) {
    return false
  }
  const contentTerms = input.contentTerms ?? []
  const bridgeTerms = input.bridgeTerms ?? []
  if (contentTerms.length === 0 && bridgeTerms.length === 0) {
    return false
  }
  const dfPack = buildContentTermDocumentFrequency(input.items, contentTerms, bridgeTerms)
  return itemHasStrongDeliveryCorroboration(bestItem, contentTerms, undefined, {
    bridgeTerms,
    termDocumentFrequency: dfPack.termDocumentFrequency,
    corpusDocumentCount: dfPack.corpusDocumentCount
  })
}

/**
 * 词面探库豁免：用 content∪bridge 计分，且 Top1 过强佐证（纠错十九 · S5）。
 */
export function shouldBypassNonRecallGateForVaultHit(
  input: BypassNonRecallForVaultHitInput
): boolean {
  if (input.intent !== 'question') {
    return false
  }
  const clue = input.clue.trim()
  if (!clue || input.items.length === 0) {
    return false
  }
  const parsed = parseRecallClue(clue)
  const salvaged = [
    ...salvageLatinEntityTokensFromClue(clue),
    ...salvageCjkContentTokensFromClue(clue)
  ]
  const contentSeen = new Set(
    parsed.contentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const contentTerms = [...parsed.contentTerms]
  for (const token of salvaged) {
    if (!contentSeen.has(token)) {
      contentSeen.add(token)
      contentTerms.push(token)
    }
  }
  const bridgeTerms = parsed.bridgeTerms ?? []
  const retrievalTerms = [
    ...new Set(
      [...contentTerms, ...bridgeTerms].map(term => normalizeRecallText(term)).filter(Boolean)
    )
  ]
  if (retrievalTerms.length === 0) {
    return false
  }
  const matches = filterKeywordMatchesBeforeCollapse([...input.items], retrievalTerms.join(' '))
  const best = matches[0]
  if (!best || best.score < RECALL_TOP_PICK_MIN_SCORE) {
    return false
  }
  const dfPack = buildContentTermDocumentFrequency(input.items, contentTerms, bridgeTerms)
  return itemHasStrongDeliveryCorroboration(best.item, contentTerms, undefined, {
    bridgeTerms,
    termDocumentFrequency: dfPack.termDocumentFrequency,
    corpusDocumentCount: dfPack.corpusDocumentCount
  })
}

/**
 * 从线索打捞拉丁实体词（品牌/产品名等），供 Gate A+ 豁免后补主题锚。
 * 中文内容块由 {@link salvageCjkContentTokensFromClue} 承接（可对齐中文标题）。
 */
export function salvageLatinEntityTokensFromClue(clue: string): string[] {
  const raw = clue.trim()
  if (!raw) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const match of raw.matchAll(/[A-Za-z][A-Za-z0-9_-]{1,31}/g)) {
    const normalized = normalizeRecallText(match[0] ?? '')
    if (!normalized || normalized.length < 2) {
      continue
    }
    if (LATIN_QUESTION_FUNCTION_WORDS.has(normalized)) {
      continue
    }
    if (RULES_RESIDUAL_NOISE.has(normalized) || isGenericTopicTerm(normalized)) {
      continue
    }
    if (seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

/**
 * 从线索打捞规则路径中文内容词，供 Gate A+ 豁免后补主题锚。
 * 复用 `parseRecallClue` 的 filler/噪声剥离 + 泛词门，不新造内容别名表。
 * 真 vague（「那个东西」「帮我找找」）剥净后无非泛词 → 空。
 */
export function salvageCjkContentTokensFromClue(clue: string): string[] {
  const raw = clue.trim()
  if (!raw) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const term of parseRecallClue(raw).contentTerms) {
    const normalized = normalizeRecallText(term)
    if (!normalized || !termHasCjk(normalized)) {
      continue
    }
    if (RULES_RESIDUAL_NOISE.has(normalized) || isGenericTopicTerm(normalized)) {
      continue
    }
    if (seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

export type VaultHitBypassParsedPatch = {
  /** 清掉 intent / assistantReply 后的 parsed（可含打捞补词）。 */
  parsed: ParsedRecallClue
  /** 是否新并入了打捞/平台词（观测用；不记原文）。 */
  topicTermsSalvaged: boolean
  /** 打捞后检索词面数（content∪bridge；不记词面本身）。 */
  retrievalTermCount: number
}

/**
 * Gate A+ 库内命中豁免：清非召回槽，并把线索拉丁实体词 / 中文内容词并入 contentTerms。
 * 模型按 question 约定掏空槽位时，仍保住主题锚，避免掉进 missing_topic 吞卡。
 */
export function applyVaultHitNonRecallBypassToParsed(
  clue: string,
  parsed: ParsedRecallClue
): VaultHitBypassParsedPatch {
  const { intent: _intent, assistantReply: _reply, ...recallParsed } = parsed
  void _intent
  void _reply

  const beforeCount = retrievalContentTerms(recallParsed).length
  const salvagedTokens = [
    ...salvageLatinEntityTokensFromClue(clue),
    ...salvageCjkContentTokensFromClue(clue)
  ]
  const withPlatform = preservePlatformChannelTerms(clue, [...recallParsed.contentTerms])
  const seen = new Set(withPlatform.map(term => normalizeRecallText(term)).filter(Boolean))
  const merged = [...withPlatform]
  let added = false
  for (const token of salvagedTokens) {
    if (seen.has(token)) {
      continue
    }
    seen.add(token)
    merged.push(token)
    added = true
  }
  // 平台表面相对原 contentTerms 亦算打捞
  if (withPlatform.length > recallParsed.contentTerms.length) {
    added = true
  }

  const next: ParsedRecallClue = {
    ...recallParsed,
    contentTerms: merged
  }
  const afterCount = retrievalContentTerms(next).length
  return {
    parsed: next,
    topicTermsSalvaged: added || (beforeCount === 0 && afterCount > 0),
    retrievalTermCount: afterCount
  }
}
