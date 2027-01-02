import {
  RECALL_TOP_PICK_MIN_SCORE,
  filterMemoryItemsByKeyword,
  normalizeRecallText,
  recallTopPickBlockedByGenericPageTitleGate,
  type RecallBehaviorProfile
} from '@/core/recall/keyword-filter'
import {
  collapseRecallMatches,
  recallMatchConflictsWithTopPick
} from '@/core/recall/collapse-recall-duplicates'
import {
  countItemContentTermCorroboration,
  filterMatchesByContentTermCorroboration,
  itemCorroboratesContentTerms,
  itemHasStrongDeliveryCorroboration,
  countCjkAbsentDistinctiveCoreTerms,
  itemPassesCorroboratedLowCosineDeliveryExemption,
  minDistinctiveCompactHitsForStrongDelivery
} from '@/core/recall/content-term-corroboration'
import {
  ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT,
  ASCEND_RELATIVE_SEMANTIC_MIN_COSINE,
  HYBRID_CORROBORATED_DELIVERY_MIN_COSINE,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE,
  HYBRID_STRONG_SEMANTIC_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import type { NoteMatchSet } from '@/core/recall/note-match'
import type { RecallObjectType, TopicDescriptor } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { memoryItemEmpiricalMediaObjectTypes } from '@/core/memory/enrich-memory-clues'
import {
  canonicalizeBookmarkDuplicateUrl,
  normalizeDuplicateHostname
} from '@/core/memory/derive-memory-duplicate-key'
import type { MemoryItem } from '@/core/memory/memory-item'

/**
 * bare video 有界未知层 matchedFields 标记（与约束邻域单落点同源）。
 * 交付须放行但永不 top_pick、永不挂 Fits this type。
 */
export const RECALL_TYPE_UNCONFIRMED_FIELD = 'type_unconfirmed'

function isTypeUnconfirmedMatch(match: RecallMatch): boolean {
  return match.matchedFields.includes(RECALL_TYPE_UNCONFIRMED_FIELD)
}

/**
 * 第一屏 / 每批「Show more」条数（互异组）。
 * 产品：默认短名单，可续展；不是结果全集上限。
 * eval `in_topk` k≤5 对齐本常量。
 */
export const RECALL_RESULT_PAGE_SIZE = 5

/**
 * 单轮 Recall UI 同时挂载的结果卡软顶（Show all 不超过此值，防长邻域撑爆 DOM）。
 * 排序池仍可大于此值；Framing 文案用 rankedTotalCount 诚实披露。
 */
export const RECALL_RESULT_MAX_VISIBLE_DOM = 20

/**
 * 交给 UI 的排序池软顶（折叠+互斥后）。
 * 超过此数仍截断；文案用 totalRankedCount 告知用户池内条数。
 */
export const RECALL_RESULT_POOL_LIMIT = 50

/**
 * 折叠时多取的余量（互斥/硬佐证过滤后补位到池上限）。
 * Hybrid soft2 尾部互异组位次可到 ~110；余量过小会在硬佐证前截掉已入池金标（AG-OPT-03 Batch 3D）。
 * 折叠上限 = {@link RECALL_RESULT_POOL_LIMIT} + 本常量；交付池仍 ≤ 池软顶。
 */
export const RECALL_COLLAPSE_BACKFILL_EXTRA = 75

/**
 * 折叠前关键词打分：候选已由倒排/扫窗口裁过，此处**全量**保留 ≥minScore 命中。
 * 若先按条数截断，同 URL 重复书签会占满名额（例：js-cookie×499 挡住「现代 JavaScript 教程」）。
 *
 * 查询侧**不做**静态缩写/拼写字典扩词（ADR-005）；缩写靠索引形态缩写与字面，
 * 口语残差留给 Side Panel Hybrid。曾用的 Indexed Fuzzy 字典已拆除（2026-10-30）。
 */
export function filterKeywordMatchesBeforeCollapse(
  items: MemoryItem[],
  clue: string,
  options: {
    nowMs?: number
    minScore?: number
    behaviorProfile?: RecallBehaviorProfile
    /** 命题命中集（Phase 4）；约束邻域与 Omnibox 路径不传。 */
    noteMatches?: NoteMatchSet
    /** 死链巡检结论；Omnibox 路径忽略。 */
    linkStatusByItemId?: ReadonlyMap<
      string,
      import('@/core/recall/keyword-filter').RecallLinkStatusHint
    > // 类型与 keyword-filter.RecallLinkStatusHint 对齐
    /** 桥接词集合（仅用于 evidence 形态标注，不影响打分） */
    bridgeTerms?: readonly string[]
  } = {}
): RecallMatch[] {
  const scoreOpts = {
    limit: Math.max(items.length, 1),
    ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
    ...(options.minScore === undefined ? {} : { minScore: options.minScore }),
    ...(options.behaviorProfile === undefined ? {} : { behaviorProfile: options.behaviorProfile }),
    ...(options.noteMatches === undefined ? {} : { noteMatches: options.noteMatches }),
    ...(options.linkStatusByItemId === undefined
      ? {}
      : { linkStatusByItemId: options.linkStatusByItemId }),
    ...(options.bridgeTerms === undefined ? {} : { bridgeTerms: options.bridgeTerms })
  }

  return filterMemoryItemsByKeyword(items, clue, scoreOpts)
}

/** 组装空结果。 */
function emptyRecallResult(clue: string, topic?: TopicDescriptor): RecallResult {
  return {
    outcome: 'no_match',
    topPick: null,
    alsoPossible: [],
    totalRankedCount: 0,
    clue,
    ...(topic ? { topic } : {})
  }
}

/** 条目 clues.tags 是否显式含类型锚（摘录合格交付须此；禁止仅靠页名表面）。 */
function itemHasExplicitObjectTypeTag(item: MemoryItem, typeAnchor: RecallObjectType): boolean {
  const needle = normalizeRecallText(typeAnchor)
  return item.clues.tags.some(tag => normalizeRecallText(tag) === needle)
}

/**
 * 类型代选交付合格：书签过硬门即可；摘录须显式 type tag。
 * 歌曲页自动摘录 tags 无 song 属 enrichment 事实——不靠补 tag，靠本合格门 + 排序。
 */
function itemQualifiesTypeSelectionDelivery(
  item: MemoryItem,
  typeAnchor: RecallObjectType,
  matchesObjectTypeForHardGate: (item: MemoryItem, objectType: RecallObjectType) => boolean
): boolean {
  if (!matchesObjectTypeForHardGate(item, typeAnchor)) {
    return false
  }
  if (item.type === 'bookmark') {
    return true
  }
  if (item.type === 'text_excerpt') {
    return itemHasExplicitObjectTypeTag(item, typeAnchor)
  }
  return true
}

/** 类型代选合格，或有界未知层书签（type_unconfirmed）放行。 */
function matchQualifiesTypeSelectionOrUnknownLayer(
  match: RecallMatch,
  typeAnchor: RecallObjectType,
  matchesObjectTypeForHardGate: (item: MemoryItem, objectType: RecallObjectType) => boolean
): boolean {
  if (isTypeUnconfirmedMatch(match) && match.item.type === 'bookmark') {
    return true
  }
  return itemQualifiesTypeSelectionDelivery(match.item, typeAnchor, matchesObjectTypeForHardGate)
}

/** 类型代选场景下的「摘录」：含用户 text_excerpt 与 auto_extract。 */
function isTypeSelectionExcerpt(item: MemoryItem): boolean {
  return item.type === 'text_excerpt'
}

/** 媒体类型锚：video/song 摘录零 content 仅靠 bridge 不得占首/抬确定卡。 */
function isMediaTypeAnchor(typeAnchor: RecallObjectType | undefined): boolean {
  return typeAnchor === 'video' || typeAnchor === 'song'
}

/**
 * 媒体类型代选：合格媒体书签 canonical URL 集合；同 URL 歌词/页内摘录去重（H1 · 纠错十四）。
 */
function dropMediaExcerptsSharingQualifiedBookmarkCanonicalUrl(
  matches: readonly RecallMatch[],
  typeAnchor: RecallObjectType,
  matchesObjectTypeForHardGate: (item: MemoryItem, objectType: RecallObjectType) => boolean
): RecallMatch[] {
  if (!isMediaTypeAnchor(typeAnchor) || matches.length === 0) {
    return [...matches]
  }
  const bookmarkCanonicalUrls = new Set<string>()
  for (const match of matches) {
    if (match.item.type !== 'bookmark') {
      continue
    }
    if (!matchesObjectTypeForHardGate(match.item, typeAnchor)) {
      continue
    }
    const url = match.item.payload.url.trim()
    if (url) {
      bookmarkCanonicalUrls.add(canonicalizeBookmarkDuplicateUrl(url))
    }
  }
  if (bookmarkCanonicalUrls.size === 0) {
    return [...matches]
  }
  return matches.filter(match => {
    if (match.item.type !== 'text_excerpt') {
      return true
    }
    const sourceUrl = match.item.payload.sourceUrl?.trim() ?? ''
    if (!sourceUrl) {
      return true
    }
    return !bookmarkCanonicalUrls.has(canonicalizeBookmarkDuplicateUrl(sourceUrl))
  })
}

/**
 * 类型代选占首（1-102-3 追加轮二）：头名若是摘录（含 auto_extract），仅当池内非摘录候选满足：
 * - 证据层严格优于头名（candidateTier < headTier）→ 换头（如 tier1 carrier-only 摘录让位 tier0 证据书签）；
 * - 同 tier 或任一方缺 tier → 仅媒体锚（isMediaTypeAnchor：video/song）维持现行换头，
 *   非媒体锚（如 article，划重点本身为核心资产）不换头，头名摘录不动。
 * 无合格候选则头名不动；**不**整池重排。
 */
export function preferNonExcerptTypeSelectionHead(
  matches: readonly RecallMatch[],
  typeAnchor?: RecallObjectType
): RecallMatch[] {
  if (matches.length === 0) {
    return []
  }
  const head = matches[0]!
  if (!isTypeSelectionExcerpt(head.item)) {
    return [...matches]
  }
  const mediaAnchor = isMediaTypeAnchor(typeAnchor)
  const headTier = head.deliveryOrderTier
  const altIndex = matches.findIndex((match, index) => {
    if (index === 0 || isTypeSelectionExcerpt(match.item)) {
      return false
    }
    const candidateTier = match.deliveryOrderTier
    if (headTier !== undefined && candidateTier !== undefined) {
      if (candidateTier < headTier) {
        return true
      }
      return candidateTier === headTier && mediaAnchor
    }
    // 缺失 tier / 无 tier 旧形态：媒体锚维持换头，非媒体锚不换头
    return mediaAnchor
  })
  if (altIndex <= 0) {
    return [...matches]
  }
  const next = [...matches]
  const [alt] = next.splice(altIndex, 1)
  next.unshift(alt!)
  return next
}

/**
 * 纯约束邻域（无 content/bridge）：池内已有合格媒体书签时，
 * 仅靠存量 tag 的摘录须让位（无媒体实证则整段降序至书签之后）。
 */
/**
 * 纠错十六 · X-06：类型硬门池未满时 cos≥0.60 语义补 alsoPossible（含 need_a_clue）。
 */
function appendTypeSelectionSemanticAlsoPossible(input: {
  head: RecallMatch
  alsoPossible: RecallMatch[]
  rankedIds: Set<string>
  typeConstrainedGroups: readonly RecallMatch[]
  typeAnchor: RecallObjectType
  matchesObjectTypeForHardGate: (item: MemoryItem, objectType: RecallObjectType) => boolean
  semanticSimilarityById: ReadonlyMap<string, number>
  pageSize?: number
}): number {
  const pageSize = input.pageSize ?? RECALL_RESULT_PAGE_SIZE
  const semanticFloor = HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
  const qualifiedPool = dropMediaExcerptsSharingQualifiedBookmarkCanonicalUrl(
    [input.head, ...input.alsoPossible],
    input.typeAnchor,
    input.matchesObjectTypeForHardGate
  )
  const bookmarkCanonicalUrls = new Set<string>()
  for (const match of qualifiedPool) {
    if (match.item.type !== 'bookmark') {
      continue
    }
    const url = match.item.payload.url.trim()
    if (url) {
      bookmarkCanonicalUrls.add(canonicalizeBookmarkDuplicateUrl(url))
    }
  }
  let added = 0
  const rankedTotal = 1 + input.alsoPossible.length
  if (rankedTotal >= pageSize) {
    return 0
  }
  for (const candidate of input.typeConstrainedGroups) {
    if (input.rankedIds.has(candidate.item.id)) {
      continue
    }
    const cos = input.semanticSimilarityById.get(candidate.item.id) ?? 0
    if (cos < semanticFloor) {
      continue
    }
    if (!input.matchesObjectTypeForHardGate(candidate.item, input.typeAnchor)) {
      continue
    }
    if (
      !itemQualifiesTypeSelectionDelivery(
        candidate.item,
        input.typeAnchor,
        input.matchesObjectTypeForHardGate
      )
    ) {
      continue
    }
    if (candidate.item.type === 'text_excerpt' && bookmarkCanonicalUrls.size > 0) {
      const sourceUrl = candidate.item.payload.sourceUrl?.trim() ?? ''
      if (sourceUrl && bookmarkCanonicalUrls.has(canonicalizeBookmarkDuplicateUrl(sourceUrl))) {
        continue
      }
    }
    if (isMediaTypeAnchor(input.typeAnchor) && isTypeSelectionExcerpt(candidate.item)) {
      continue
    }
    input.alsoPossible.push(candidate)
    input.rankedIds.add(candidate.item.id)
    added += 1
    if (1 + input.alsoPossible.length >= pageSize) {
      break
    }
  }
  return added
}

/** 纯约束媒体分层：书签 → 媒体实证摘录 → 其它 → 存量弱 tag 摘录。 */
const PURE_CONSTRAINT_TIER_BOOKMARK = 0
const PURE_CONSTRAINT_TIER_EMPIRICAL_EXCERPT = 1
const PURE_CONSTRAINT_TIER_TRAILING = 2
const PURE_CONSTRAINT_TIER_STALE_TAG_EXCERPT = 3

function withDeliveryOrderTier(match: RecallMatch, tier: number): RecallMatch {
  return { ...match, deliveryOrderTier: tier }
}

function orderPureConstraintMediaTypeSelection(
  matches: readonly RecallMatch[],
  typeAnchor: RecallObjectType,
  matchesObjectTypeForHardGate: (item: MemoryItem, objectType: RecallObjectType) => boolean
): RecallMatch[] {
  if (matches.length === 0 || !isMediaTypeAnchor(typeAnchor)) {
    return preferNonExcerptTypeSelectionHead(matches, typeAnchor)
  }
  const hasQualifiedBookmark = matches.some(
    match => match.item.type === 'bookmark' && matchesObjectTypeForHardGate(match.item, typeAnchor)
  )
  if (!hasQualifiedBookmark) {
    return preferNonExcerptTypeSelectionHead(matches, typeAnchor)
  }
  const leading: RecallMatch[] = []
  const empiricalExcerpts: RecallMatch[] = []
  const staleTagExcerpts: RecallMatch[] = []
  const trailing: RecallMatch[] = []
  for (const match of matches) {
    if (match.item.type === 'bookmark') {
      leading.push(withDeliveryOrderTier(match, PURE_CONSTRAINT_TIER_BOOKMARK))
      continue
    }
    if (
      match.item.type === 'text_excerpt' &&
      itemHasExplicitObjectTypeTag(match.item, typeAnchor)
    ) {
      if (memoryItemEmpiricalMediaObjectTypes(match.item).has(typeAnchor)) {
        empiricalExcerpts.push(withDeliveryOrderTier(match, PURE_CONSTRAINT_TIER_EMPIRICAL_EXCERPT))
      } else {
        staleTagExcerpts.push(withDeliveryOrderTier(match, PURE_CONSTRAINT_TIER_STALE_TAG_EXCERPT))
      }
      continue
    }
    trailing.push(withDeliveryOrderTier(match, PURE_CONSTRAINT_TIER_TRAILING))
  }
  return [...leading, ...empiricalExcerpts, ...trailing, ...staleTagExcerpts]
}

/**
 * 多样性用规范化 URL：剥 hash 后走书签折叠规范化（统一 bookmark.url / excerpt.sourceUrl）。
 */
export function recallItemDiversityCanonicalUrl(item: MemoryItem): string | null {
  const raw =
    item.type === 'bookmark' ? item.payload.url.trim() : (item.payload.sourceUrl?.trim() ?? '')
  if (!raw) {
    return null
  }
  const parsed = URL.parse(raw)
  if (parsed) {
    parsed.hash = ''
    return canonicalizeBookmarkDuplicateUrl(parsed.href)
  }
  return canonicalizeBookmarkDuplicateUrl(raw)
}

/** 多样性用注册 host（normalizeDuplicateHostname）；无 URL 时回退 payload.domain。 */
export function recallItemDiversityHost(item: MemoryItem): string | null {
  const raw =
    item.type === 'bookmark' ? item.payload.url.trim() : (item.payload.sourceUrl?.trim() ?? '')
  if (raw) {
    const parsed = URL.parse(raw)
    if (parsed?.hostname) {
      return normalizeDuplicateHostname(parsed.hostname)
    }
  }
  const domain = item.payload.domain?.trim()
  if (domain) {
    return normalizeDuplicateHostname(domain)
  }
  return null
}

/**
 * clue 是否显式含该 host（或含其带点后缀注册形态）。
 * 零词表：只做规范化子串匹配，禁止域名灰名单。
 */
export function clueExplicitlyContainsDiversityHost(clue: string, host: string): boolean {
  const normalizedClue = normalizeRecallText(clue)
  const normalizedHost = normalizeDuplicateHostname(host)
  if (!normalizedClue || !normalizedHost) {
    return false
  }
  const parts = normalizedHost.split('.').filter(Boolean)
  for (let i = 0; i < parts.length - 1; i++) {
    const suffix = parts.slice(i).join('.')
    if (suffix.includes('.') && normalizedClue.includes(suffix)) {
      return true
    }
  }
  return false
}

/**
 * 同分时书签优先于摘录（仅动 top1 之后；top1 不动）。
 * 池内若已打 deliveryOrderTier（纯约束媒体分层），只在同层内按 score；禁止跨层抬升。
 */
function preferBookmarkOnEqualScoreKeepTop1(pool: readonly RecallMatch[]): RecallMatch[] {
  if (pool.length <= 1) {
    return [...pool]
  }
  const head = pool[0]!
  const restHasTier = pool.some(match => match.deliveryOrderTier !== undefined)
  const rest = [...pool.slice(1)].sort((a, b) => {
    if (restHasTier) {
      const tierA = a.deliveryOrderTier ?? Number.MAX_SAFE_INTEGER
      const tierB = b.deliveryOrderTier ?? Number.MAX_SAFE_INTEGER
      if (tierA !== tierB) {
        return tierA - tierB
      }
    }
    if (b.score !== a.score) {
      return b.score - a.score
    }
    const rankA = a.item.type === 'bookmark' ? 0 : 1
    const rankB = b.item.type === 'bookmark' ? 0 : 1
    return rankA - rankB
  })
  return [head, ...rest]
}

/**
 * 首屏 PAGE_SIZE 两级软后置多样性：超席降到第 6 位起尾池（不删）；
 * 异族不足则按原序回填满首屏；top1 不动。
 * - 一级：同源规范化 URL 首屏至多 1 席
 * - 二级：同 host 至多 2 席——仅当池内 ≥2 个不同 host 且传入 clue 且 clue 未显式含该 host
 */
export function applyFirstScreenDiversityRerank(
  pool: readonly RecallMatch[],
  options: { pageSize?: number; clue?: string } = {}
): RecallMatch[] {
  const pageSize = options.pageSize ?? RECALL_RESULT_PAGE_SIZE
  if (pool.length <= 1) {
    return [...pool]
  }

  const ordered = preferBookmarkOnEqualScoreKeepTop1(pool)
  const head = ordered[0]!
  const rest = ordered.slice(1)

  const hostsInPool = new Set<string>()
  for (const match of ordered) {
    const host = recallItemDiversityHost(match.item)
    if (host) {
      hostsInPool.add(host)
    }
  }
  const clue = options.clue?.trim() ?? ''
  const applyHostCap = hostsInPool.size >= 2 && clue.length > 0

  const firstScreen: RecallMatch[] = [head]
  const remainingOverflow: RecallMatch[] = []
  const urlSeats = new Map<string, number>()
  const hostSeats = new Map<string, number>()

  const headUrl = recallItemDiversityCanonicalUrl(head.item)
  const headHost = recallItemDiversityHost(head.item)
  if (headUrl) {
    urlSeats.set(headUrl, 1)
  }
  if (headHost) {
    hostSeats.set(headHost, 1)
  }

  // 有 deliveryOrderTier 时按层分桶推进：先填完本层（含本层回填），禁止跨层抬升低证据层挤掉高证据层。
  const hasTier = ordered.some(match => match.deliveryOrderTier !== undefined)
  const tierBuckets: RecallMatch[][] = []
  if (!hasTier) {
    if (rest.length > 0) {
      tierBuckets.push(rest)
    }
  } else {
    let currentTier: number | undefined
    for (const candidate of rest) {
      const tier = candidate.deliveryOrderTier ?? Number.MAX_SAFE_INTEGER
      if (tierBuckets.length === 0 || tier !== currentTier) {
        tierBuckets.push([candidate])
        currentTier = tier
      } else {
        tierBuckets[tierBuckets.length - 1]!.push(candidate)
      }
    }
  }

  for (const bucket of tierBuckets) {
    const tierOverflow: RecallMatch[] = []
    for (const candidate of bucket) {
      if (firstScreen.length >= pageSize) {
        tierOverflow.push(candidate)
        continue
      }
      const url = recallItemDiversityCanonicalUrl(candidate.item)
      const host = recallItemDiversityHost(candidate.item)
      let blocked = false
      if (url && (urlSeats.get(url) ?? 0) >= 1) {
        blocked = true
      }
      if (
        !blocked &&
        applyHostCap &&
        host &&
        !clueExplicitlyContainsDiversityHost(clue, host) &&
        (hostSeats.get(host) ?? 0) >= 2
      ) {
        blocked = true
      }
      if (blocked) {
        tierOverflow.push(candidate)
        continue
      }
      firstScreen.push(candidate)
      if (url) {
        urlSeats.set(url, (urlSeats.get(url) ?? 0) + 1)
      }
      if (host) {
        hostSeats.set(host, (hostSeats.get(host) ?? 0) + 1)
      }
    }

    // 异族不足 5：先按本层溢出原序回填满首屏（允许同族），再进入下一层
    for (const candidate of tierOverflow) {
      if (firstScreen.length < pageSize) {
        firstScreen.push(candidate)
        const url = recallItemDiversityCanonicalUrl(candidate.item)
        const host = recallItemDiversityHost(candidate.item)
        if (url) {
          urlSeats.set(url, (urlSeats.get(url) ?? 0) + 1)
        }
        if (host) {
          hostSeats.set(host, (hostSeats.get(host) ?? 0) + 1)
        }
      } else {
        remainingOverflow.push(candidate)
      }
    }
  }

  return [...firstScreen, ...remainingOverflow]
}

export type AscendRelativeDeliveryOptions = {
  contentTerms?: readonly string[]
  bridgeTerms?: readonly string[]
  objectTypes?: readonly RecallObjectType[]
  firmMediaTypes?: readonly RecallObjectType[]
  matchesObjectType?: (item: MemoryItem, objectType: RecallObjectType) => boolean
  matchesObjectTypeForHardGate?: (item: MemoryItem, objectType: RecallObjectType) => boolean
  semanticSimilarityById?: ReadonlyMap<string, number>
  ascendWiden?: boolean
  ascendRelativeMinCosine?: number
  ascendRelativeDeliveryLimit?: number
  topic?: TopicDescriptor
}

/**
 * 升维相对排序交付（纠错轮3–5）：载体池按 cos 有界；仅 embedding 解释；永不 top_pick。
 * 供 groups 空路径与裁决判空回落共用。
 */
export function buildAscendRelativeDeliveryResult(
  clue: string,
  collapsedGroups: RecallMatch[],
  options?: AscendRelativeDeliveryOptions
): RecallResult | null {
  const ascendWiden = options?.ascendWiden === true
  const objectTypes = options?.objectTypes
  const matchesObjectType = options?.matchesObjectType
  const matchesObjectTypeForHardGate = options?.matchesObjectTypeForHardGate
  const hasAscendCarrierMatchers = Boolean(matchesObjectType || matchesObjectTypeForHardGate)
  const ascendCarrierTypes =
    ascendWiden && objectTypes && objectTypes.length > 0 && hasAscendCarrierMatchers
      ? objectTypes
      : undefined
  const contentTerms = options?.contentTerms ?? []
  const bridgeTerms = options?.bridgeTerms ?? []
  const hasCorroborationTerms = contentTerms.length > 0 || bridgeTerms.length > 0
  const similarityById = options?.semanticSimilarityById
  if (
    !ascendWiden ||
    !ascendCarrierTypes ||
    !hasCorroborationTerms ||
    !similarityById ||
    similarityById.size === 0
  ) {
    return null
  }
  const itemMatchesAscendCarrier = (item: MemoryItem, type: RecallObjectType): boolean =>
    Boolean(matchesObjectType?.(item, type) || matchesObjectTypeForHardGate?.(item, type))
  const relativeFloor = options?.ascendRelativeMinCosine ?? ASCEND_RELATIVE_SEMANTIC_MIN_COSINE
  const relativeLimit =
    options?.ascendRelativeDeliveryLimit ?? ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT
  const firmMediaTypes = options?.firmMediaTypes ?? []
  const relativeCandidates = collapsedGroups
    .filter(match => {
      if (
        firmMediaTypes.length > 0 &&
        matchesObjectTypeForHardGate &&
        !firmMediaTypes.some(type => matchesObjectTypeForHardGate(match.item, type))
      ) {
        return false
      }
      if (!ascendCarrierTypes.some(type => itemMatchesAscendCarrier(match.item, type))) {
        return false
      }
      const similarity = similarityById.get(match.item.id) ?? 0
      return Number.isFinite(similarity) && similarity >= relativeFloor
    })
    .toSorted((left, right) => {
      const leftCos = similarityById.get(left.item.id) ?? 0
      const rightCos = similarityById.get(right.item.id) ?? 0
      if (rightCos !== leftCos) {
        return rightCos - leftCos
      }
      return right.item.updatedAt.localeCompare(left.item.updatedAt)
    })
    .slice(0, Math.max(0, relativeLimit))
  if (relativeCandidates.length === 0) {
    return null
  }
  const topic = options?.topic
  const pool = buildRankedRecallPool(relativeCandidates, {
    withTopConflictFilter: false,
    clue
  }).map(match => ({
    ...match,
    matchedFields: ['embedding'] as string[]
  }))
  return {
    outcome: 'need_a_clue',
    topPick: null,
    alsoPossible: pool,
    totalRankedCount: pool.length,
    clue,
    ...(topic ? { topic } : {})
  }
}

/**
 * 纠错轮5（B）：裁决把 top_pick/邻域判空 → no_match 后，仅 ascend + 相对池非空时回落相对交付。
 * 非 ascend 不得借此放宽；回落仍 need_a_clue / 有界 / 永不 top_pick。
 */
export function applyAscendRelativeFallbackAfterAdjudicate(
  result: RecallResult,
  fallback: RecallResult | null | undefined,
  options: { ascendWiden: boolean }
): RecallResult {
  if (!options.ascendWiden || !fallback) {
    return result
  }
  if (result.outcome !== 'no_match') {
    return result
  }
  if (fallback.outcome !== 'need_a_clue' || fallback.alsoPossible.length === 0) {
    return result
  }
  // 回落邻域不沿用裁决弃答 emptyKind / evidenceReason
  const {
    emptyKind: _emptyKind,
    relatedGuess: _relatedGuess,
    adjudicationEvidenceReason: _reason,
    ...rest
  } = fallback
  void _emptyKind
  void _relatedGuess
  void _reason
  return {
    ...rest,
    topPick: null,
    relatedGuess: null
  }
}

/**
 * 从已折叠组构建排序池（≤ {@link RECALL_RESULT_MAX_VISIBLE_DOM}）。
 * - withTopConflictFilter：相对头名做同键互斥（top_pick 路径）
 * - 否则按序截取（need_a_clue 弱候选）
 * - 截取后做首屏两级软后置多样性；可选 clue 才启用 host 级
 */
export function buildRankedRecallPool(
  collapsedGroups: RecallMatch[],
  options: { withTopConflictFilter: boolean; clue?: string }
): RecallMatch[] {
  // 交付展开上限：≤ MAX_VISIBLE（首屏 PAGE_SIZE 由 UI 切；池软顶 POOL_LIMIT 仅折叠余量）
  const deliveryCap = RECALL_RESULT_MAX_VISIBLE_DOM
  if (collapsedGroups.length === 0) {
    return []
  }

  let pool: RecallMatch[]
  if (!options.withTopConflictFilter) {
    pool = collapsedGroups.slice(0, deliveryCap)
  } else {
    const best = collapsedGroups[0]
    if (!best) {
      return []
    }

    pool = [best]
    for (const candidate of collapsedGroups.slice(1)) {
      if (recallMatchConflictsWithTopPick(best, candidate)) {
        continue
      }
      pool.push(candidate)
      if (pool.length >= deliveryCap) {
        break
      }
    }
  }

  return applyFirstScreenDiversityRerank(pool, {
    pageSize: RECALL_RESULT_PAGE_SIZE,
    ...(options.clue !== undefined ? { clue: options.clue } : {})
  })
}

/** 由已折叠的互异组构建结果；池内全量交给 UI，首屏由 PAGE_SIZE 控制。 */
export function buildRecallResult(
  clue: string,
  collapsedGroups: RecallMatch[],
  options?: {
    contentTerms?: readonly string[]
    /**
     * 跨语言桥接词（与 contentTerms 分计）。
     * 单独命中不构成主题佐证；须 ≥2 桥接词面或 content 命中。
     */
    bridgeTerms?: readonly string[]
    topic?: TopicDescriptor
    /** 命题命中集（Phase 4）；约束邻域与 Omnibox 路径不传。 */
    noteMatches?: NoteMatchSet
    /**
     * Top Pick 分数门槛覆盖（默认 {@link RECALL_TOP_PICK_MIN_SCORE}）。
     * 仅 harness / sweep 传入；产品路径勿传。
     */
    topPickMinScore?: number
    /**
     * 按条目声明强语义（单桥接第二证据）；由 Hybrid 按余弦门槛生成。
     */
    strongSemanticItemIds?: ReadonlySet<string>
    /**
     * 线索明确类型约束；与 {@link matchesObjectType} 一起作单桥接第二证据。
     */
    objectTypes?: readonly RecallObjectType[]
    /**
     * 类型硬门锚（优先于 objectTypes 做交付代选滤）。
     * 有 typeAnchor 时交付只认该锚；无锚才回退 objectTypes 列表。
     */
    typeAnchor?: RecallObjectType
    /**
     * 1-102-4：须前置实证硬门的 firm 媒体类型（song/video）；hedged 传空数组维持软门。
     */
    firmMediaTypes?: readonly RecallObjectType[]
    /**
     * 软类型判定（通常 `memoryItemMatchesObjectType`）——佐证第四条 bridge+类型。
     */
    matchesObjectType?: (item: MemoryItem, objectType: RecallObjectType) => boolean
    /**
     * 硬门口径类型判定（通常 `memoryItemMatchesObjectTypeForHardGate`）——交付类型代选滤。
     * 未传时回退 {@link matchesObjectType}；须与硬门预筛同口径，避免 article 载体被软证据误杀。
     */
    matchesObjectTypeForHardGate?: (item: MemoryItem, objectType: RecallObjectType) => boolean
    /**
     * 零字面纯语义出口四重锁之一：条目余弦表（交付用更高门槛）。
     */
    semanticSimilarityById?: ReadonlyMap<string, number>
    /**
     * 零字面纯语义出口四重锁：类型硬门已切过（调用方保证 groups 已硬切）。
     */
    typeHardGateApplied?: boolean
    /**
     * 零字面纯语义出口四重锁：在线 completer 裁决可用才启用。
     */
    allowPureSemanticDelivery?: boolean
    /**
     * 零字面纯语义交付余弦门槛（默认 {@link HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE}）。
     */
    pureSemanticMinCosine?: number
    /**
     * J6：升维/放宽算子。ascend+broad 去锚后仍须解锁纯语义/强语义出口（交付单调不收窄）。
     */
    ascendWiden?: boolean
    /**
     * 升维相对排序绝对下限（默认 {@link ASCEND_RELATIVE_SEMANTIC_MIN_COSINE}；仅测试覆盖）。
     */
    ascendRelativeMinCosine?: number
    /**
     * 升维相对排序交付上限（默认 {@link ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT}；≤5）。
     */
    ascendRelativeDeliveryLimit?: number
    /**
     * 词面文档频（全库/语料）；与 corpusDocumentCount 成对，供区分性主题词（IDF）。
     */
    termDocumentFrequency?: ReadonlyMap<string, number>
    /** 语料文档数；与 termDocumentFrequency 成对。 */
    corpusDocumentCount?: number
    /** 用户显式指向附注；交付强出口 note-only 例外（absent=0 路径）。 */
    noteHint?: boolean
  }
): RecallResult {
  const contentTerms = options?.contentTerms
  const bridgeTerms = options?.bridgeTerms
  const topic = options?.topic
  const noteMatches = options?.noteMatches
  const topPickMinScore = options?.topPickMinScore ?? RECALL_TOP_PICK_MIN_SCORE
  const strongSemanticItemIds = options?.strongSemanticItemIds
  const objectTypes = options?.objectTypes
  const matchesObjectType = options?.matchesObjectType
  const matchesObjectTypeForHardGate = options?.matchesObjectTypeForHardGate ?? matchesObjectType
  const hasCorroborationTerms =
    (contentTerms !== undefined && contentTerms.length > 0) ||
    (bridgeTerms !== undefined && bridgeTerms.length > 0)
  const objectTypeCorroboration =
    objectTypes && objectTypes.length > 0 && matchesObjectType
      ? { objectTypes, matchesObjectType }
      : undefined
  const distinctivenessOpts =
    options?.termDocumentFrequency && options.corpusDocumentCount != null
      ? {
          termDocumentFrequency: options.termDocumentFrequency,
          corpusDocumentCount: options.corpusDocumentCount
        }
      : undefined
  const corroborationOpts =
    (bridgeTerms && bridgeTerms.length > 0) ||
    (strongSemanticItemIds && strongSemanticItemIds.size > 0) ||
    objectTypeCorroboration ||
    distinctivenessOpts
      ? {
          ...(bridgeTerms && bridgeTerms.length > 0 ? { bridgeTerms } : {}),
          ...(strongSemanticItemIds && strongSemanticItemIds.size > 0
            ? { strongSemanticItemIds }
            : {}),
          ...(objectTypeCorroboration ?? {}),
          ...(distinctivenessOpts ?? {}),
          ...(options?.noteHint === true ? { noteHint: true } : {})
        }
      : undefined
  const similarityByIdForDelivery = options?.semanticSimilarityById
  // 类型代选硬约束：以 typeAnchor 为准（有锚只认锚）；无锚才回退 objectTypes
  // 1-102-4：firm 媒体类型（song/video）在 keyword/bridge/语义各交付出口统一过实证硬门；hedged 维持软门。
  const typeAnchor = options?.typeAnchor
  const effectiveFirmMediaTypes: readonly RecallObjectType[] =
    options?.firmMediaTypes !== undefined
      ? options.firmMediaTypes
      : options?.typeHardGateApplied === false
        ? []
        : [...new Set([...(objectTypes ?? []), ...(typeAnchor ? [typeAnchor] : [])])].filter(
            (type): type is 'song' | 'video' => type === 'song' || type === 'video'
          )
  const passesFirmMediaHardGate = (match: RecallMatch): boolean =>
    effectiveFirmMediaTypes.length === 0 ||
    !matchesObjectTypeForHardGate ||
    isTypeUnconfirmedMatch(match) ||
    effectiveFirmMediaTypes.some(type => matchesObjectTypeForHardGate(match.item, type))
  const baseTypeConstrainedGroups =
    options?.typeHardGateApplied === true && matchesObjectTypeForHardGate
      ? typeAnchor
        ? collapsedGroups.filter(
            match =>
              isTypeUnconfirmedMatch(match) || matchesObjectTypeForHardGate(match.item, typeAnchor)
          )
        : objectTypes && objectTypes.length > 0
          ? collapsedGroups.filter(
              match =>
                isTypeUnconfirmedMatch(match) ||
                objectTypes.some(type => matchesObjectTypeForHardGate(match.item, type))
            )
          : collapsedGroups
      : collapsedGroups
  const typeConstrainedGroups =
    effectiveFirmMediaTypes.length > 0 && matchesObjectTypeForHardGate
      ? baseTypeConstrainedGroups.filter(passesFirmMediaHardGate)
      : baseTypeConstrainedGroups
  // 硬佐证走 filterMatches…（候选池 df → 区分性主题词；泛词 alone 不过）
  const corroboratedGroups = hasCorroborationTerms
    ? filterMatchesByContentTermCorroboration(
        typeConstrainedGroups,
        contentTerms,
        noteMatches,
        corroborationOpts
      )
    : typeConstrainedGroups
  const corroboratedForDelivery = hasCorroborationTerms
    ? corroboratedGroups.filter(match => {
        // corroborated 交付余弦下限：cos 已知且过低 → 不交付（票数判定不变；缺失不拦）
        const cos = similarityByIdForDelivery?.get(match.item.id)
        if (
          cos != null &&
          Number.isFinite(cos) &&
          cos < HYBRID_CORROBORATED_DELIVERY_MIN_COSINE &&
          !itemPassesCorroboratedLowCosineDeliveryExemption(
            match.item,
            contentTerms,
            cos,
            HYBRID_CORROBORATED_DELIVERY_MIN_COSINE,
            {
              ...(corroborationOpts ?? {}),
              ...(bridgeTerms && bridgeTerms.length > 0 ? { bridgeTerms } : {})
            }
          )
        ) {
          return false
        }
        return true
      })
    : corroboratedGroups

  /**
   * ① 弱佐证不交付：入池可有弱票，出卡须强佐证（区分性主题词紧凑命中 /
   * 双桥接 / 桥接+强语义）。弱标题/附注/泛词 alone、长正文单撞、仅 bridge+类型 → 零出卡。
   */
  const strongGroups = hasCorroborationTerms
    ? corroboratedForDelivery.filter(match =>
        itemHasStrongDeliveryCorroboration(match.item, contentTerms, noteMatches, corroborationOpts)
      )
    : corroboratedForDelivery

  /**
   * ② 媒体锚摘录：typeAnchor=video/song 时须区分性紧凑命中 ≥ 覆盖率下限；
   * 禁止 contentHitCount（长正文偶含词）借壳；零区分性紧凑、仅 bridge → 剔除。
   */
  const mediaSafeStrongGroups =
    isMediaTypeAnchor(typeAnchor) && hasCorroborationTerms
      ? strongGroups.filter(match => {
          if (!isTypeSelectionExcerpt(match.item)) {
            return true
          }
          const counts = countItemContentTermCorroboration(
            match.item,
            contentTerms,
            noteMatches,
            corroborationOpts
          )
          const minHitsOpts =
            corroborationOpts?.termDocumentFrequency != null
              ? {
                  contentTerms: contentTerms ?? [],
                  termDocumentFrequency: corroborationOpts.termDocumentFrequency
                }
              : undefined
          const minContentHits = minDistinctiveCompactHitsForStrongDelivery(
            counts.distinctiveTotalCount,
            counts.absentDistinctiveCount,
            corroborationOpts?.corpusDocumentCount,
            countCjkAbsentDistinctiveCoreTerms(contentTerms ?? [], corroborationOpts),
            minHitsOpts
          )
          // 仅认区分性紧凑命中；contentHitCount 不得放行（长正文偶含学习等）
          return counts.distinctiveCompactHitCount >= minContentHits
        })
      : strongGroups

  /** ③ 类型代选：仅书签或显式 type-tag 摘录可出卡；摘录不得占首。 */
  const applyTypeSelection =
    options?.typeHardGateApplied === true && Boolean(typeAnchor) && matchesObjectTypeForHardGate
  let groups = mediaSafeStrongGroups
  if (applyTypeSelection && typeAnchor && matchesObjectTypeForHardGate) {
    const qualified = mediaSafeStrongGroups.filter(match =>
      matchQualifiesTypeSelectionOrUnknownLayer(match, typeAnchor, matchesObjectTypeForHardGate)
    )
    const mediaDeduped = dropMediaExcerptsSharingQualifiedBookmarkCanonicalUrl(
      qualified,
      typeAnchor,
      matchesObjectTypeForHardGate
    )
    groups =
      !hasCorroborationTerms && isMediaTypeAnchor(typeAnchor)
        ? orderPureConstraintMediaTypeSelection(
            mediaDeduped,
            typeAnchor,
            matchesObjectTypeForHardGate
          )
        : preferNonExcerptTypeSelectionHead(mediaDeduped, typeAnchor)
  }

  if (groups.length === 0) {
    // 受控纯语义出口（四重锁）：过类型硬门 + 高余弦 + 在线裁决 completer + 仅 need_a_clue
    // J6：ascend+broad 去锚后以 objectTypes 载体过滤解锁，永不关已有出口；仅 need_a_clue
    const similarityById = options?.semanticSimilarityById
    const pureMin = options?.pureSemanticMinCosine ?? HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
    const ascendWiden = options?.ascendWiden === true
    // J6 纠错轮2：升维载体 = 软∪硬（禁软独占短路硬判定；bookmark 真形态硬过软不过）
    const hasAscendCarrierMatchers = Boolean(matchesObjectType || matchesObjectTypeForHardGate)
    const itemMatchesAscendCarrier = (item: MemoryItem, type: RecallObjectType): boolean =>
      Boolean(matchesObjectType?.(item, type) || matchesObjectTypeForHardGate?.(item, type))
    const ascendCarrierTypes =
      ascendWiden && objectTypes && objectTypes.length > 0 && hasAscendCarrierMatchers
        ? objectTypes
        : undefined
    const pureSemanticGateOpen =
      options?.typeHardGateApplied === true || Boolean(ascendCarrierTypes)
    if (
      hasCorroborationTerms &&
      pureSemanticGateOpen &&
      options?.allowPureSemanticDelivery === true &&
      similarityById &&
      similarityById.size > 0
    ) {
      const carrierPool = ascendCarrierTypes
        ? collapsedGroups.filter(
            match =>
              passesFirmMediaHardGate(match) &&
              ascendCarrierTypes.some(type => itemMatchesAscendCarrier(match.item, type))
          )
        : typeConstrainedGroups
      // 纯语义出口也过类型约束；媒体锚时过滤摘录（禁复活占首）；类型代选时合格门 + 占首
      let pureSemanticGroups = carrierPool.filter(match => {
        const similarity = similarityById.get(match.item.id) ?? 0
        if (similarity < pureMin) {
          return false
        }
        if (isMediaTypeAnchor(typeAnchor) && isTypeSelectionExcerpt(match.item)) {
          return false
        }
        return true
      })
      if (applyTypeSelection && typeAnchor && matchesObjectTypeForHardGate) {
        const qualifiedPure = pureSemanticGroups.filter(match =>
          matchQualifiesTypeSelectionOrUnknownLayer(match, typeAnchor, matchesObjectTypeForHardGate)
        )
        pureSemanticGroups = preferNonExcerptTypeSelectionHead(
          dropMediaExcerptsSharingQualifiedBookmarkCanonicalUrl(
            qualifiedPure,
            typeAnchor,
            matchesObjectTypeForHardGate
          ),
          typeAnchor
        )
      }
      if (pureSemanticGroups.length > 0) {
        const pool = buildRankedRecallPool(pureSemanticGroups, {
          withTopConflictFilter: false,
          clue
        }).map(match => ({
          ...match,
          matchedFields: [...new Set([...match.matchedFields, 'semantic_only'])]
        }))
        return {
          outcome: 'need_a_clue',
          topPick: null,
          alsoPossible: pool,
          totalRankedCount: pool.length,
          clue,
          ...(topic ? { topic } : {})
        }
      }
    }
    // J6：ascend + 强语义(cos≥0.48) + objectType 三齐 → need_a_clue 佐证出口（永不 top_pick）
    // 载体同口径软∪硬（禁仅 matchesObjectType）
    if (
      ascendWiden &&
      hasCorroborationTerms &&
      options?.allowPureSemanticDelivery === true &&
      similarityById &&
      similarityById.size > 0 &&
      objectTypes &&
      objectTypes.length > 0 &&
      hasAscendCarrierMatchers &&
      strongSemanticItemIds &&
      strongSemanticItemIds.size > 0
    ) {
      const ascendStrongGroups = collapsedGroups.filter(match => {
        if (!passesFirmMediaHardGate(match)) {
          return false
        }
        if (!strongSemanticItemIds.has(match.item.id)) {
          return false
        }
        const similarity = similarityById.get(match.item.id) ?? 0
        if (similarity < HYBRID_STRONG_SEMANTIC_MIN_COSINE) {
          return false
        }
        return objectTypes.some(type => itemMatchesAscendCarrier(match.item, type))
      })
      if (ascendStrongGroups.length > 0) {
        const pool = buildRankedRecallPool(ascendStrongGroups, {
          withTopConflictFilter: false,
          clue
        }).map(match => ({
          ...match,
          matchedFields: [...new Set([...match.matchedFields, 'semantic_only'])]
        }))
        return {
          outcome: 'need_a_clue',
          topPick: null,
          alsoPossible: pool,
          totalRankedCount: pool.length,
          clue,
          ...(topic ? { topic } : {})
        }
      }
    }
    /**
     * J6 纠错轮3/4/5：升维相对排序交付（不改全局 0.60/0.48）。
     * groups 空时直接相对交付；groups 非空被裁决判空时由
     * {@link applyAscendRelativeFallbackAfterAdjudicate} 回落同一构建。
     */
    const relativeDelivery = buildAscendRelativeDeliveryResult(clue, collapsedGroups, {
      ...(contentTerms && contentTerms.length > 0 ? { contentTerms } : {}),
      ...(bridgeTerms && bridgeTerms.length > 0 ? { bridgeTerms } : {}),
      ...(objectTypes ? { objectTypes } : {}),
      ...(effectiveFirmMediaTypes.length > 0 ? { firmMediaTypes: effectiveFirmMediaTypes } : {}),
      ...(matchesObjectType ? { matchesObjectType } : {}),
      ...(matchesObjectTypeForHardGate ? { matchesObjectTypeForHardGate } : {}),
      ...(similarityById ? { semanticSimilarityById: similarityById } : {}),
      ascendWiden,
      ...(options?.ascendRelativeMinCosine !== undefined
        ? { ascendRelativeMinCosine: options.ascendRelativeMinCosine }
        : {}),
      ...(options?.ascendRelativeDeliveryLimit !== undefined
        ? { ascendRelativeDeliveryLimit: options.ascendRelativeDeliveryLimit }
        : {}),
      ...(topic ? { topic } : {})
    })
    if (relativeDelivery) {
      return relativeDelivery
    }
    return emptyRecallResult(clue, topic)
  }

  const best = groups[0]
  if (!best) {
    return emptyRecallResult(clue, topic)
  }

  // 安全带：有 content/bridge 却无佐证（漏网）→ 诚实空
  // 命题锚定的条目不是「未佐证」，不触发安全带（同一判定、同一集）。
  if (
    hasCorroborationTerms &&
    !itemCorroboratesContentTerms(best.item, contentTerms, noteMatches, corroborationOpts)
  ) {
    return emptyRecallResult(clue, topic)
  }

  /**
   * 强佐证已过、但未达确定卡门槛 → need_a_clue（有卡；与「弱佐证零出卡」分计）。
   * 仅分数 / 泛词 pageTitle 门走此档；弱佐证不得再 demote 成弱卡池。
   */
  const demoteToNeedAClue = (): RecallResult => {
    const pool = buildRankedRecallPool(groups, { withTopConflictFilter: false, clue })
    const alsoPossible = [...pool]
    const rankedIds = new Set(pool.map(match => match.item.id))
    let semanticFill = 0
    if (
      applyTypeSelection &&
      typeAnchor &&
      pool.length < RECALL_RESULT_PAGE_SIZE &&
      similarityByIdForDelivery &&
      similarityByIdForDelivery.size > 0
    ) {
      const head = pool[0] ?? best
      semanticFill = appendTypeSelectionSemanticAlsoPossible({
        head,
        alsoPossible,
        rankedIds,
        typeConstrainedGroups,
        typeAnchor,
        matchesObjectTypeForHardGate,
        semanticSimilarityById: similarityByIdForDelivery
      })
    }
    return {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible,
      totalRankedCount: pool.length + semanticFill,
      clue,
      ...(topic ? { topic } : {})
    }
  }

  // 有词面命中但未达 Top Pick：Need A Clue（强佐证邻域，请用户再补线索）
  if (best.score < topPickMinScore) {
    return demoteToNeedAClue()
  }

  // J5：软窗外条目永不冒充 top_pick 假装窗内（罚分后再加成仍可能 ≥ 门槛）
  if (best.matchedFields.includes('time_soft_out_of_range')) {
    return demoteToNeedAClue()
  }

  // V5：有界未知层永不 top_pick（类型未确认）
  if (isTypeUnconfirmedMatch(best)) {
    return demoteToNeedAClue()
  }

  // 泛词 clue 不得仅凭出处页名（pageTitle）当 Top1，降级为弱候选追问
  if (recallTopPickBlockedByGenericPageTitleGate(clue, best.matchedFields)) {
    return demoteToNeedAClue()
  }

  const pool = buildRankedRecallPool(groups, { withTopConflictFilter: true, clue })
  const head = pool[0] ?? best
  const poolIds = new Set(pool.map(match => match.item.id))
  const alsoPossible = pool.slice(1)
  const semanticFill =
    applyTypeSelection &&
    typeAnchor &&
    pool.length < RECALL_RESULT_PAGE_SIZE &&
    similarityByIdForDelivery &&
    similarityByIdForDelivery.size > 0
      ? appendTypeSelectionSemanticAlsoPossible({
          head,
          alsoPossible,
          rankedIds: poolIds,
          typeConstrainedGroups,
          typeAnchor,
          matchesObjectTypeForHardGate,
          semanticSimilarityById: similarityByIdForDelivery
        })
      : 0
  const totalRankedCount = pool.length + semanticFill
  return {
    outcome: 'top_pick',
    topPick: head,
    alsoPossible,
    totalRankedCount,
    clue,
    ...(topic ? { topic } : {})
  }
}

/** 对 MemoryItem 列表执行关键词 Recall（含重复折叠与排序池）。 */
export function recallByKeyword(
  items: MemoryItem[],
  clue: string,
  options: { candidateLimit?: number; nowMs?: number } = {}
): RecallResult {
  const poolLimit = options.candidateLimit ?? RECALL_RESULT_POOL_LIMIT
  const matches = filterKeywordMatchesBeforeCollapse(items, clue, {
    ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs })
  })

  const collapsed = collapseRecallMatches(matches, {
    limit: poolLimit + RECALL_COLLAPSE_BACKFILL_EXTRA
  })
  return buildRecallResult(clue, collapsed)
}
