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
  HYBRID_CORROBORATED_DELIVERY_MIN_COSINE,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE,
  HYBRID_STRONG_SEMANTIC_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter-weights'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { ParsedRecallClue, RecallClueIntent } from '@/core/recall/parse-recall-clue-types'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { RECALL_RULES_CONTENT_RESIDUAL_NOISE } from '@/core/recall/parse-recall-clue-lexicon'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { isGenericTopicTerm } from '@/core/recall/recall-topic'
import { preservePlatformChannelTerms } from '@/core/recall/understand/ground-llm-parse-slots'

/**
 * 语义探库仅认 Worker 当前 embedding 模型。
 * 与 `embed-api-client.WORKER_EMBEDDING_MODEL` 同值；core 禁 import infrastructure，故本地对齐。
 */
const VAULT_PROBE_WORKER_EMBEDDING_MODEL = '@cf/baai/bge-m3'

/** 词面探库 / 语义探库：检查排序后的前几席（不只看首位）。 */
const VAULT_PROBE_TOP_K = 5

/** 词面是否含汉字（CJK 统一表意文字块）。 */
function termHasCjk(term: string): boolean {
  return /[\u3400-\u9fff]/.test(term)
}

/** 合并多路词面，按归一化去重，保留首次出现的原始表面。 */
function mergeUniqueTerms(...lists: Array<readonly string[] | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of lists) {
    if (!list) {
      continue
    }
    for (const term of list) {
      const normalized = normalizeRecallText(term)
      if (!normalized || seen.has(normalized)) {
        continue
      }
      seen.add(normalized)
      out.push(term)
    }
  }
  return out
}

export type BypassNonRecallForVaultHitInput = {
  /** 理解层 intent（仅 question 触发探库）。 */
  intent: RecallClueIntent | null | undefined
  /** 原始线索（trim 后）。 */
  clue: string
  /** 本机有效条目（探库用）。 */
  items: readonly MemoryItem[]
  /**
   * 理解层已填 contentTerms（question 留槽）；与规则解析 + 打捞词合并。
   * 不传则仅用 parseRecallClue + 打捞。
   */
  parsedContentTerms?: readonly string[]
  /**
   * 理解层已填 bridgeTerms（question 留桥）；与规则路径 bridge 合并，不得恒空丢弃。
   */
  parsedBridgeTerms?: readonly string[]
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
 * - Top5 任一项关键词分 ≥ Top Pick 门槛且过强佐证
 */
/** how-to / 疑问线索：词面未过强词面门槛时可走语义探库（纠错十六 Gate A+）。 */
export function clueEligibleForVaultSemanticProbe(clue: string): boolean {
  const trimmed = clue.trim()
  if (!trimmed) {
    return false
  }
  return /怎么|如何|怎样|咋|如何才能/u.test(trimmed) || /\bhow\s+to\b/i.test(trimmed)
}

/**
 * 语义探库豁免：Worker 同模型 embedding 的候选池中，
 * 任一项 cos≥0.60，或 cos≥0.45 且过强佐证（可借助 strongSemanticItemIds）。
 *
 * 候选池 = 语义 TopK ∪（词面 TopK 合格 id 且已有同模 cos）——
 * 避免单桥目标落在语义第 6+ 时被纯语义 Top5 误杀。
 */
export function shouldBypassNonRecallGateForVaultSemanticProbe(input: {
  queryVector: readonly number[]
  items: readonly MemoryItem[]
  minSimilarity?: number
  contentTerms?: readonly string[]
  bridgeTerms?: readonly string[]
  /**
   * 强语义条目 id（通常 cos≥ {@link HYBRID_STRONG_SEMANTIC_MIN_COSINE}）。
   * 探库时尚无完整表时可省略；省略时由本函数按同次 cos 现算。
   */
  strongSemanticItemIds?: ReadonlySet<string>
  /**
   * 词面探库 TopK 且 score≥Top Pick 的候选 id。
   * 与语义 TopK 去重并集后进门槛检查；无同模 cos 的 id 忽略。
   */
  lexicalCandidateIds?: ReadonlySet<string>
}): boolean {
  const pureMin = input.minSimilarity ?? HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
  const contentTerms = input.contentTerms ?? []
  const bridgeTerms = input.bridgeTerms ?? []

  const scored: { item: MemoryItem; cos: number }[] = []
  const cosById = new Map<string, number>()
  const itemsById = new Map<string, MemoryItem>()
  const derivedStrong = new Set<string>()
  for (const item of input.items) {
    const embedding = item.clues.embedding
    if (!embedding?.length) {
      continue
    }
    if (item.clues.embeddingModel !== VAULT_PROBE_WORKER_EMBEDDING_MODEL) {
      continue
    }
    const cos = cosineSimilarity(input.queryVector, embedding)
    scored.push({ item, cos })
    cosById.set(item.id, cos)
    itemsById.set(item.id, item)
    if (cos >= HYBRID_STRONG_SEMANTIC_MIN_COSINE) {
      derivedStrong.add(item.id)
    }
  }
  if (scored.length === 0) {
    return false
  }
  scored.sort((left, right) => right.cos - left.cos)
  const semanticTopK = scored.slice(0, VAULT_PROBE_TOP_K)
  const probePoolById = new Map<string, { item: MemoryItem; cos: number }>()
  for (const row of semanticTopK) {
    probePoolById.set(row.item.id, row)
  }
  if (input.lexicalCandidateIds) {
    for (const id of input.lexicalCandidateIds) {
      if (probePoolById.has(id) || !cosById.has(id)) {
        continue
      }
      const item = itemsById.get(id)
      const cos = cosById.get(id)
      if (!item || cos === undefined) {
        continue
      }
      probePoolById.set(id, { item, cos })
    }
  }
  const probePool = [...probePoolById.values()]
  const strongSemanticItemIds = input.strongSemanticItemIds ?? derivedStrong
  const dfPack = buildContentTermDocumentFrequency(input.items, contentTerms, bridgeTerms)

  for (const { item, cos } of probePool) {
    if (cos >= pureMin) {
      return true
    }
    if (cos < HYBRID_CORROBORATED_DELIVERY_MIN_COSINE) {
      continue
    }
    if (contentTerms.length === 0 && bridgeTerms.length === 0) {
      continue
    }
    if (
      itemHasStrongDeliveryCorroboration(item, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        ...(strongSemanticItemIds.size > 0 ? { strongSemanticItemIds } : {})
      })
    ) {
      return true
    }
  }
  return false
}

/** 词面探库结果：是否豁免 + TopK 合格候选 id（供语义探库并集复用）。 */
export type VaultLexicalProbeResult = {
  bypass: boolean
  /** filterKeywordMatchesBeforeCollapse 后前 TopK 且 score≥Top Pick 的条目 id。 */
  lexicalCandidateIds: ReadonlySet<string>
}

/**
 * 词面探库：用 content∪bridge（含理解层透传）计分；
 * 同时导出 TopK 合格候选 id，避免语义探库再跑一遍词面。
 */
export function probeVaultLexicalHitForNonRecallBypass(
  input: BypassNonRecallForVaultHitInput
): VaultLexicalProbeResult {
  const empty: VaultLexicalProbeResult = { bypass: false, lexicalCandidateIds: new Set() }
  if (input.intent !== 'question') {
    return empty
  }
  const clue = input.clue.trim()
  if (!clue || input.items.length === 0) {
    return empty
  }
  const parsed = parseRecallClue(clue)
  const salvaged = [
    ...salvageLatinEntityTokensFromClue(clue),
    ...salvageCjkContentTokensFromClue(clue)
  ]
  const contentTerms = mergeUniqueTerms(parsed.contentTerms, input.parsedContentTerms, salvaged)
  // 规则路径可有 bridge；理解层 question 留桥不得再恒空丢弃
  const bridgeTerms = mergeUniqueTerms(parsed.bridgeTerms, input.parsedBridgeTerms)
  const retrievalTerms = [
    ...new Set(
      [...contentTerms, ...bridgeTerms].map(term => normalizeRecallText(term)).filter(Boolean)
    )
  ]
  if (retrievalTerms.length === 0) {
    return empty
  }
  const matches = filterKeywordMatchesBeforeCollapse([...input.items], retrievalTerms.join(' '))
  const topK = matches.slice(0, VAULT_PROBE_TOP_K)
  const lexicalCandidateIds = new Set<string>()
  for (const match of topK) {
    if (match.score >= RECALL_TOP_PICK_MIN_SCORE) {
      lexicalCandidateIds.add(match.item.id)
    }
  }
  if (topK.length === 0) {
    return { bypass: false, lexicalCandidateIds }
  }
  const dfPack = buildContentTermDocumentFrequency(input.items, contentTerms, bridgeTerms)
  for (const match of topK) {
    if (match.score < RECALL_TOP_PICK_MIN_SCORE) {
      continue
    }
    if (
      itemHasStrongDeliveryCorroboration(match.item, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ) {
      return { bypass: true, lexicalCandidateIds }
    }
  }
  return { bypass: false, lexicalCandidateIds }
}

/**
 * 词面探库豁免：用 content∪bridge（含理解层透传）计分，
 * Top5 任一项过 Top Pick 门槛且过强佐证。
 */
export function shouldBypassNonRecallGateForVaultHit(
  input: BypassNonRecallForVaultHitInput
): boolean {
  return probeVaultLexicalHitForNonRecallBypass(input).bypass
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
