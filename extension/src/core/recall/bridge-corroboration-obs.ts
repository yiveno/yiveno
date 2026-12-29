/**
 * bridge / content 佐证可观测快照（纯函数 · 零交付行为变更）。
 * DEV 本机可读词集；telemetry 只取聚合计数。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  countItemContentTermCorroboration,
  type ContentTermCorroborationOptions
} from '@/core/recall/content-term-corroboration'
import {
  diagnoseDeliveryCorroboration,
  type DeliveryCorroborationGateOutcome
} from '@/core/recall/diagnose-delivery-corroboration'
import type { RecallClueIntent } from '@/core/recall/parse-recall-clue-types'
import { HYBRID_MIN_COSINE_SIMILARITY } from '@/core/recall/hybrid-fusion'
import type { NoteMatchSet } from '@/core/recall/note-match'
import type { RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/**
 * Hybrid 早退 / 降级原因（闭集 · DEV 判定面）。
 * soft_pool_empty ≠ pool_empty：前者上游 keyword/semantic 池至少一侧非空，经 soft/排除后空。
 */
export type HybridRecallAbortReason =
  | 'no_token' // 无登录态
  | 'no_embedded' // 扫描集无 embedding
  | 'query_embed_null' // query embed 为空（离线/熔断/失败/空向量）
  | 'pool_empty' // 语义+关键词池双空（含整池 cos 低于门槛）
  | 'soft_pool_empty' // soft 排序池空（上游池非空）
  | 'delivery_hard_empty' // 交付硬滤后空邻域（枚举新增）
  | 'type_hard_gate_empty' // 类型硬门空集诚实弃答（枚举新增）
  | 'unknown' // 防御兜底；正常路径不得触发（须有测证明）

/**
 * query_embed_null 细分（熔断静默拒绝归此类并标注）。
 * I1：offline / no_token / circuit_open / empty_vector / embed_error 须互不掩盖；
 * request_null 仅留给真正无法归因的未知形态。
 */
export type HybridQueryEmbedNullDetail =
  | 'offline' // 浏览器离线
  | 'no_token' // embed 请求面无 Bearer
  | 'circuit_open' // embed 熔断 gate 静默拒绝
  | 'empty_vector' // Worker/缓存返回空向量
  | 'embed_error' // embed 抛错
  | 'ai_off' // 用户关闭 AI 功能
  | 'request_null' // 无法归因的未知空（不得吞已知故障段）

/** queryEmbedDetail 闭集（解析 / 校验用）。 */
export const HYBRID_QUERY_EMBED_NULL_DETAILS: ReadonlySet<HybridQueryEmbedNullDetail> = new Set([
  'offline',
  'no_token',
  'circuit_open',
  'empty_vector',
  'embed_error',
  'ai_off',
  'request_null'
])

/**
 * embed_error 可判别子信息（聚合枚举；禁止用户线索原文）。
 * 至少填 failureKind / status / code / cause 之一。
 */
export type HybridQueryEmbedErrorInfo = {
  failureKind?: string
  status?: number
  code?: string
  cause?: string
}

/**
 * 单轮 query embed 尝试结果（成功向量或带 detail 的失败）。
 * 缓存须存本对象，不得把已知故障折叠成裸 null。
 */
export type QueryEmbeddingAttemptResult =
  | { ok: true; vector: number[] }
  | {
      ok: false
      detail: HybridQueryEmbedNullDetail
      embedError?: HybridQueryEmbedErrorInfo
    }

/** 闭集校验用（含 unknown 防御项）。 */
export const HYBRID_RECALL_ABORT_REASONS: ReadonlySet<HybridRecallAbortReason> = new Set([
  'no_token',
  'no_embedded',
  'query_embed_null',
  'pool_empty',
  'soft_pool_empty',
  'delivery_hard_empty',
  'type_hard_gate_empty',
  'unknown'
])

/** DEV：全池 cos 分布摘要（pool_empty 必带）。 */
export type BridgeCorroborationSemanticCosSummary = {
  maxCosine: number
  /** cos ≥ minSimilarity 的条数 */
  aboveMinCount: number
  /** 已算 cos 的 embedding 池大小 */
  embeddedPoolSize: number
  minSimilarity: number
}

/** 候选交付路径（DEV / 聚合枚举；禁止含 clue）。 */
export type BridgeCorroborationDeliveryPath =
  | 'corroborated' // 过词面佐证门后交付
  | 'pure-semantic' // 零字面纯语义出口交付
  | 'none' // 未进入交付邻域

/** 单条候选佐证摘要（本机可读；标题仅 DEV）。 */
export type BridgeCorroborationCandidateObs = {
  /** DEV 本机定位用标题；不得进 telemetry */
  title: string
  contentHitCount: number
  bridgeHitCount: number
  strongSemantic: boolean
  corroborated: boolean
  deliveryPath: BridgeCorroborationDeliveryPath
  /** 余弦数值；未知为 null */
  cosine: number | null
  /** DEV：综合交付门分支名（真实序） */
  gateOutcome?: DeliveryCorroborationGateOutcome
  /** DEV：强佐证分支（独立） */
  strongGateOutcome?: DeliveryCorroborationGateOutcome
  /** DEV：低 cos 豁免分支；未知/不低于门槛为 null */
  lowCosGateOutcome?: DeliveryCorroborationGateOutcome | null
}

/**
 * 候选池按来源 × 条目类型的聚合计数（DEV Probe；无用户内容）。
 * keyword=倒排；semantic=语义扫描；other=其它现有来源。
 */
export type BridgeCorroborationPoolSourceCounts = {
  keywordBookmarkCount: number
  keywordExcerptCount: number
  semanticBookmarkCount: number
  semanticExcerptCount: number
  otherBookmarkCount: number
  otherExcerptCount: number
}

/** DEV：候选 items 来源（listForKeywordRecall；未知=旧记录/旁路未传）。 */
export type BridgeCorroborationItemsSource = 'inverted' | 'scan' | 'unknown'

/** DEV：语义 cos 全表单行（仅带 embedding 且已算出 cos 的条目）。 */
export type BridgeCorroborationSemanticCosRow = {
  title: string
  cosine: number
  /** 是否进入语义近邻池（semanticNeighbors / semanticScored） */
  inSemanticPool: boolean
}

/** DEV：语义 cos 全表（按 cos 降序；上限截断）。 */
export type BridgeCorroborationSemanticCosTable = {
  rows: BridgeCorroborationSemanticCosRow[]
  /** 超出上限未展示条数 */
  truncated: number
}

/** DEV：listForKeywordRecall 返回的 items 盘点（含书签标题清单）。 */
export type BridgeCorroborationItemsInventory = {
  itemsSource: BridgeCorroborationItemsSource
  itemsTotal: number
  itemsBookmarkCount: number
  itemsExcerptCount: number
  /** 书签标题样例（上限见 {@link BRIDGE_CORROBORATION_BOOKMARK_TITLE_LIMIT}） */
  itemsBookmarkTitles: string[]
  /** 超出标题清单上限的书签数 */
  itemsBookmarkTitlesTruncated: number
}

/** 书签标题清单上限（DEV Probe）。 */
export const BRIDGE_CORROBORATION_BOOKMARK_TITLE_LIMIT = 80

/** 语义 cos 全表上限（DEV Probe）。 */
export const BRIDGE_CORROBORATION_SEMANTIC_COS_TABLE_LIMIT = 100

/** 最近一次 Recall 佐证观测快照（禁止含 clue / URL / note / 账号）。 */
export type BridgeCorroborationObsSnapshot = {
  contentTerms: string[]
  bridgeTerms: string[]
  candidates: BridgeCorroborationCandidateObs[]
  /** DEV：入池来源计数（可选；生产路径不写） */
  poolSourceCounts?: BridgeCorroborationPoolSourceCounts
  /** DEV：候选 items 来源 */
  itemsSource?: BridgeCorroborationItemsSource
  itemsTotal?: number
  itemsBookmarkCount?: number
  itemsExcerptCount?: number
  itemsBookmarkTitles?: string[]
  itemsBookmarkTitlesTruncated?: number
  /** DEV：带 embedding 条目的 cos 全表（无 embedding 不出现即证据） */
  semanticCosTable?: BridgeCorroborationSemanticCosTable
  /** DEV：Hybrid 早退/降级原因；成功交付路径不写 */
  hybridAbortReason?: HybridRecallAbortReason
  /** DEV：query_embed_null 细分 */
  queryEmbedDetail?: HybridQueryEmbedNullDetail
  /** DEV：embed_error 子信息（status/code/cause/failureKind） */
  queryEmbedError?: HybridQueryEmbedErrorInfo
  /** DEV：全池 cos 分布摘要 */
  semanticCosSummary?: BridgeCorroborationSemanticCosSummary
  /** DEV 死因（纠错十六） */
  rawIntent?: RecallClueIntent | null
  resolvedIntent?: RecallClueIntent | null
  gateA?: string | null
  typeAnchor?: RecallObjectType
  clueEmbeddingText?: string
  nDoc?: number
  distinctiveTotalCount?: number
  absentDistinctiveCount?: number
  allDistinctiveAbsent?: boolean
  minContentHits?: number
  a0Outcome?: string
  saneOutcome?: string
  adjudicateOutcome?: string
  finalOutcome?: string
}

/** telemetry 聚合计数（白名单字段；无词集原文）。 */
export type BridgeCorroborationAggregateCounts = {
  bridgeTermCount: number
  sameLanguageBridgeCount: number
  contentHitZeroCount: number
  contentHitPositiveCount: number
  bridgeHitZeroCount: number
  bridgeHitOneCount: number
  bridgeHitTwoPlusCount: number
  corroboratedDeliveryCount: number
  pureSemanticDeliveryCount: number
  strongCount: number
  candidateCount: number
}

const CJK_CHAR = /[\u3400-\u9fff]/

/** 词面是否含汉字（同文种锚粗检）。 */
export function termHasCjk(term: string): boolean {
  return CJK_CHAR.test(term)
}

/**
 * 与 contentTerms 主文种一致的 bridge 词数。
 * content 含 CJK → 计 CJK bridge；否则计非 CJK bridge。
 */
export function countSameLanguageBridgeTerms(
  contentTerms: readonly string[],
  bridgeTerms: readonly string[]
): number {
  const contentHasCjk = contentTerms.some(termHasCjk)
  if (contentHasCjk) {
    return bridgeTerms.filter(termHasCjk).length
  }
  return bridgeTerms.filter(term => term.length > 0 && !termHasCjk(term)).length
}

/** 从 MemoryItem 取 DEV 本机标题（不进 telemetry）。 */
export function resolveBridgeCorroborationDevTitle(item: MemoryItem): string {
  const fromClues = item.clues.title?.trim()
  if (fromClues) {
    return fromClues
  }
  if (item.type === 'bookmark') {
    const title = item.payload.title.trim()
    if (title) {
      return title
    }
  } else {
    const pageTitle = item.payload.pageTitle.trim()
    if (pageTitle) {
      return pageTitle
    }
  }
  return item.id.slice(0, 12)
}

function collectDeliveredIds(result: RecallResult): Set<string> {
  const ids = new Set<string>()
  if (result.topPick) {
    ids.add(result.topPick.item.id)
  }
  for (const match of result.alsoPossible) {
    ids.add(match.item.id)
  }
  return ids
}

/** 按条目类型累加 bookmark / excerpt 计数。 */
function tallyPoolByItemType(matches: readonly RecallMatch[] | undefined): {
  bookmark: number
  excerpt: number
} {
  let bookmark = 0
  let excerpt = 0
  if (!matches) {
    return { bookmark, excerpt }
  }
  for (const match of matches) {
    if (match.item.type === 'bookmark') {
      bookmark += 1
    } else {
      excerpt += 1
    }
  }
  return { bookmark, excerpt }
}

/**
 * 候选池来源分项计数（只聚合；不含标题/URL/正文）。
 */
export function countBridgeCorroborationPoolSources(input: {
  keywordMatches?: readonly RecallMatch[]
  semanticMatches?: readonly RecallMatch[]
  otherMatches?: readonly RecallMatch[]
}): BridgeCorroborationPoolSourceCounts {
  const keyword = tallyPoolByItemType(input.keywordMatches)
  const semantic = tallyPoolByItemType(input.semanticMatches)
  const other = tallyPoolByItemType(input.otherMatches)
  return {
    keywordBookmarkCount: keyword.bookmark,
    keywordExcerptCount: keyword.excerpt,
    semanticBookmarkCount: semantic.bookmark,
    semanticExcerptCount: semantic.excerpt,
    otherBookmarkCount: other.bookmark,
    otherExcerptCount: other.excerpt
  }
}

/**
 * DEV：从 listForKeywordRecall 的 items 做盘点（只读；含书签标题上限截断）。
 */
export function buildBridgeCorroborationItemsInventory(input: {
  items: readonly MemoryItem[]
  itemsSource: BridgeCorroborationItemsSource
  titleLimit?: number
}): BridgeCorroborationItemsInventory {
  const titleLimit = input.titleLimit ?? BRIDGE_CORROBORATION_BOOKMARK_TITLE_LIMIT
  let itemsBookmarkCount = 0
  let itemsExcerptCount = 0
  const titles: string[] = []
  for (const item of input.items) {
    if (item.type === 'bookmark') {
      itemsBookmarkCount += 1
      if (titles.length < titleLimit) {
        titles.push(resolveBridgeCorroborationDevTitle(item))
      }
    } else {
      itemsExcerptCount += 1
    }
  }
  return {
    itemsSource: input.itemsSource,
    itemsTotal: input.items.length,
    itemsBookmarkCount,
    itemsExcerptCount,
    itemsBookmarkTitles: titles,
    itemsBookmarkTitlesTruncated: Math.max(0, itemsBookmarkCount - titles.length)
  }
}

/**
 * DEV：语义 cos 全表。只收录 `cosineById` 已有分数的条目（无 embedding / 未算 cos 不出现）。
 * 按 cos 降序；超出上限记 truncated。不发 embedding 请求。
 */
export function buildBridgeCorroborationSemanticCosTable(input: {
  items: readonly MemoryItem[]
  cosineById: ReadonlyMap<string, number>
  semanticPoolIds: ReadonlySet<string>
  limit?: number
}): BridgeCorroborationSemanticCosTable {
  const limit = input.limit ?? BRIDGE_CORROBORATION_SEMANTIC_COS_TABLE_LIMIT
  const itemsById = new Map(input.items.map(item => [item.id, item] as const))
  const scored: BridgeCorroborationSemanticCosRow[] = []
  for (const [id, cosineRaw] of input.cosineById) {
    if (!Number.isFinite(cosineRaw)) {
      continue
    }
    const item = itemsById.get(id)
    if (!item) {
      continue
    }
    scored.push({
      title: resolveBridgeCorroborationDevTitle(item),
      cosine: Number(cosineRaw.toFixed(4)),
      inSemanticPool: input.semanticPoolIds.has(id)
    })
  }
  scored.sort((left, right) => right.cosine - left.cosine)
  return {
    rows: scored.slice(0, Math.max(0, limit)),
    truncated: Math.max(0, scored.length - Math.max(0, limit))
  }
}

/**
 * DEV：全池 cos 分布摘要（最大值 / 过门槛条数 / 池大小）。
 * 不发 embedding；只读已算分数。
 */
export function buildBridgeCorroborationSemanticCosSummary(input: {
  cosineById: ReadonlyMap<string, number>
  minSimilarity?: number
}): BridgeCorroborationSemanticCosSummary {
  const minSimilarity = input.minSimilarity ?? HYBRID_MIN_COSINE_SIMILARITY
  let maxCosine = Number.NEGATIVE_INFINITY
  let aboveMinCount = 0
  let embeddedPoolSize = 0
  for (const cosineRaw of input.cosineById.values()) {
    if (!Number.isFinite(cosineRaw)) {
      continue
    }
    embeddedPoolSize += 1
    if (cosineRaw > maxCosine) {
      maxCosine = cosineRaw
    }
    if (cosineRaw >= minSimilarity) {
      aboveMinCount += 1
    }
  }
  return {
    maxCosine: embeddedPoolSize === 0 ? 0 : Number(maxCosine.toFixed(4)),
    aboveMinCount,
    embeddedPoolSize,
    minSimilarity
  }
}

/**
 * 从候选池 + 交付结果构建观测快照（只读；不改排序/过滤）。
 */
export function buildBridgeCorroborationObsSnapshot(input: {
  contentTerms: readonly string[]
  bridgeTerms: readonly string[]
  candidates: readonly RecallMatch[]
  result: RecallResult
  strongSemanticItemIds?: ReadonlySet<string>
  objectTypes?: readonly RecallObjectType[]
  matchesObjectType?: (item: MemoryItem, objectType: RecallObjectType) => boolean
  semanticSimilarityById?: ReadonlyMap<string, number>
  noteMatches?: NoteMatchSet
  /** 候选上限（DEV 列表）；默认 24 */
  candidateLimit?: number
  /** DEV：入池来源聚合计数 */
  poolSourceCounts?: BridgeCorroborationPoolSourceCounts
  /** DEV：候选 items 来源 */
  itemsSource?: BridgeCorroborationItemsSource
  itemsTotal?: number
  itemsBookmarkCount?: number
  itemsExcerptCount?: number
  itemsBookmarkTitles?: readonly string[]
  itemsBookmarkTitlesTruncated?: number
  /** DEV：语义 cos 全表 */
  semanticCosTable?: BridgeCorroborationSemanticCosTable
  hybridAbortReason?: HybridRecallAbortReason
  queryEmbedDetail?: HybridQueryEmbedNullDetail
  queryEmbedError?: HybridQueryEmbedErrorInfo
  semanticCosSummary?: BridgeCorroborationSemanticCosSummary
  /** DEV：与交付同口径 df（content∪bridge），防观测失真 */
  termDocumentFrequency?: ReadonlyMap<string, number>
  corpusDocumentCount?: number
  /** DEV 死因：解析前 intent */
  rawIntent?: RecallClueIntent | null
  resolvedIntent?: RecallClueIntent | null
  gateA?: string | null
  typeAnchor?: RecallObjectType
  clueEmbeddingText?: string
  /** |D| / absent / 全员缺席 / minContentHits（与交付门同口径） */
  distinctiveTotalCount?: number
  absentDistinctiveCount?: number
  allDistinctiveAbsent?: boolean
  minContentHits?: number
  a0Outcome?: string
  saneOutcome?: string
  adjudicateOutcome?: string
  finalOutcome?: string
}): BridgeCorroborationObsSnapshot {
  const contentTerms = [...input.contentTerms]
  const bridgeTerms = [...input.bridgeTerms]
  const deliveredIds = collectDeliveredIds(input.result)
  const limit = input.candidateLimit ?? 24
  const hasObjectTypeOpts =
    Boolean(input.objectTypes && input.objectTypes.length > 0) && input.matchesObjectType != null
  const hasDf = input.termDocumentFrequency != null && input.corpusDocumentCount != null
  const opts: ContentTermCorroborationOptions | undefined =
    bridgeTerms.length > 0 ||
    (input.strongSemanticItemIds != null && input.strongSemanticItemIds.size > 0) ||
    hasObjectTypeOpts ||
    hasDf
      ? {
          ...(bridgeTerms.length > 0 ? { bridgeTerms } : {}),
          ...(input.strongSemanticItemIds && input.strongSemanticItemIds.size > 0
            ? { strongSemanticItemIds: input.strongSemanticItemIds }
            : {}),
          ...(hasObjectTypeOpts
            ? {
                objectTypes: input.objectTypes,
                matchesObjectType: input.matchesObjectType
              }
            : {}),
          ...(hasDf
            ? {
                termDocumentFrequency: input.termDocumentFrequency,
                corpusDocumentCount: input.corpusDocumentCount
              }
            : {})
        }
      : undefined

  const limitedCandidates = input.candidates.slice(0, limit)
  const diagnosis = diagnoseDeliveryCorroboration({
    contentTerms,
    bridgeTerms,
    candidates: limitedCandidates,
    result: input.result,
    ...(opts ? { corroborationOptions: opts } : {}),
    ...(input.semanticSimilarityById
      ? { semanticSimilarityById: input.semanticSimilarityById }
      : {}),
    ...(input.rawIntent !== undefined ? { rawIntent: input.rawIntent } : {}),
    ...(input.resolvedIntent !== undefined ? { resolvedIntent: input.resolvedIntent } : {}),
    ...(input.gateA !== undefined ? { gateA: input.gateA } : {}),
    ...(input.typeAnchor !== undefined ? { typeAnchor: input.typeAnchor } : {}),
    ...(input.clueEmbeddingText !== undefined
      ? { clueEmbeddingText: input.clueEmbeddingText }
      : {}),
    ...(input.a0Outcome !== undefined ? { a0Outcome: input.a0Outcome } : {}),
    ...(input.saneOutcome !== undefined ? { saneOutcome: input.saneOutcome } : {}),
    ...(input.adjudicateOutcome !== undefined
      ? { adjudicateOutcome: input.adjudicateOutcome }
      : {}),
    ...(input.finalOutcome !== undefined ? { finalOutcome: input.finalOutcome } : {})
  })

  const candidates: BridgeCorroborationCandidateObs[] = []
  // 下标对齐 diagnose 结果；禁止用 title 作 key（同标题双摘录独立 gateOutcome）
  for (let index = 0; index < limitedCandidates.length; index += 1) {
    const match = limitedCandidates[index]!
    const diagnosisRow = diagnosis.candidates[index]
    const counts = countItemContentTermCorroboration(
      match.item,
      contentTerms,
      input.noteMatches,
      opts
    )
    const delivered = deliveredIds.has(match.item.id)
    let deliveryPath: BridgeCorroborationDeliveryPath = 'none'
    if (delivered && counts.corroborated) {
      deliveryPath = 'corroborated'
    } else if (delivered && !counts.corroborated) {
      deliveryPath = 'pure-semantic'
    }
    const cosineRaw = input.semanticSimilarityById?.get(match.item.id)
    const cosine =
      cosineRaw != null && Number.isFinite(cosineRaw) ? Number(cosineRaw.toFixed(4)) : null
    const title = resolveBridgeCorroborationDevTitle(match.item)
    candidates.push({
      title,
      contentHitCount: counts.contentHitCount,
      bridgeHitCount: counts.bridgeHitCount,
      strongSemantic: counts.strongSemantic,
      corroborated: counts.corroborated,
      deliveryPath,
      cosine,
      ...(diagnosisRow?.gateOutcome ? { gateOutcome: diagnosisRow.gateOutcome } : {}),
      ...(diagnosisRow?.strongGateOutcome
        ? { strongGateOutcome: diagnosisRow.strongGateOutcome }
        : {}),
      ...(diagnosisRow ? { lowCosGateOutcome: diagnosisRow.lowCosGateOutcome } : {})
    })
  }

  return {
    contentTerms,
    bridgeTerms,
    candidates,
    distinctiveTotalCount: diagnosis.distinctiveTotalCount,
    absentDistinctiveCount: diagnosis.absentDistinctiveCount,
    allDistinctiveAbsent: diagnosis.allDistinctiveAbsent,
    minContentHits: diagnosis.minContentHits,
    ...(typeof input.corpusDocumentCount === 'number' ? { nDoc: input.corpusDocumentCount } : {}),
    ...(input.rawIntent !== undefined ? { rawIntent: input.rawIntent } : {}),
    ...(input.resolvedIntent !== undefined ? { resolvedIntent: input.resolvedIntent } : {}),
    ...(input.gateA !== undefined ? { gateA: input.gateA } : {}),
    ...(input.typeAnchor !== undefined ? { typeAnchor: input.typeAnchor } : {}),
    ...(input.clueEmbeddingText !== undefined
      ? { clueEmbeddingText: input.clueEmbeddingText }
      : {}),
    ...(input.a0Outcome !== undefined ? { a0Outcome: input.a0Outcome } : {}),
    ...(input.saneOutcome !== undefined ? { saneOutcome: input.saneOutcome } : {}),
    ...(input.adjudicateOutcome !== undefined
      ? { adjudicateOutcome: input.adjudicateOutcome }
      : {}),
    ...(input.finalOutcome !== undefined ? { finalOutcome: input.finalOutcome } : {}),
    ...(input.poolSourceCounts ? { poolSourceCounts: { ...input.poolSourceCounts } } : {}),
    ...(input.itemsSource ? { itemsSource: input.itemsSource } : {}),
    ...(typeof input.itemsTotal === 'number' ? { itemsTotal: input.itemsTotal } : {}),
    ...(typeof input.itemsBookmarkCount === 'number'
      ? { itemsBookmarkCount: input.itemsBookmarkCount }
      : {}),
    ...(typeof input.itemsExcerptCount === 'number'
      ? { itemsExcerptCount: input.itemsExcerptCount }
      : {}),
    ...(input.itemsBookmarkTitles ? { itemsBookmarkTitles: [...input.itemsBookmarkTitles] } : {}),
    ...(typeof input.itemsBookmarkTitlesTruncated === 'number'
      ? { itemsBookmarkTitlesTruncated: input.itemsBookmarkTitlesTruncated }
      : {}),
    ...(input.semanticCosTable
      ? {
          semanticCosTable: {
            rows: input.semanticCosTable.rows.map(row => ({ ...row })),
            truncated: input.semanticCosTable.truncated
          }
        }
      : {}),
    ...(input.hybridAbortReason ? { hybridAbortReason: input.hybridAbortReason } : {}),
    ...(input.queryEmbedDetail ? { queryEmbedDetail: input.queryEmbedDetail } : {}),
    ...(input.queryEmbedError ? { queryEmbedError: { ...input.queryEmbedError } } : {}),
    ...(input.semanticCosSummary ? { semanticCosSummary: { ...input.semanticCosSummary } } : {})
  }
}

/** 从快照派生 telemetry 聚合计数（无词集原文）。 */
export function aggregateBridgeCorroborationCounts(
  snapshot: BridgeCorroborationObsSnapshot
): BridgeCorroborationAggregateCounts {
  let contentHitZeroCount = 0
  let contentHitPositiveCount = 0
  let bridgeHitZeroCount = 0
  let bridgeHitOneCount = 0
  let bridgeHitTwoPlusCount = 0
  let corroboratedDeliveryCount = 0
  let pureSemanticDeliveryCount = 0
  let strongCount = 0

  for (const row of snapshot.candidates) {
    if (row.contentHitCount <= 0) {
      contentHitZeroCount += 1
    } else {
      contentHitPositiveCount += 1
    }
    if (row.bridgeHitCount <= 0) {
      bridgeHitZeroCount += 1
    } else if (row.bridgeHitCount === 1) {
      bridgeHitOneCount += 1
    } else {
      bridgeHitTwoPlusCount += 1
    }
    if (row.deliveryPath === 'corroborated') {
      corroboratedDeliveryCount += 1
    } else if (row.deliveryPath === 'pure-semantic') {
      pureSemanticDeliveryCount += 1
    }
    if (row.strongSemantic) {
      strongCount += 1
    }
  }

  return {
    bridgeTermCount: snapshot.bridgeTerms.length,
    sameLanguageBridgeCount: countSameLanguageBridgeTerms(
      snapshot.contentTerms,
      snapshot.bridgeTerms
    ),
    contentHitZeroCount,
    contentHitPositiveCount,
    bridgeHitZeroCount,
    bridgeHitOneCount,
    bridgeHitTwoPlusCount,
    corroboratedDeliveryCount,
    pureSemanticDeliveryCount,
    strongCount,
    candidateCount: snapshot.candidates.length
  }
}
