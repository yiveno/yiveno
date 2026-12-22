import {
  RECALL_TOP_PICK_MIN_SCORE,
  filterMemoryItemsByKeyword,
  recallTopPickBlockedByGenericPageTitleGate,
  type RecallBehaviorProfile
} from '@/core/recall/keyword-filter'
import {
  collapseRecallMatches,
  recallMatchConflictsWithTopPick
} from '@/core/recall/collapse-recall-duplicates'
import {
  filterMatchesByContentTermCorroboration,
  itemCorroboratesContentTerms,
  itemHasStrongDeliveryCorroboration
} from '@/core/recall/content-term-corroboration'
import {
  HYBRID_CORROBORATED_DELIVERY_MIN_COSINE,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import type { NoteMatchSet } from '@/core/recall/note-match'
import type { RecallObjectType, TopicDescriptor } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import type { MemoryItem } from '@/core/memory/memory-item'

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
      : { linkStatusByItemId: options.linkStatusByItemId })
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

/**
 * 从已折叠组构建排序池（≤ {@link RECALL_RESULT_POOL_LIMIT}）。
 * - withTopConflictFilter：相对头名做同键互斥（top_pick 路径）
 * - 否则按序截取（need_a_clue 弱候选）
 */
export function buildRankedRecallPool(
  collapsedGroups: RecallMatch[],
  options: { withTopConflictFilter: boolean }
): RecallMatch[] {
  // 交付展开上限：≤ MAX_VISIBLE（首屏 PAGE_SIZE 由 UI 切；池软顶 POOL_LIMIT 仅折叠余量）
  const deliveryCap = RECALL_RESULT_MAX_VISIBLE_DOM
  if (collapsedGroups.length === 0) {
    return []
  }

  if (!options.withTopConflictFilter) {
    return collapsedGroups.slice(0, deliveryCap)
  }

  const best = collapsedGroups[0]
  if (!best) {
    return []
  }

  const pool: RecallMatch[] = [best]
  for (const candidate of collapsedGroups.slice(1)) {
    if (recallMatchConflictsWithTopPick(best, candidate)) {
      continue
    }
    pool.push(candidate)
    if (pool.length >= deliveryCap) {
      break
    }
  }
  return pool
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
  const corroborationOpts =
    (bridgeTerms && bridgeTerms.length > 0) ||
    (strongSemanticItemIds && strongSemanticItemIds.size > 0) ||
    objectTypeCorroboration
      ? {
          ...(bridgeTerms && bridgeTerms.length > 0 ? { bridgeTerms } : {}),
          ...(strongSemanticItemIds && strongSemanticItemIds.size > 0
            ? { strongSemanticItemIds }
            : {}),
          ...(objectTypeCorroboration ?? {})
        }
      : undefined
  const similarityByIdForDelivery = options?.semanticSimilarityById
  // 类型代选硬约束：以 typeAnchor 为准（有锚只认锚）；无锚才回退 objectTypes
  // 仅当上游 typeHardGateApplied；未硬切不二次硬空。
  const typeAnchor = options?.typeAnchor
  const typeConstrainedGroups =
    options?.typeHardGateApplied === true && matchesObjectTypeForHardGate
      ? typeAnchor
        ? collapsedGroups.filter(match => matchesObjectTypeForHardGate(match.item, typeAnchor))
        : objectTypes && objectTypes.length > 0
          ? collapsedGroups.filter(match =>
              objectTypes.some(type => matchesObjectTypeForHardGate(match.item, type))
            )
          : collapsedGroups
      : collapsedGroups
  // 硬佐证走 filterMatches…（候选池 df → 区分性主题词；泛词 alone 不过）
  const corroboratedGroups = hasCorroborationTerms
    ? filterMatchesByContentTermCorroboration(
        typeConstrainedGroups,
        contentTerms,
        noteMatches,
        corroborationOpts
      )
    : typeConstrainedGroups
  const groups = hasCorroborationTerms
    ? corroboratedGroups.filter(match => {
        // corroborated 交付余弦下限：cos 已知且过低 → 不交付（票数判定不变；缺失不拦）
        const cos = similarityByIdForDelivery?.get(match.item.id)
        if (cos != null && Number.isFinite(cos) && cos < HYBRID_CORROBORATED_DELIVERY_MIN_COSINE) {
          return false
        }
        return true
      })
    : corroboratedGroups

  if (groups.length === 0) {
    // 受控纯语义出口（四重锁）：过类型硬门 + 高余弦 + 在线裁决 completer + 仅 need_a_clue
    const similarityById = options?.semanticSimilarityById
    const pureMin = options?.pureSemanticMinCosine ?? HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
    if (
      hasCorroborationTerms &&
      options?.typeHardGateApplied === true &&
      options?.allowPureSemanticDelivery === true &&
      similarityById &&
      similarityById.size > 0
    ) {
      // 纯语义出口也过类型约束（typeConstrainedGroups 已空时不要回灌异类）
      const pureSemanticGroups = typeConstrainedGroups.filter(match => {
        const similarity = similarityById.get(match.item.id) ?? 0
        return similarity >= pureMin
      })
      if (pureSemanticGroups.length > 0) {
        const pool = buildRankedRecallPool(pureSemanticGroups, { withTopConflictFilter: false })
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

  const demoteToNeedAClue = (): RecallResult => {
    const pool = buildRankedRecallPool(groups, { withTopConflictFilter: false })
    return {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: pool,
      totalRankedCount: pool.length,
      clue,
      ...(topic ? { topic } : {})
    }
  }

  // 有词面命中但未达 Top Pick：Need A Clue（弱候选池，请用户再补线索）
  if (best.score < topPickMinScore) {
    return demoteToNeedAClue()
  }

  // 泛词 clue 不得仅凭出处页名（pageTitle）当 Top1，降级为弱候选追问
  if (recallTopPickBlockedByGenericPageTitleGate(clue, best.matchedFields)) {
    return demoteToNeedAClue()
  }

  // 弱佐证（仅正文撞词 / 仅 bridge+类型）不得确定卡；诚实标猜测
  if (
    hasCorroborationTerms &&
    !itemHasStrongDeliveryCorroboration(best.item, contentTerms, noteMatches, corroborationOpts)
  ) {
    return demoteToNeedAClue()
  }

  const pool = buildRankedRecallPool(groups, { withTopConflictFilter: true })
  const head = pool[0] ?? best
  return {
    outcome: 'top_pick',
    topPick: head,
    alsoPossible: pool.slice(1),
    totalRankedCount: pool.length,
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
