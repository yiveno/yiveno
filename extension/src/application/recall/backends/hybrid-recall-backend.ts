/**
 * Hybrid Recall：关键词候选 + embedding 近邻，经 RRF 融合。
 * 默认后端（Free/Pro 同档）；无向量 / 失败时降级关键词。
 */

import {
  hasFreshContentConditions,
  resolveBehaviorPreferenceRecall,
  stripPreferenceOperatorForDocumentPath
} from '@/application/recall/behavior-preference-recall'
import { resolvePortraitInspect } from '@/application/portrait/resolve-portrait-inspect'
import {
  attachAliveNoteBodiesToItems,
  loadAliveNoteBodiesMaps
} from '@/application/memory/attach-alive-note-bodies'
import { memoryItemService } from '@/application/memory/memory-item-service'
import { mergeNoteMatchesForRecall } from '@/application/recall/note-match-merge'
import {
  applyPageContextToMatches,
  applyStoredOutcomePairsToMatches
} from '@/application/recall/apply-recall-context'
import {
  DREAMING_PREFER_READ_ENABLED,
  DREAMING_SEMANTIC_NOTE_MATCH_ENABLED
} from '@/core/dreaming/dreaming-constants'
import type { NoteMatchSet } from '@/core/recall/note-match'
import { requestTrialTokenForCloudNeed } from '@/application/auth/request-trial-token-for-cloud'
import { createRecallFlowTrace } from '@/application/recall/create-recall-flow-trace'
import {
  getClueLlmCompleter,
  getClueLlmCompleterDetailed
} from '@/application/recall/clue-llm-completer-registry'
import { ensureClueLlmCompleterReady } from '@/application/recall/refresh-clue-llm-completer'
import {
  readBrowserOnline,
  shouldOmitClueLlmCompleterWhenBrowserOffline
} from '@/infrastructure/browser/browser-online'
import type { RecallBackend, RecallWithClueOptions } from '@/application/recall/recall-backend'
import type { RecallVisibleProgressStage } from '@/core/recall/visible-progress'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import { filterMemoryItemsBySourceScope } from '@/core/recall/recall-source-scope'
import { RECALL_SCAN_LIMIT } from '@/application/recall/backends/recall-scan-limit'
import { buildEnvironmentRecallSuggestions } from '@/core/recall/build-environment-recall-suggestions'
import {
  countRecallFollowUpChipEligibleCandidates,
  filterRecallFollowUpChipsByCutPower,
  shouldOfferRecallFollowUpChips
} from '@/core/recall/gate-recall-follow-up-chips'
import { renderBehaviorPreferenceRulesBaseline } from '@/core/behavior/render-behavior-preference-framing'
import { attachEvidenceToRecallResult } from '@/core/recall/attach-recall-match-evidence'
import { buildRecallFramingFacts } from '@/core/recall/build-recall-framing-facts'
import { getSessionEpoch } from '@/core/identity/session-epoch'
import { buildClueEmbeddingText } from '@/core/recall/build-clue-embedding-text'
import {
  applyAscendRelativeFallbackAfterAdjudicate,
  buildAscendRelativeDeliveryResult,
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse,
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_PAGE_SIZE,
  RECALL_RESULT_POOL_LIMIT
} from '@/core/recall/build-recall-result'
import { collapseRecallMatches } from '@/core/recall/collapse-recall-duplicates'
import { COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED } from '@/core/recall/compute-composer-placeholder'
import {
  extractComposerNarrowExamples,
  type NarrowExampleSource
} from '@/core/recall/extract-composer-narrow-examples'
import {
  cosineSimilarity,
  ASCEND_RELATIVE_BACKFILL_LIMIT,
  ASCEND_RELATIVE_SEMANTIC_MIN_COSINE,
  HYBRID_KEYWORD_POOL,
  HYBRID_MIN_COSINE_SIMILARITY,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  isKeywordLeaderProtected,
  liftSemanticTopInHybridFusion,
  preferKeywordLeaderInHybridFusion,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity,
  selectSemanticNeighborsForHybrid,
  sortIdsByRrf,
  strongSemanticItemIdsFromSimilarity
} from '@/core/recall/hybrid-fusion'
import {
  applyStalePenaltiesToMatches,
  isGenericOnlyHitAgainstSpecificClue,
  type RecallLinkStatusHint
} from '@/core/recall/keyword-filter'
import { loadLinkStatusHintsByItemIds } from '@/application/recall/load-link-status-hints'
import {
  applyConditionBoosts,
  CONDITION_BOOST_FUSION_CALIBRATION_SCALE,
  type ScoredCondition
} from '@/core/recall/condition-credibility'
import { conditionHitsRecallMatch } from '@/core/recall/condition-hit'
import {
  excludeDismissedMemoryItems,
  mergeRecallDialogTurn
} from '@/core/recall/merge-recall-dialog-turn'
import { enrichEmptyRecallResult } from '@/core/recall/enrich-empty-recall-result'
import { completeConditionalLlmAdjudicate } from '@/core/recall/adjudicate/complete-llm-adjudicate'
import {
  countTop1LexicalHits,
  STRONG_LEXICAL_HIT_MIN
} from '@/core/recall/adjudicate/serialize-adjudicate-candidate'
import {
  prepareSanePendingResult,
  runSaneFusionFill
} from '@/core/recall/sane/complete-sane-fusion'
import {
  buildBridgeCorroborationItemsInventory,
  buildBridgeCorroborationSemanticCosSummary,
  buildBridgeCorroborationSemanticCosTable,
  countBridgeCorroborationPoolSources,
  type BridgeCorroborationItemsSource,
  type HybridQueryEmbedErrorInfo,
  type HybridQueryEmbedNullDetail,
  type HybridRecallAbortReason,
  type QueryEmbeddingAttemptResult
} from '@/core/recall/bridge-corroboration-obs'
import { recordBridgeCorroborationObservation } from '@/infrastructure/debug/record-bridge-corroboration-observation'
import { recordSaneFusionDevDecision } from '@/infrastructure/debug/sane-fusion-dev-decision-store'
import { detectSaneKeywordLeader } from '@/core/recall/sane/fuse-sane-ranking'
import type { SaneKeywordLeaderSignal } from '@/core/recall/sane/sane-types'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import {
  applyParsedClueScoreBoosts,
  buildFilterClueFromParsed,
  filterMatchesByFirmTypeHardGate,
  filterMatchesByParsedTimeRange,
  firmMediaHardGateTypes,
  injectTopic,
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallByKeywordWithParsedClue,
  shouldApplyTypeHardGate,
  shouldRecallByConstraintNeighborhood,
  shouldSkipRecallAsZeroAnchor
} from '@/core/recall/orchestrate-keyword-recall'
import { isExplicitBehaviorFollowUpClue } from '@/core/recall/behavior-follow-up-lexicon'
import { buildCrisisSupportReply } from '@/core/recall/l0-pre-router/build-crisis-support-reply'
import { detectCrisisInput } from '@/core/recall/l0-pre-router/detect-crisis-input'
import {
  buildL0PreRouterRecallResult,
  routeL0PreRouter
} from '@/core/recall/l0-pre-router/route-l0-pre-router'
import { classifyRulesClueIntent } from '@/core/recall/understand/classify-rules-clue-intent'
import { selectClueProcessingDisposition } from '@/core/recall/understand/select-clue-processing-disposition'
import {
  resolveReplyLanguage,
  type StickyReplyLanguage
} from '@/core/recall/understand/resolve-reply-language'
import { applyBroadThemeBrowseNormalization } from '@/core/recall/broad-theme-browse'
import { hasRecallTopicAnchor, withRecallTopic } from '@/core/recall/recall-topic'
import { buildNonRecallCannedFallback } from '@/core/recall/understand/build-non-recall-canned-fallback'
import {
  applyVaultHitNonRecallBypassToParsed,
  clueEligibleForVaultSemanticProbe,
  probeVaultLexicalHitForNonRecallBypass,
  shouldBypassNonRecallGateForVaultSemanticProbe
} from '@/core/recall/understand/should-bypass-non-recall-for-vault-hit'
import {
  buildContentTermDocumentFrequency,
  corroborationTermsFromParsed,
  retrievalContentTerms,
  filterMatchesByContentTermCorroboration,
  parsedClueForTimeSoftReopen,
  shouldAttemptTimeSoftReopen,
  softPenalizeMatchesByContentTermCorroboration,
  withObjectTypeCorroborationOptions
} from '@/core/recall/content-term-corroboration'
import { filterMatchesByExcludeContentTerms } from '@/core/recall/exclude-content-terms'
import { filterMatchesByExcludeObjectTypes } from '@/core/recall/exclude-object-types'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { ParsedRecallClue, RecallClueIntent } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { getMemoryItemDisplay } from '@/core/recall/recall-result'
import {
  renderRecallFraming,
  renderRecallFramingCounts,
  renderRecallFramingRulesBody,
  joinRecallFramingSentences
} from '@/core/recall/render-recall-framing'
import type { RecallPipelineTiming } from '@/core/recall/recall-telemetry'
import { completeComposerNarrowExamplePolishWithLlm } from '@/core/recall/understand/complete-composer-narrow-example-polish'
import { completeRecallFramingNlgWithLlm } from '@/core/recall/understand/complete-recall-framing-nlg'
import { combineAbortSignals } from '@/core/recall/sane/combine-abort-signals'
import {
  understandRecallClue,
  type UnderstandRecallClueResult
} from '@/core/recall/understand/understand-recall-clue'
import type {
  LlmChatCompleter,
  LlmChatCompleterDetailed
} from '@/core/recall/understand/parse-recall-clue-with-llm'
import {
  requestWorkerEmbeddings,
  WORKER_EMBEDDING_MODEL
} from '@/infrastructure/ai/embed-api-client'
import {
  gateWorkerEmbedRequest,
  tripEmbedQuotaBreakerFromError
} from '@/infrastructure/ai/embed-quota-circuit-breaker'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import {
  ensureReplyLocaleCatalogs,
  getEffectiveUiLocale,
  getTranslatorForLocale,
  t
} from '@/infrastructure/i18n/t'
import type { TranslateFn } from '@/core/i18n/translate'

function attachDialogMeta(
  result: RecallResult,
  meta: {
    parsed: ParsedRecallClue
    effectiveClue: string
    clue: string
    conditions?: ScoredCondition[]
    topicSwitched?: boolean
  }
): RecallResult {
  return {
    ...result,
    clue: meta.clue,
    parsed: meta.parsed,
    effectiveClue: meta.effectiveClue,
    ...(meta.conditions && meta.conditions.length > 0 ? { conditions: meta.conditions } : {}),
    ...(meta.topicSwitched ? { threadTopicSwitched: true } : {})
  }
}

/**
 * 条件可信度加权 boost（永不硬过滤）。
 * 可信度 <0.3 / inactive 不参排；无命中候选仍凭语义分出现。
 */
function applySessionConditionBoosts(
  matches: RecallMatch[],
  conditions: readonly ScoredCondition[],
  options: { currentTurn?: number; nowMs?: number; timeRange?: ParsedRecallClue['timeRange'] } = {}
): RecallMatch[] {
  if (conditions.length === 0 || matches.length === 0) {
    return matches
  }
  const boosted = applyConditionBoosts(
    matches,
    conditions,
    (match, condition) =>
      conditionHitsRecallMatch(match, condition, {
        ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
        ...(options.timeRange ? { timeRange: options.timeRange } : {})
      }),
    {
      scale: CONDITION_BOOST_FUSION_CALIBRATION_SCALE,
      ...(options.currentTurn !== undefined ? { currentTurn: options.currentTurn } : {})
    }
  )
  boosted.sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score
    }
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  return boosted
}

/** 透传理解引擎 + 失败归因字段（不改判定；仅附加元数据）。 */
function pickUnderstandAttributionFields(
  understood: UnderstandRecallClueResult
): Pick<
  RecallResult,
  | 'understandSource'
  | 'understandMode'
  | 'understandErrorKind'
  | 'understandQuota'
  | 'understandAuthSurface'
  | 'clueTruncated'
> {
  return {
    understandSource: understood.source,
    understandMode: understood.mode,
    clueTruncated: understood.clueTruncated,
    ...(understood.understandErrorKind
      ? { understandErrorKind: understood.understandErrorKind }
      : {}),
    ...(understood.understandQuota ? { understandQuota: understood.understandQuota } : {}),
    ...(understood.understandAuthSurface
      ? { understandAuthSurface: understood.understandAuthSurface }
      : {})
  }
}

/**
 * 列表级邻域说明（规则模板；Phase A）。
 * 裁决超时/降级：追加诚实归因，禁止强档宣称；成功时可用证据理由（不暴露分数）。
 */
function attachRecallFraming(result: RecallResult, translate: TranslateFn = t): RecallResult {
  // 裁决弃答：无候选 framing；文案由 miss 层 emptyKind 消费
  if (result.emptyKind === 'low_relevance_abstain') {
    return result
  }

  let facts = buildRecallFramingFacts(result, { shownCount: RECALL_RESULT_PAGE_SIZE })
  // fail-open：相关性复核暂不可用 → 不得以 confident_neighborhood 强档宣称
  if (
    facts?.kind === 'candidates' &&
    (result.rerankStatus === 'llm_adjudicate_timeout' ||
      result.rerankStatus === 'llm_adjudicate_degraded') &&
    facts.stance === 'confident_neighborhood'
  ) {
    facts = { ...facts, stance: 'weak_candidates' }
  }

  if (!facts) {
    return result
  }
  let text = renderRecallFraming(facts, translate).trim()
  if (!text) {
    return result
  }

  if (
    result.rerankStatus === 'llm_adjudicate_timeout' ||
    result.rerankStatus === 'llm_adjudicate_degraded'
  ) {
    const honesty = translate('framing_adjudicate_unavailable').trim()
    if (honesty) {
      text = `${text} ${honesty}`.trim()
    }
  } else if (
    result.rerankStatus === 'llm_adjudicate_ok' &&
    result.adjudicationEvidenceReason?.trim() &&
    result.outcome === 'top_pick'
  ) {
    // 引用裁决理由，不暴露分数
    text = `${text} ${result.adjudicationEvidenceReason.trim()}`.trim()
  } else if (result.rerankStatus === 'llm_adjudicate_ok' && result.outcome === 'need_a_clue') {
    // weak_only：软引导句（不可点芯片）
    const soft = translate('framing_adjudicate_soft_rewrite').trim()
    if (soft) {
      text = `${text} ${soft}`.trim()
    }
  }

  return {
    ...result,
    recallFraming: {
      source: 'rules',
      text,
      facts
    }
  }
}

/**
 * 行为偏好路径 framing：规则基线含次数/时间依据；facts 仍走候选形态以便 LLM 润色。
 */
function attachBehaviorPreferenceFraming(
  result: RecallResult,
  translate: TranslateFn = t
): RecallResult {
  if (!result.behaviorPreference) {
    return result
  }
  const baseline = renderBehaviorPreferenceRulesBaseline(
    result.behaviorPreference,
    translate
  ).trim()
  const facts = buildRecallFramingFacts(result, { shownCount: RECALL_RESULT_PAGE_SIZE })
  if (!baseline && !facts) {
    return result
  }
  if (!facts) {
    return {
      ...result,
      ...(baseline
        ? {
            recallFraming: {
              source: 'rules' as const,
              text: baseline,
              facts: { kind: 'missing_topic' as const }
            }
          }
        : {})
    }
  }
  return {
    ...result,
    recallFraming: {
      source: 'rules',
      text: baseline || renderRecallFraming(facts, translate).trim(),
      facts
    }
  }
}

async function finalizeKeywordResult(
  displayClue: string,
  items: Awaited<ReturnType<typeof memoryItemService.list>>,
  parsed: ParsedRecallClue,
  pageContext: { mode: PageContextMode; currentTabDomain: string | undefined },
  pairClue: string,
  options?: {
    skipOutcomePairs?: boolean
    /** Omnibox 快跳：略抬 open / 近因 / settled（ADR-007） */
    behaviorProfile?: 'omnibox'
    /** 命题命中集（Phase 4）；约束邻域与 Omnibox 分支不传。 */
    noteMatches?: NoteMatchSet
    /** 死链巡检；Omnibox 忽略。 */
    linkStatusByItemId?: ReadonlyMap<string, RecallLinkStatusHint>
    /** A 层会话条件；Omnibox 不传。 */
    conditions?: readonly ScoredCondition[]
    /** 当前轮次（相关度衰减）。 */
    conditionTurn?: number
    /** DEV：listForKeywordRecall 来源（仅观测；不改交付） */
    itemsSource?: BridgeCorroborationItemsSource
    /** T3：判定链固定 reference now（贯通 orchestrate / 条件 boost） */
    nowMs?: number
  }
): Promise<{
  result: RecallResult
  effectiveParsed: ParsedRecallClue
  timeSoftReopen: boolean
  keywordLeader: SaneKeywordLeaderSignal
}> {
  const linkStatusByItemId =
    options?.behaviorProfile === 'omnibox' ? undefined : options?.linkStatusByItemId
  const nowMs = options?.nowMs
  const base = recallByKeywordWithParsedClue(items, displayClue, {
    candidateLimit: RECALL_RESULT_POOL_LIMIT,
    parsed,
    ...(nowMs !== undefined ? { nowMs } : {}),
    ...(options?.behaviorProfile ? { behaviorProfile: options.behaviorProfile } : {}),
    ...(options?.noteMatches ? { noteMatches: options.noteMatches } : {}),
    ...(linkStatusByItemId ? { linkStatusByItemId } : {})
  })
  const effectiveParsed = base.parsed ?? parsed
  const timeSoftReopen =
    effectiveParsed.timeConfidence === 'low' &&
    (parsed.timeConfidence === 'high' ||
      (Boolean(parsed.behaviorHints?.includes('recently_saved')) &&
        parsed.timeConfidence !== 'low')) &&
    (retrievalContentTerms(parsed).length > 0 ||
      Boolean(parsed.objectTypes && parsed.objectTypes.length > 0))
  const matches = applyPageContextToMatches(
    [...(base.topPick ? [base.topPick] : []), ...base.alsoPossible],
    {
      pageContextMode: pageContext.mode,
      currentTabDomain: pageContext.currentTabDomain
    }
  )
  // 约束邻域：base 已按类型代选分层交付；裸 score 重排会打散分层（弱 tag 摘录反弹）。
  // 非约束 / Omnibox 等仍按 score 稳定二次序（服务 Outcome 对与后续门）。
  if (!shouldRecallByConstraintNeighborhood(effectiveParsed)) {
    matches.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score
      }
      return b.item.updatedAt.localeCompare(a.item.updatedAt)
    })
  }
  // §7.2 P3：本机 Outcome 对软调整（正例须内容佐证）。
  // Omnibox 模式（ADR-007）：单次命中即走，无多轮 Outcome 历史，跳过以省内存 + IDB 读。
  const deliveryCorroboration = corroborationTermsFromParsed(effectiveParsed)
  const objectTypeOpts = withObjectTypeCorroborationOptions(
    effectiveParsed.objectTypes,
    memoryItemMatchesObjectType
  )
  const bridgeOpts = {
    ...(deliveryCorroboration.bridgeTerms.length > 0
      ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
      : {}),
    ...(objectTypeOpts ?? {})
  }
  const keywordDeliveryDf = buildContentTermDocumentFrequency(
    items,
    deliveryCorroboration.contentTerms,
    deliveryCorroboration.bridgeTerms
  )
  const corroborationOpts = {
    ...bridgeOpts,
    termDocumentFrequency: keywordDeliveryDf.termDocumentFrequency,
    corpusDocumentCount: keywordDeliveryDf.corpusDocumentCount
  }
  const withPairs = options?.skipOutcomePairs
    ? matches
    : await applyStoredOutcomePairsToMatches(matches, pairClue, {
        contentTerms: deliveryCorroboration.contentTerms
      })
  let corroborated = filterMatchesByContentTermCorroboration(
    withPairs,
    deliveryCorroboration.contentTerms,
    options?.noteMatches,
    corroborationOpts
  )
  // I2：pairs 后再收口 exclude（与 Hybrid 主路径同规；防二次交付漏滤）
  corroborated = filterMatchesByExcludeContentTerms(
    corroborated,
    effectiveParsed.excludeContentTerms
  )
  corroborated = filterMatchesByExcludeObjectTypes(
    corroborated,
    effectiveParsed.excludeObjectTypes,
    memoryItemMatchesObjectType
  )
  // A 层条件 boost：Omnibox / 行为偏好不走；无条件时原样
  const withConditionBoosts =
    options?.behaviorProfile === 'omnibox' ||
    !options?.conditions ||
    options.conditions.length === 0
      ? corroborated
      : applySessionConditionBoosts(corroborated, options.conditions, {
          currentTurn: options.conditionTurn ?? 0,
          ...(nowMs !== undefined ? { nowMs } : {}),
          ...(effectiveParsed.timeRange ? { timeRange: effectiveParsed.timeRange } : {})
        })
  const keywordLeader = detectSaneKeywordLeader(
    withConditionBoosts.map(m => ({ id: m.item.id, score: m.score }))
  )
  // 降级交付门与 Hybrid 主路径同参：typeAnchor 硬门 + 硬门口径类型判定（禁止漏参复活异类）
  const hardGateClue = effectiveParsed.raw || displayClue
  const typeAnchor = effectiveParsed.typeAnchor
  const applyHardGate = Boolean(
    typeAnchor && shouldApplyTypeHardGate(typeAnchor, hardGateClue, effectiveParsed)
  )
  const firmMediaTypes = firmMediaHardGateTypes(effectiveParsed, hardGateClue)
  const keywordBuilt = buildRecallResult(displayClue, withConditionBoosts, {
    contentTerms: deliveryCorroboration.contentTerms,
    ...(deliveryCorroboration.bridgeTerms.length > 0
      ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
      : {}),
    ...(options?.noteMatches ? { noteMatches: options.noteMatches } : {}),
    ...(objectTypeOpts ?? {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(firmMediaTypes.length > 0 ? { firmMediaTypes } : {}),
    // J6 / 1-102-4：升维或 firm 媒体类型时即使去锚也须透传硬门判定器，供载体过滤回落
    ...(applyHardGate ||
    firmMediaTypes.length > 0 ||
    effectiveParsed.dialogOperators?.includes('ascend_widen')
      ? { matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate }
      : {}),
    typeHardGateApplied: applyHardGate,
    ...(effectiveParsed.dialogOperators?.includes('ascend_widen') ? { ascendWiden: true } : {}),
    termDocumentFrequency: keywordDeliveryDf.termDocumentFrequency,
    corpusDocumentCount: keywordDeliveryDf.corpusDocumentCount,
    ...(effectiveParsed.noteHint === true ? { noteHint: true } : {}),
    ...(base.topic
      ? {
          topic: {
            displayName: base.topic.displayName,
            tokens: base.topic.tokens
          }
        }
      : {})
  })
  const keywordResult = injectTopic(keywordBuilt, effectiveParsed)
  const keywordItemsInventory = import.meta.env.DEV
    ? buildBridgeCorroborationItemsInventory({
        items,
        itemsSource: options?.itemsSource ?? 'unknown'
      })
    : null
  recordBridgeCorroborationObservation({
    contentTerms: deliveryCorroboration.contentTerms,
    bridgeTerms: deliveryCorroboration.bridgeTerms,
    candidates: withConditionBoosts,
    result: keywordResult,
    ...(objectTypeOpts ?? {}),
    ...(options?.noteMatches ? { noteMatches: options.noteMatches } : {}),
    poolSourceCounts: countBridgeCorroborationPoolSources({
      keywordMatches: withConditionBoosts
    }),
    ...(keywordItemsInventory ?? {}),
    termDocumentFrequency: keywordDeliveryDf.termDocumentFrequency,
    corpusDocumentCount: keywordDeliveryDf.corpusDocumentCount,
    // 同轮关键词降级：合并保留 hybrid 早退 cos/原因，禁止整键抹掉
    mergeHybridObservation: true
  })
  return {
    result: keywordResult,
    effectiveParsed,
    timeSoftReopen,
    keywordLeader
  }
}

/** DEV：Hybrid 早退占位结果（只喂观测快照；不改交付）。 */
function hybridAbortPlaceholderResult(displayClue: string, parsed: ParsedRecallClue): RecallResult {
  return {
    outcome: 'no_match',
    topPick: null,
    alsoPossible: [],
    totalRankedCount: 0,
    clue: displayClue,
    parsed,
    emptyKind: 'unconstrained',
    relatedGuess: null
  }
}

/**
 * 从 embed 抛错提取可判别子信息（聚合枚举；禁止线索原文）。
 * I3：failureKind / status / code / cause 至少保留能拿到的字段。
 */
function extractQueryEmbedErrorInfo(error: unknown): HybridQueryEmbedErrorInfo | undefined {
  const out: HybridQueryEmbedErrorInfo = {}
  if (error instanceof WorkerApiError) {
    if (error.failureKind) {
      out.failureKind = error.failureKind
    }
    if (error.status !== undefined) {
      out.status = error.status
    }
    out.code = error.code
    if (typeof error.cause === 'string' && error.cause.trim()) {
      out.cause = error.cause.trim()
    }
  } else if (error instanceof FetchFailureError) {
    out.failureKind = error.failureKind
    if (error.status !== undefined) {
      out.status = error.status
    }
  } else if (error instanceof Error && error.message.trim()) {
    // 兜底：裸 Error.message 作 code（如测试桩）；仍禁止任何线索原文
    out.code = error.message.trim().slice(0, 64)
  }
  if (
    out.failureKind === undefined &&
    out.status === undefined &&
    out.code === undefined &&
    out.cause === undefined
  ) {
    return undefined
  }
  return out
}

/**
 * DEV：Hybrid 早退写判定记录（原因枚举 + 可选 cos 全表/分布）。
 * 生产 no-op；零召回行为变更。
 */
function recordHybridAbortObservation(input: {
  displayClue: string
  parsed: ParsedRecallClue
  reason: HybridRecallAbortReason
  queryEmbedDetail?: HybridQueryEmbedNullDetail
  queryEmbedError?: HybridQueryEmbedErrorInfo
  items?: readonly MemoryItem[]
  itemsSource?: BridgeCorroborationItemsSource
  cosineById?: ReadonlyMap<string, number>
  semanticPoolIds?: ReadonlySet<string>
  keywordMatches?: readonly RecallMatch[]
  semanticMatches?: readonly RecallMatch[]
}): void {
  const deliveryCorroboration = corroborationTermsFromParsed(input.parsed)
  const inventory =
    input.items && import.meta.env.DEV
      ? buildBridgeCorroborationItemsInventory({
          items: input.items,
          itemsSource: input.itemsSource ?? 'unknown'
        })
      : null
  const semanticCosTable =
    input.cosineById && input.items && import.meta.env.DEV
      ? buildBridgeCorroborationSemanticCosTable({
          items: input.items,
          cosineById: input.cosineById,
          semanticPoolIds: input.semanticPoolIds ?? new Set()
        })
      : undefined
  const semanticCosSummary =
    input.cosineById && import.meta.env.DEV
      ? buildBridgeCorroborationSemanticCosSummary({ cosineById: input.cosineById })
      : undefined
  recordBridgeCorroborationObservation({
    contentTerms: deliveryCorroboration.contentTerms,
    bridgeTerms: deliveryCorroboration.bridgeTerms,
    candidates: [],
    result: hybridAbortPlaceholderResult(input.displayClue, input.parsed),
    hybridAbortReason: input.reason,
    ...(input.queryEmbedDetail ? { queryEmbedDetail: input.queryEmbedDetail } : {}),
    ...(input.queryEmbedError ? { queryEmbedError: input.queryEmbedError } : {}),
    ...(semanticCosTable ? { semanticCosTable } : {}),
    ...(semanticCosSummary ? { semanticCosSummary } : {}),
    ...(inventory ?? {}),
    poolSourceCounts: countBridgeCorroborationPoolSources({
      ...(input.keywordMatches ? { keywordMatches: input.keywordMatches } : {}),
      ...(input.semanticMatches ? { semanticMatches: input.semanticMatches } : {})
    })
  })
}

// Omnibox 路径：无联网向量兜底（ADR-007 · 完全本地）

/**
 * 对已打分的 keyword / semantic 池做时间筛 → RRF → 页上下文（boost/restrict）。
 * 供 L2 消融评测在**预计算向量**下复用同一融合段；不改变算法。
 */
export function fuseKeywordAndSemanticPools(input: {
  keywordMatches: RecallMatch[]
  semanticMatches: RecallMatch[]
  parsed: ParsedRecallClue
  pageContextMode?: PageContextMode
  currentTabDomain?: string
  /** 死链罚 map：语义-only 在 fuse 补罚；关键词池 id 已在打分层扣过，跳过。 */
  linkStatusByItemId?: ReadonlyMap<string, RecallLinkStatusHint>
  /** A 层会话条件；加权 boost，永不硬过滤。 */
  conditions?: readonly ScoredCondition[]
  /** 当前轮次（相关度衰减）；缺省 = 0 */
  conditionTurn?: number
  /** T3：时间硬筛 / 条件 boost 的 reference now */
  nowMs?: number
}): RecallMatch[] {
  return fuseScoredPools(input)
}

/** 对已打分的 keyword / semantic 池做时间筛 → RRF → 页上下文（boost/restrict）。 */
function fuseScoredPools(input: {
  keywordMatches: RecallMatch[]
  semanticMatches: RecallMatch[]
  parsed: ParsedRecallClue
  pageContextMode?: PageContextMode
  currentTabDomain?: string
  /** 死链罚：仅对语义-only 候选补（keyword 池 id 已在打分层扣过）。 */
  linkStatusByItemId?: ReadonlyMap<string, RecallLinkStatusHint>
  /** A 层会话条件；加权 boost，永不硬过滤。 */
  conditions?: readonly ScoredCondition[]
  /** 当前轮次（相关度衰减）；缺省 = 0 */
  conditionTurn?: number
  /** T3：时间硬筛 / 条件 boost 的 reference now */
  nowMs?: number
}): RecallMatch[] {
  const fuseNowMs = input.nowMs ?? Date.now()
  const keywordTimed = filterMatchesByParsedTimeRange(input.keywordMatches, input.parsed, fuseNowMs)
  const semanticTimed = filterMatchesByParsedTimeRange(
    input.semanticMatches,
    input.parsed,
    fuseNowMs
  )
  if (semanticTimed.length === 0 && keywordTimed.length === 0) {
    return []
  }
  // 无语义时仍可用关键词池（供佐证门 / soft 回退）
  const keywordOrder = keywordTimed.map(match => match.item.id)
  const semanticOrder = semanticTimed.map(match => match.item.id)
  const lists = [keywordOrder, semanticOrder].filter(list => list.length > 0)
  if (lists.length === 0) {
    return []
  }
  const fusedIds = sortIdsByRrf(lists)
  const byId = new Map(keywordTimed.map(match => [match.item.id, match]))
  for (const match of semanticTimed) {
    const existing = byId.get(match.item.id)
    if (!existing) {
      byId.set(match.item.id, match)
      continue
    }
    byId.set(match.item.id, {
      ...existing,
      score: Math.max(existing.score, match.score),
      matchedFields: existing.matchedFields.includes('embedding')
        ? existing.matchedFields
        : [...existing.matchedFields, 'embedding']
    })
  }

  const fusedMatches: RecallMatch[] = []
  fusedIds.forEach((id, index) => {
    const base = byId.get(id)
    if (!base) {
      return
    }
    const rrfBoost = Math.max(0, 40 - index)
    fusedMatches.push({
      ...base,
      score: base.score + rrfBoost,
      matchedFields: base.matchedFields.includes('hybridRrf')
        ? base.matchedFields
        : [...base.matchedFields, 'hybridRrf']
    })
  })

  const keywordScoreOrder = [...keywordTimed].sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score
    }
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  const guardedFused = preferKeywordLeaderInHybridFusion(
    fusedMatches.map(match => ({
      id: match.item.id,
      score: match.score,
      match
    })),
    keywordScoreOrder.map(match => ({
      id: match.item.id,
      score: match.score,
      match
    }))
  ).map(entry => {
    const base = entry.match
    if (base.score === entry.score) {
      return base
    }
    return { ...base, score: entry.score }
  })

  const withPageContext = applyPageContextToMatches(
    guardedFused.map(match => applyParsedClueScoreBoosts(match, input.parsed, fuseNowMs)),
    {
      pageContextMode: input.pageContextMode ?? 'none',
      currentTabDomain: input.currentTabDomain
    }
  )
  // 语义-only 候选未走 keyword 打分：在 fuse 后补死链罚（跳过 keyword 池已扣 id；D-5）
  const keywordScoredIds = new Set(input.keywordMatches.map(match => match.item.id))
  const withStale = applyStalePenaltiesToMatches(
    withPageContext,
    input.linkStatusByItemId,
    'default',
    keywordScoredIds
  )
  withStale.sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score
    }
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  // A 层条件可信度：加权 boost，永不硬过滤（行为偏好路径不走本函数）
  const afterConditions =
    input.conditions && input.conditions.length > 0
      ? applySessionConditionBoosts(withStale, input.conditions, {
          currentTurn: input.conditionTurn ?? 0,
          nowMs: fuseNowMs,
          ...(input.parsed.timeRange ? { timeRange: input.parsed.timeRange } : {})
        })
      : withStale

  // 语义 Top-N 位次保护：等权 RRF 后按语义序抬升；词面领先者占首位时不挤掉
  const reservedHeadId = isKeywordLeaderProtected(
    keywordScoreOrder.map(match => ({ id: match.item.id, score: match.score }))
  )
  const semanticScoreOrder = [...semanticTimed]
  const lifted = liftSemanticTopInHybridFusion(
    afterConditions.map(match => ({
      id: match.item.id,
      score: match.score,
      match
    })),
    semanticScoreOrder.map(match => ({
      id: match.item.id,
      score: match.score,
      match
    })),
    reservedHeadId ? { reservedHeadId } : {}
  )
  return lifted.map(entry => {
    const base = entry.match
    if (base.score === entry.score) {
      return base
    }
    return { ...base, score: entry.score }
  })
}

function collectWeakCandidateTitles(result: RecallResult): string[] {
  const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
  return pool.slice(0, 3).map(match => {
    const display = getMemoryItemDisplay(match.item, () => '')
    return display.title || display.excerpt || display.subtitle || match.item.id
  })
}

/** 宽邻域 top_pick 或 need_a_clue 才尝试 LLM 润色（窄 top_pick 省配额）。 */
function shouldPolishFramingWithLlm(result: RecallResult): boolean {
  if (!result.recallFraming?.facts || result.recallFraming.facts.kind !== 'candidates') {
    return false
  }
  // 裁决超时/降级：禁止再 LLM 润色成强档宣称
  if (
    result.rerankStatus === 'llm_adjudicate_timeout' ||
    result.rerankStatus === 'llm_adjudicate_degraded'
  ) {
    return false
  }
  // 行为偏好：始终允许润色（需点名 top1 + 依据）
  if (result.behaviorPreference && result.outcome === 'top_pick') {
    return true
  }
  if (result.outcome === 'need_a_clue') {
    return result.topPick !== null || result.alsoPossible.length > 0
  }
  if (result.outcome === 'top_pick') {
    return result.totalRankedCount >= COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED
  }
  return false
}

/**
 * Phase B：LLM 润色 P1–P5；P6 计数仍规则拼接；芯片仅 need_a_clue。
 * 失败静默降级 rules framing。
 */
async function attachRecallFramingLlmPolish(
  result: RecallResult,
  input: {
    complete: NonNullable<ReturnType<typeof getClueLlmCompleter>>
    completeDetailed?: NonNullable<ReturnType<typeof getClueLlmCompleterDetailed>>
    clue: string
    parsed: ParsedRecallClue
    trace: ReturnType<typeof createRecallFlowTrace>
    replyLanguage: StickyReplyLanguage
    translate: TranslateFn
  }
): Promise<RecallResult> {
  if (!shouldPolishFramingWithLlm(result) || !result.recallFraming) {
    return result
  }

  const facts = result.recallFraming.facts
  const rulesBaseline = result.behaviorPreference
    ? renderBehaviorPreferenceRulesBaseline(result.behaviorPreference, input.translate) ||
      renderRecallFramingRulesBody(facts, input.translate)
    : renderRecallFramingRulesBody(facts, input.translate)

  try {
    const mapped = await completeRecallFramingNlgWithLlm({
      clue: input.clue,
      parsed: input.parsed,
      outcome: result.outcome,
      facts,
      rulesBaseline,
      weakCandidateTitles: collectWeakCandidateTitles(result),
      ...(result.behaviorPreference ? { behaviorPreference: result.behaviorPreference } : {}),
      complete: input.complete,
      ...(input.completeDetailed ? { completeDetailed: input.completeDetailed } : {}),
      trace: input.trace,
      replyLanguage: input.replyLanguage
    })

    // 行为偏好：抛光必须点名 top1 域名；否则丢弃润色，保留规则基线（含次数/时间依据）
    if (result.behaviorPreference) {
      const topDomain =
        result.behaviorPreference.candidates[
          result.behaviorPreference.shownOffset
        ]?.domain?.trim() ?? ''
      if (topDomain && !mapped.text.includes(topDomain)) {
        input.trace('info', 'LLM Framing：行为润色缺 top 域名，回退规则基线', {
          topDomain,
          polishedPreview: mapped.text.slice(0, 120)
        })
        return result
      }
    }

    const countsPart =
      facts.kind === 'candidates' ? renderRecallFramingCounts(facts, input.translate) : ''
    const text = joinRecallFramingSentences(countsPart ? [mapped.text, countsPart] : [mapped.text])

    // P0：邻域过窄 / 无切割力 → 不挂 LLM 芯片（气泡润色仍保留）
    const gatedSuggestions = filterRecallFollowUpChipsByCutPower(mapped.suggestions, result)
    if (mapped.suggestions.length > 0 && gatedSuggestions.length === 0) {
      input.trace('info', 'LLM 芯片：门禁清空（邻域过窄或无切割力）', {
        before: mapped.suggestions.length,
        candidateCount: countRecallFollowUpChipEligibleCandidates(result)
      })
    }

    return {
      ...result,
      recallFraming: {
        source: 'llm',
        text,
        facts
      },
      ...(gatedSuggestions.length > 0
        ? {
            assistantFollowUp: {
              source: 'llm' as const,
              text: '',
              suggestions: gatedSuggestions
            }
          }
        : {})
    }
  } catch (error) {
    input.trace('warn', 'LLM Framing：失败，降级规则模板', {
      outcome: result.outcome,
      error: error instanceof Error ? error.message : String(error)
    })
    return result
  }
}

/**
 * §7.1：无 LLM 芯片时挂环境弱芯片（有信号才出）。
 * - need_a_clue：可挂
 * - top_pick 且 N 未达宽邻域门槛：可挂（窄结果；与 Narrow placeholder 不抢）
 * - top_pick 宽邻域：不挂，留给动态 Narrow placeholder
 * 有 LLM suggestions → 不抢主。
 */
function attachEnvironmentFollowUpIfNeeded(
  result: RecallResult,
  input: {
    clue: string
    trace: ReturnType<typeof createRecallFlowTrace>
  }
): RecallResult {
  if (result.outcome === 'no_match') {
    return result
  }
  const hasCandidates =
    result.topPick !== null || result.alsoPossible.length > 0 || result.totalRankedCount > 0
  if (!hasCandidates) {
    return result
  }
  if (
    result.outcome === 'top_pick' &&
    result.totalRankedCount >= COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED
  ) {
    input.trace('info', '环境芯片：宽邻域 top_pick，留给 Narrow placeholder', {
      rankedTotalCount: result.totalRankedCount
    })
    return result
  }
  if (result.assistantFollowUp?.suggestions && result.assistantFollowUp.suggestions.length > 0) {
    input.trace('info', '环境芯片：已有 LLM 芯片，跳过', {
      llmChipCount: result.assistantFollowUp.suggestions.length
    })
    return result
  }

  const candidateCount = countRecallFollowUpChipEligibleCandidates(result)
  if (!shouldOfferRecallFollowUpChips(candidateCount)) {
    input.trace('info', '环境芯片：邻域过窄，跳过', { candidateCount })
    return result
  }

  // 当前站已迁 composer 页上下文；此处仅刚存/刚打开（有信号才挂）
  const specs = buildEnvironmentRecallSuggestions({
    clueText: input.clue
  })
  if (specs.length === 0) {
    input.trace('info', '环境芯片：无可用信号')
    return result
  }

  const suggestions = specs.map(spec => ({
    id: spec.id,
    label: t(spec.labelKey),
    // 填入线索走 valueKey（en 小写 surface；zh 中文线索）
    value: t(spec.valueKey)
  }))
  input.trace('info', '环境芯片：已挂弱芯片', {
    ids: suggestions.map(item => item.id),
    outcome: result.outcome,
    rankedTotalCount: result.totalRankedCount
  })

  return {
    ...result,
    assistantFollowUp: {
      source: 'environment',
      // 气泡仍用 UI 静态文案；空 text 时 Side Panel 回退 formatRankedReplyText
      text: result.assistantFollowUp?.text ?? '',
      suggestions
    }
  }
}

function collectPoolMatches(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

function matchToNarrowExampleSource(match: RecallMatch): NarrowExampleSource {
  const display = getMemoryItemDisplay(match.item, () => '')
  return {
    itemKind: match.item.type === 'bookmark' ? 'bookmark' : 'text_excerpt',
    title: display.title,
    subtitle: display.subtitle,
    url: display.url,
    ...(display.excerpt !== undefined ? { excerpt: display.excerpt } : {}),
    ...(display.note !== undefined ? { note: display.note } : {})
  }
}

/**
 * 宽邻域且无芯片时：抽取 grounded Narrow 举例；有 completer 则仅润色展示形态。
 * 失败静默回退原词；有芯片让位时跳过（placeholder 走 Neutral）。
 * Gap 2：topicTerms 存在时，Narrow 举例末尾追加独立 topic 示例。
 */
async function attachComposerNarrowExamplesIfNeeded(
  result: RecallResult,
  input: {
    clue: string
    /** 解析结果（含 topic），用于注入 topicTerms 独立示例（Gap 2）。 */
    parsed: ParsedRecallClue
    complete?: NonNullable<ReturnType<typeof getClueLlmCompleter>>
    trace: ReturnType<typeof createRecallFlowTrace>
  }
): Promise<RecallResult> {
  if (result.outcome !== 'top_pick' && result.outcome !== 'need_a_clue') {
    return result
  }
  if (result.totalRankedCount < COMPOSER_PLACEHOLDER_NARROW_MIN_RANKED) {
    input.trace('info', 'Narrow 举例：邻域未达宽门槛，跳过', {
      rankedTotalCount: result.totalRankedCount
    })
    return result
  }
  if (result.assistantFollowUp?.suggestions && result.assistantFollowUp.suggestions.length > 0) {
    input.trace('info', 'Narrow 举例：已有芯片让位，跳过', {
      chipCount: result.assistantFollowUp.suggestions.length
    })
    return result
  }

  const sources = collectPoolMatches(result).map(matchToNarrowExampleSource)
  const selected = extractComposerNarrowExamples({
    candidates: sources,
    clueText: input.clue,
    // Gap 2：注入 topicTerms 使函数返回末尾追加独立 topic 示例
    ...(input.parsed.topic?.terms ? { topicTerms: input.parsed.topic.terms } : {})
  })
  if (selected.length === 0) {
    input.trace('info', 'Narrow 举例：抽不出合格词')
    return result
  }

  let examples = selected
  if (input.complete) {
    const corpusTexts = sources.flatMap(source =>
      [source.title, source.subtitle, source.url, source.excerpt ?? '', source.note ?? ''].filter(
        Boolean
      )
    )
    const candidateTextPreviews = sources
      .slice(0, 6)
      .map(source =>
        [source.title, source.subtitle, source.excerpt ?? '']
          .filter(Boolean)
          .join(' · ')
          .slice(0, 120)
      )
      .filter(Boolean)
    try {
      // 已知权衡：Narrow 润色与 Framing 等并行 LLM 可能同轮双计 hosted 配额（竞态）；
      // 不改计数实现，记为已知取舍（Batch C2 / Antigravity P3）。
      examples = await completeComposerNarrowExamplePolishWithLlm({
        selectedExamples: selected,
        candidateTextPreviews,
        candidateCorpusTexts: corpusTexts,
        complete: input.complete,
        trace: input.trace
      })
      input.trace('info', 'Narrow 举例：LLM 润色完成', {
        selected,
        examples
      })
    } catch (error) {
      input.trace('warn', 'Narrow 举例：LLM 润色失败，回退选定原词', {
        error: error instanceof Error ? error.message : String(error),
        selected
      })
      examples = selected
    }
  } else {
    input.trace('info', 'Narrow 举例：无 completer，使用选定原词', {
      selected
    })
  }

  return {
    ...result,
    composerNarrowExamples: examples
  }
}

/**
 * Hybrid 纯函数融合：关键词池 + 语义近邻 → ADR-011 时间筛 → RRF → 词面保护 → 佐证门 → 时间 soft 回退。
 *
 * 公开暴露：Hybrid eval (`run-hybrid-eval`) 直接复用，避免在测试里复刻整段 RRF 逻辑。
 * 不依赖 Chrome / IndexedDB；唯一外部 IO 是 `requestWorkerEmbeddings`（CI 用 vi.mock 替身）。
 *
 * @returns null 表示任一路（关键词 / 语义）佐证后都空，回退到关键词主路径；
 *          非 null 时 `effectiveParsed` 可能因时间 soft 回退而与入参 `parsed` 不同。
 */
export async function fuseHybridMatches(input: {
  displayClue: string
  /** 与会话 Outcome 对指纹对齐（通常为 merge.effectiveRaw） */
  pairClue: string
  items: Awaited<ReturnType<typeof memoryItemService.list>>
  filterClue: string
  parsed: ParsedRecallClue
  /** embedding 请求文本 */
  clueEmbeddingText: string
  /**
   * 可选：已算好的查询向量（Phase 4.1 语义命题匹配提前获取后复用）。
   * 有则不再请求 Worker；无则照旧 embed。
   */
  queryVector?: number[] | null
  /**
   * 单轮 Recall 内同文本 embed 只发一次（失败也缓存结构化结果）；有则优先于内联 Worker 调用。
   * I1：失败须带可判别 detail，不得把已知故障段折叠成裸 null。
   */
  requestQueryEmbedding?: (text: string) => Promise<QueryEmbeddingAttemptResult>
  /** §7.1 页上下文；缺省 none（不静默同域加成） */
  pageContextMode?: PageContextMode
  currentTabDomain?: string
  trace: ReturnType<typeof createRecallFlowTrace>
  /** 命题命中集（Phase 4）；由 recallWithClue 传入。 */
  noteMatches?: NoteMatchSet
  /** 死链巡检；Side Panel 轨。 */
  linkStatusByItemId?: ReadonlyMap<string, RecallLinkStatusHint>
  /** A 层会话条件；加权 boost，永不硬过滤。 */
  conditions?: readonly ScoredCondition[]
  /** 当前轮次（相关度衰减）。 */
  conditionTurn?: number
  /**
   * harness / sweep 门槛覆盖（产品路径勿传；默认保持生产常量）。
   * - minScore：关键词纳入候选最低分
   * - topPickMinScore：outcome gate（top_pick vs need_a_clue）
   * - semanticNeighborLimit：语义近邻 K（keyword 非空时）
   */
  evalOverrides?: {
    minScore?: number
    topPickMinScore?: number
    semanticNeighborLimit?: number
  }
  /** DEV：listForKeywordRecall 来源（仅观测；不改交付） */
  itemsSource?: BridgeCorroborationItemsSource
  /** DEV 死因：理解层原始 intent（Gate A+ 改判前） */
  rawIntent?: RecallClueIntent | null
  /** DEV 死因：Gate A+ 结果枚举（short_circuit / bypass_vault_hit / …） */
  gateA?: string | null
  /** T3：判定链固定 reference now */
  nowMs?: number
}): Promise<{
  result: RecallResult
  effectiveParsed: ParsedRecallClue
  timeSoftReopen: boolean
  keywordLeader: SaneKeywordLeaderSignal
  /** 纠错轮5：ascend 相对池快照，供裁决判空后回落（非 ascend 为 null）。 */
  ascendRelativeFallback: RecallResult | null
} | null> {
  // 代际须在读 accessToken 之前捕获
  const hybridEmbedEpochAtStart = getSessionEpoch()
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    input.trace('info', 'Hybrid：无登录态，跳过向量融合')
    recordHybridAbortObservation({
      displayClue: input.displayClue,
      parsed: input.parsed,
      reason: 'no_token',
      items: input.items,
      ...(input.itemsSource ? { itemsSource: input.itemsSource } : {})
    })
    return null
  }

  const retrievalTerms = retrievalContentTerms(input.parsed)
  const deliveryCorroboration = corroborationTermsFromParsed(input.parsed)
  const hybridCorpusDistinctiveness = buildContentTermDocumentFrequency(
    input.items,
    deliveryCorroboration.contentTerms,
    deliveryCorroboration.bridgeTerms
  )
  const objectTypeOpts = withObjectTypeCorroborationOptions(
    input.parsed.objectTypes,
    memoryItemMatchesObjectType
  )
  const bridgeOpts = {
    ...(deliveryCorroboration.bridgeTerms.length > 0
      ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
      : {}),
    ...(objectTypeOpts ?? {})
  }
  const evalOverrides = input.evalOverrides

  // 先全量打分再折叠到 Hybrid 关键词池，避免重复书签占满 HYBRID_KEYWORD_POOL
  const keywordScored = collapseRecallMatches(
    filterKeywordMatchesBeforeCollapse(input.items, input.filterClue, {
      ...(input.noteMatches ? { noteMatches: input.noteMatches } : {}),
      ...(input.linkStatusByItemId ? { linkStatusByItemId: input.linkStatusByItemId } : {}),
      ...(evalOverrides?.minScore === undefined ? {} : { minScore: evalOverrides.minScore }),
      ...(deliveryCorroboration.bridgeTerms.length > 0
        ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
        : {})
    })
      .map(match => applyParsedClueScoreBoosts(match, input.parsed, input.nowMs ?? Date.now()))
      .filter(match => !isGenericOnlyHitAgainstSpecificClue(input.filterClue, match.item)),
    { limit: HYBRID_KEYWORD_POOL, noteMatchTerms: retrievalTerms }
  )

  // 异模型/缺模型不入语义池（同维亦禁 cos）；关键词路不受影响
  const embeddedCandidates = input.items.flatMap(item => {
    const embedding = item.clues.embedding
    if (!Array.isArray(embedding) || embedding.length === 0) {
      return []
    }
    if (item.clues.embeddingModel !== WORKER_EMBEDDING_MODEL) {
      return []
    }
    return [{ id: item.id, embedding }]
  })
  if (embeddedCandidates.length === 0) {
    input.trace('info', 'Hybrid：扫描集无 embedding，跳过融合')
    recordHybridAbortObservation({
      displayClue: input.displayClue,
      parsed: input.parsed,
      reason: 'no_embedded',
      items: input.items,
      ...(input.itemsSource ? { itemsSource: input.itemsSource } : {})
    })
    return null
  }

  const recordQueryEmbedNull = (
    detail: HybridQueryEmbedNullDetail,
    embedError?: HybridQueryEmbedErrorInfo
  ): void => {
    recordHybridAbortObservation({
      displayClue: input.displayClue,
      parsed: input.parsed,
      reason: 'query_embed_null',
      queryEmbedDetail: detail,
      ...(embedError ? { queryEmbedError: embedError } : {}),
      items: input.items,
      ...(input.itemsSource ? { itemsSource: input.itemsSource } : {})
    })
  }

  let queryVector: number[]
  if (input.queryVector != null) {
    if (input.queryVector.length === 0) {
      recordQueryEmbedNull('empty_vector')
      return null
    }
    queryVector = input.queryVector
  } else if (input.requestQueryEmbedding) {
    // I1：注入路径透传结构化失败 detail，不得再整段折叠为 request_null
    const attempt = await input.requestQueryEmbedding(input.clueEmbeddingText)
    if (!attempt.ok) {
      recordQueryEmbedNull(attempt.detail, attempt.embedError)
      return null
    }
    if (!attempt.vector.length) {
      recordQueryEmbedNull('empty_vector')
      return null
    }
    queryVector = attempt.vector
  } else {
    const settings = await getUserSettings()
    if (!settings.aiFeaturesEnabled) {
      input.trace('info', 'embed：AI 已关，跳过 Worker 调用', { site: 'hybrid_clue' })
      recordQueryEmbedNull('ai_off')
      return null
    }
    if (!readBrowserOnline()) {
      input.trace('info', 'embed：浏览器离线，跳过 Worker 调用', { site: 'hybrid_clue' })
      recordQueryEmbedNull('offline')
      return null
    }
    // Recall 不预查 hosted quota：直接发 embed，靠响应错误 trip 熔断（省一轮往返）
    const gate = await gateWorkerEmbedRequest({
      accessToken,
      allowNetworkPrecheck: false
    })
    if (!gate.allow) {
      input.trace('info', 'embed 熔断开启，跳过 Worker 调用', {
        reason: gate.reason,
        site: 'hybrid_clue'
      })
      recordQueryEmbedNull('circuit_open')
      return null
    }
    try {
      const embed = await requestWorkerEmbeddings(accessToken, [input.clueEmbeddingText])
      const vector = embed.embeddings[0]
      if (!vector?.length) {
        recordQueryEmbedNull('empty_vector')
        return null
      }
      queryVector = vector
    } catch (error) {
      tripEmbedQuotaBreakerFromError(accessToken, error, hybridEmbedEpochAtStart)
      input.trace('info', 'Hybrid：clue embed 失败，降级关键词', {
        error: error instanceof Error ? error.message : String(error)
      })
      recordQueryEmbedNull('embed_error', extractQueryEmbedErrorInfo(error))
      return null
    }
  }

  const itemsById = new Map(input.items.map(item => [item.id, item]))
  // 实验二修复（2026-09-20）：keyword miss 时扩大 semantic 候选 K，避免 rank > 24 假空。
  // hybrid 路径的极端 case 保护：keyword miss + semantic rank > 24 → 永远不进入 RRF。
  // 仅扩大 limit；cos 计算本就对全部 embeddedCandidates 全量计算，无新增性能成本。
  const semanticLimit =
    keywordScored.length === 0
      ? HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED
      : (evalOverrides?.semanticNeighborLimit ?? HYBRID_SEMANTIC_NEIGHBOR_LIMIT)
  // 先全量过门槛排序，再按类型硬门预留近邻；similarity 表供强语义 / 纯语义出口。
  const rankedSemanticAll = rankIdsByCosineToQuery(queryVector, embeddedCandidates, {
    limit: Math.max(embeddedCandidates.length, semanticLimit),
    minSimilarity: HYBRID_MIN_COSINE_SIMILARITY
  })
  const semanticSimilarityById = new Map(
    rankedSemanticAll.map(neighbor => [neighbor.id, neighbor.similarity] as const)
  )
  const typeAnchorForSemantic = input.parsed.typeAnchor
  const hardGateClueForSemantic = input.parsed.raw || input.displayClue
  const applyHardGateForSemantic = Boolean(
    typeAnchorForSemantic &&
    shouldApplyTypeHardGate(typeAnchorForSemantic, hardGateClueForSemantic, input.parsed)
  )
  const firmMediaForSemantic = firmMediaHardGateTypes(input.parsed, hardGateClueForSemantic)
  const preferTypesForSemantic = [
    ...new Set([
      ...(applyHardGateForSemantic && typeAnchorForSemantic ? [typeAnchorForSemantic] : []),
      ...firmMediaForSemantic
    ])
  ]
  const typePreferIds =
    preferTypesForSemantic.length > 0
      ? new Set(
          input.items
            .filter(item =>
              preferTypesForSemantic.some(type =>
                memoryItemMatchesObjectTypeForHardGate(item, type)
              )
            )
            .map(item => item.id)
        )
      : undefined
  const semanticNeighbors = selectSemanticNeighborsForHybrid({
    ranked: rankedSemanticAll,
    limit: semanticLimit,
    ...(typePreferIds && typePreferIds.size > 0 ? { preferItemIds: typePreferIds } : {})
  })
  const strongSemanticItemIds = strongSemanticItemIdsFromSimilarity(semanticSimilarityById)
  const corroborationBridgeOpts = {
    ...bridgeOpts,
    termDocumentFrequency: hybridCorpusDistinctiveness.termDocumentFrequency,
    corpusDocumentCount: hybridCorpusDistinctiveness.corpusDocumentCount,
    ...(strongSemanticItemIds.size > 0 ? { strongSemanticItemIds } : {})
  }
  // 纯语义出口四重锁：在线 completer 裁决可用才开
  const allowPureSemanticDelivery = getClueLlmCompleter() != null
  const semanticScored = semanticNeighbors.flatMap(neighbor => {
    const item = itemsById.get(neighbor.id)
    if (!item) {
      return []
    }
    return [
      applyParsedClueScoreBoosts(
        {
          item,
          score: scoreFromCosineSimilarity(neighbor.similarity),
          matchedFields: ['embedding']
        },
        input.parsed,
        input.nowMs ?? Date.now()
      )
    ]
  })

  // 全池 cos（含低于门槛）；pool_empty / soft 早退可读目标真实 cos
  const fullCosineById = new Map<string, number>()
  for (const candidate of embeddedCandidates) {
    fullCosineById.set(candidate.id, cosineSimilarity(queryVector, candidate.embedding))
  }
  const semanticPoolIdsForObs = new Set(semanticNeighbors.map(neighbor => neighbor.id))

  if (semanticScored.length === 0 && keywordScored.length === 0) {
    input.trace('info', 'Hybrid：无关键词与语义候选，降级关键词路径')
    recordHybridAbortObservation({
      displayClue: input.displayClue,
      parsed: input.parsed,
      reason: 'pool_empty',
      items: input.items,
      ...(input.itemsSource ? { itemsSource: input.itemsSource } : {}),
      cosineById: fullCosineById,
      semanticPoolIds: semanticPoolIdsForObs,
      keywordMatches: keywordScored,
      semanticMatches: semanticScored
    })
    return null
  }

  const fuseWithParsed = (parsed: ParsedRecallClue): RecallMatch[] =>
    fuseScoredPools({
      keywordMatches: keywordScored,
      semanticMatches: semanticScored,
      parsed,
      pageContextMode: input.pageContextMode ?? 'none',
      ...(input.currentTabDomain !== undefined ? { currentTabDomain: input.currentTabDomain } : {}),
      ...(input.linkStatusByItemId ? { linkStatusByItemId: input.linkStatusByItemId } : {}),
      ...(input.conditions && input.conditions.length > 0
        ? { conditions: input.conditions, conditionTurn: input.conditionTurn ?? 0 }
        : {}),
      ...(input.nowMs !== undefined ? { nowMs: input.nowMs } : {})
    })

  let fused = fuseWithParsed(input.parsed)
  // Hybrid 排序：soft penalty 保留语义候选（contentTerms 误判不 hard-veto 正确近邻）。
  // soft 回退触发必须以**硬佐证**空为准——禁止用 soft 池长冒充「窗非空」导致假 no_match（诚实失败 P0）。
  // 交付仍经 buildRecallResult 硬滤；硬滤后空 → 诚实空（禁止降级关键词复活弱佐证）。
  let softRanked = softPenalizeMatchesByContentTermCorroboration(
    fused,
    deliveryCorroboration.contentTerms,
    input.noteMatches,
    corroborationBridgeOpts
  )
  // 明确排除硬过滤（与 keyword 同规；软佐证不保证排除，故此处硬切）
  softRanked = filterMatchesByExcludeContentTerms(softRanked, input.parsed.excludeContentTerms)
  softRanked = filterMatchesByExcludeObjectTypes(
    softRanked,
    input.parsed.excludeObjectTypes,
    memoryItemMatchesObjectType
  )
  const hardCorroboratedCount = filterMatchesByExcludeObjectTypes(
    filterMatchesByExcludeContentTerms(
      filterMatchesByContentTermCorroboration(
        fused,
        deliveryCorroboration.contentTerms,
        input.noteMatches,
        corroborationBridgeOpts
      ),
      input.parsed.excludeContentTerms
    ),
    input.parsed.excludeObjectTypes,
    memoryItemMatchesObjectType
  ).length
  let effectiveParsed = input.parsed
  let timeSoftReopen = false

  if (shouldAttemptTimeSoftReopen(input.parsed, hardCorroboratedCount)) {
    timeSoftReopen = true
    effectiveParsed = parsedClueForTimeSoftReopen(input.parsed)
    fused = fuseWithParsed(effectiveParsed)
    softRanked = softPenalizeMatchesByContentTermCorroboration(
      fused,
      deliveryCorroboration.contentTerms,
      input.noteMatches,
      corroborationBridgeOpts
    )
    softRanked = filterMatchesByExcludeContentTerms(softRanked, effectiveParsed.excludeContentTerms)
    softRanked = filterMatchesByExcludeObjectTypes(
      softRanked,
      effectiveParsed.excludeObjectTypes,
      memoryItemMatchesObjectType
    )
    input.trace('info', 'Hybrid：硬佐证空窗，已做一次时间 soft 回退', {
      afterSoftCount: softRanked.length,
      afterHardCount: filterMatchesByExcludeObjectTypes(
        filterMatchesByExcludeContentTerms(
          filterMatchesByContentTermCorroboration(
            fused,
            deliveryCorroboration.contentTerms,
            input.noteMatches,
            corroborationBridgeOpts
          ),
          effectiveParsed.excludeContentTerms
        ),
        effectiveParsed.excludeObjectTypes,
        memoryItemMatchesObjectType
      ).length
    })
  }

  // soft 池空（含 soft 回退后）：降级全库关键词，避免 HYBRID_KEYWORD_POOL 假空
  if (softRanked.length === 0) {
    input.trace('info', 'Hybrid：排序池空，降级关键词', {
      keywordCount: keywordScored.length,
      semanticCount: semanticScored.length,
      timeSoftReopen
    })
    recordHybridAbortObservation({
      displayClue: input.displayClue,
      parsed: input.parsed,
      reason: 'soft_pool_empty',
      items: input.items,
      ...(input.itemsSource ? { itemsSource: input.itemsSource } : {}),
      cosineById: fullCosineById,
      semanticPoolIds: semanticPoolIdsForObs,
      keywordMatches: keywordScored,
      semanticMatches: semanticScored
    })
    return null
  }

  const withPairs = await applyStoredOutcomePairsToMatches(softRanked, input.pairClue, {
    contentTerms: deliveryCorroboration.contentTerms
  })
  // 与上一步同源 soft penalty；交付硬滤在 buildRecallResult。
  let afterPairs = softPenalizeMatchesByContentTermCorroboration(
    withPairs,
    deliveryCorroboration.contentTerms,
    input.noteMatches,
    corroborationBridgeOpts
  )
  afterPairs = filterMatchesByExcludeContentTerms(afterPairs, effectiveParsed.excludeContentTerms)
  afterPairs = filterMatchesByExcludeObjectTypes(
    afterPairs,
    effectiveParsed.excludeObjectTypes,
    memoryItemMatchesObjectType
  )

  // 类型硬门：属性词不得跨类型凑数；空集诚实弃答；hedged 关硬门
  const typeAnchor = effectiveParsed.typeAnchor
  const hardGateClue = effectiveParsed.raw || input.displayClue
  const applyHardGate = Boolean(
    typeAnchor && shouldApplyTypeHardGate(typeAnchor, hardGateClue, effectiveParsed)
  )
  const firmMediaTypes = firmMediaHardGateTypes(effectiveParsed, hardGateClue)
  afterPairs = filterMatchesByFirmTypeHardGate(afterPairs, effectiveParsed, hardGateClue)
  if ((applyHardGate || firmMediaTypes.length > 0) && afterPairs.length === 0) {
    input.trace('info', 'Hybrid：类型硬门空集，诚实弃答', { typeAnchor })
    // 枚举新增：类型硬门空集仍须留可读 hybrid 观测
    recordHybridAbortObservation({
      displayClue: input.displayClue,
      parsed: effectiveParsed,
      reason: 'type_hard_gate_empty',
      items: input.items,
      ...(input.itemsSource ? { itemsSource: input.itemsSource } : {}),
      cosineById: fullCosineById,
      semanticPoolIds: semanticPoolIdsForObs,
      keywordMatches: keywordScored,
      semanticMatches: semanticScored
    })
    return {
      result: injectTopic(
        {
          outcome: 'no_match',
          topPick: null,
          alsoPossible: [],
          totalRankedCount: 0,
          clue: input.displayClue,
          parsed: effectiveParsed,
          emptyKind: 'constrained_none',
          relatedGuess: null
        },
        effectiveParsed
      ),
      effectiveParsed,
      timeSoftReopen,
      keywordLeader: detectSaneKeywordLeader(
        keywordScored.map(m => ({ id: m.item.id, score: m.score }))
      ),
      ascendRelativeFallback: null
    }
  }

  let collapsed = collapseRecallMatches(afterPairs, {
    limit: RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA,
    noteMatchTerms: retrievalTerms
  })
  const ascendWidenActive = effectiveParsed.dialogOperators?.includes('ascend_widen') === true
  const fuseNowMs = input.nowMs ?? Date.now()
  /**
   * J6 纠错轮4/5：升维全表 cos 回填载体。
   * 纠错轮5：与 afterPairs 同口径过硬滤（exclude 内容/类型、typeAnchor、时间窗、页 restrict），
   * 再按 cos 降序有界取前 {@link ASCEND_RELATIVE_BACKFILL_LIMIT}。
   */
  if (ascendWidenActive && effectiveParsed.objectTypes && effectiveParsed.objectTypes.length > 0) {
    const carrierTypes = effectiveParsed.objectTypes
    const collapsedIds = new Set(collapsed.map(match => match.item.id))
    let ascendBackfill: RecallMatch[] = []
    for (const item of input.items) {
      if (collapsedIds.has(item.id)) {
        continue
      }
      const similarity = fullCosineById.get(item.id) ?? 0
      if (!Number.isFinite(similarity) || similarity < ASCEND_RELATIVE_SEMANTIC_MIN_COSINE) {
        continue
      }
      const isCarrier = carrierTypes.some(
        type =>
          memoryItemMatchesObjectType(item, type) ||
          memoryItemMatchesObjectTypeForHardGate(item, type)
      )
      if (!isCarrier) {
        continue
      }
      ascendBackfill.push({
        item,
        score: scoreFromCosineSimilarity(similarity),
        matchedFields: ['embedding']
      })
    }
    // 硬滤枚举（与 afterPairs 同口径；boost/soft penalty 非硬删不在此列）
    ascendBackfill = filterMatchesByExcludeContentTerms(
      ascendBackfill,
      effectiveParsed.excludeContentTerms
    )
    ascendBackfill = filterMatchesByExcludeObjectTypes(
      ascendBackfill,
      effectiveParsed.excludeObjectTypes,
      memoryItemMatchesObjectType
    )
    ascendBackfill = filterMatchesByFirmTypeHardGate(ascendBackfill, effectiveParsed, hardGateClue)
    ascendBackfill = filterMatchesByParsedTimeRange(ascendBackfill, effectiveParsed, fuseNowMs)
    ascendBackfill = applyPageContextToMatches(ascendBackfill, {
      pageContextMode: input.pageContextMode ?? 'none',
      currentTabDomain: input.currentTabDomain
    })
    ascendBackfill = ascendBackfill
      .toSorted((left, right) => {
        const leftCos = fullCosineById.get(left.item.id) ?? 0
        const rightCos = fullCosineById.get(right.item.id) ?? 0
        if (rightCos !== leftCos) {
          return rightCos - leftCos
        }
        return right.item.updatedAt.localeCompare(left.item.updatedAt)
      })
      .slice(0, ASCEND_RELATIVE_BACKFILL_LIMIT)
    if (ascendBackfill.length > 0) {
      collapsed = [...collapsed, ...ascendBackfill]
      input.trace('info', 'Hybrid：升维相对路径全表回填载体', {
        backfillCount: ascendBackfill.length,
        backfillLimit: ASCEND_RELATIVE_BACKFILL_LIMIT,
        carrierTypes
      })
    }
  }
  const ascendDeliveryOpts = {
    contentTerms: deliveryCorroboration.contentTerms,
    ...(deliveryCorroboration.bridgeTerms.length > 0
      ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
      : {}),
    ...(objectTypeOpts ?? {}),
    ...(firmMediaTypes.length > 0 ? { firmMediaTypes } : {}),
    ...(applyHardGate || firmMediaTypes.length > 0 || ascendWidenActive
      ? { matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate }
      : {}),
    semanticSimilarityById: fullCosineById,
    ...(ascendWidenActive ? { ascendWiden: true as const } : {})
  }
  // 交付与死因环统一传全池 cos（含门槛下真实值；禁只用近邻表导致 0.12 记成 null）
  const result = buildRecallResult(input.displayClue, collapsed, {
    ...ascendDeliveryOpts,
    ...(input.noteMatches ? { noteMatches: input.noteMatches } : {}),
    ...(evalOverrides?.topPickMinScore === undefined
      ? {}
      : { topPickMinScore: evalOverrides.topPickMinScore }),
    ...(strongSemanticItemIds.size > 0 ? { strongSemanticItemIds } : {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    typeHardGateApplied: applyHardGate,
    allowPureSemanticDelivery,
    termDocumentFrequency: hybridCorpusDistinctiveness.termDocumentFrequency,
    corpusDocumentCount: hybridCorpusDistinctiveness.corpusDocumentCount,
    ...(effectiveParsed.noteHint === true ? { noteHint: true } : {})
  })
  // 纠错轮5（B）：无论 groups 是否非空，都预建相对池快照供裁决判空回落
  const ascendRelativeFallback = ascendWidenActive
    ? buildAscendRelativeDeliveryResult(input.displayClue, collapsed, ascendDeliveryOpts)
    : null
  // DEV 旁路：复用本轮已持有的 queryVector × item.embedding 本地 cos（无新 embed 请求）
  const hybridDevObs = import.meta.env.DEV
    ? {
        ...buildBridgeCorroborationItemsInventory({
          items: input.items,
          itemsSource: input.itemsSource ?? 'unknown'
        }),
        semanticCosTable: buildBridgeCorroborationSemanticCosTable({
          items: input.items,
          cosineById: fullCosineById,
          semanticPoolIds: semanticPoolIdsForObs
        }),
        semanticCosSummary: buildBridgeCorroborationSemanticCosSummary({
          cosineById: fullCosineById
        }),
        // 死因九字段（本机 session；clueEmbeddingText 严禁进 telemetry）
        ...(input.rawIntent !== undefined ? { rawIntent: input.rawIntent } : {}),
        resolvedIntent: effectiveParsed.intent ?? null,
        ...(input.gateA !== undefined ? { gateA: input.gateA } : {}),
        ...(typeAnchor ? { typeAnchor } : {}),
        clueEmbeddingText: input.clueEmbeddingText,
        finalOutcome: result.outcome
      }
    : null
  // 交付硬滤后空邻域 → 诚实空（禁止降级关键词复活弱佐证）
  if (result.outcome === 'no_match') {
    input.trace('info', 'Hybrid：交付硬滤后空邻域，诚实空', {
      keywordCount: keywordScored.length,
      semanticCount: semanticScored.length,
      timeSoftReopen
    })
    const deliveryHardEmptyLeader = detectSaneKeywordLeader(
      keywordScored.map(m => ({ id: m.item.id, score: m.score }))
    )
    // 枚举新增：已算 cos 时须带全表
    recordBridgeCorroborationObservation({
      contentTerms: deliveryCorroboration.contentTerms,
      bridgeTerms: deliveryCorroboration.bridgeTerms,
      candidates: collapsed,
      result,
      ...(strongSemanticItemIds.size > 0 ? { strongSemanticItemIds } : {}),
      ...(objectTypeOpts ?? {}),
      semanticSimilarityById: fullCosineById,
      ...(input.noteMatches ? { noteMatches: input.noteMatches } : {}),
      poolSourceCounts: countBridgeCorroborationPoolSources({
        keywordMatches: keywordScored,
        semanticMatches: semanticScored
      }),
      hybridAbortReason: 'delivery_hard_empty',
      termDocumentFrequency: hybridCorpusDistinctiveness.termDocumentFrequency,
      corpusDocumentCount: hybridCorpusDistinctiveness.corpusDocumentCount,
      ...(hybridDevObs ?? {})
    })
    return {
      result,
      effectiveParsed,
      timeSoftReopen,
      keywordLeader: deliveryHardEmptyLeader,
      ascendRelativeFallback
    }
  }
  recordBridgeCorroborationObservation({
    contentTerms: deliveryCorroboration.contentTerms,
    bridgeTerms: deliveryCorroboration.bridgeTerms,
    candidates: collapsed,
    result,
    ...(strongSemanticItemIds.size > 0 ? { strongSemanticItemIds } : {}),
    ...(objectTypeOpts ?? {}),
    semanticSimilarityById: fullCosineById,
    ...(input.noteMatches ? { noteMatches: input.noteMatches } : {}),
    poolSourceCounts: countBridgeCorroborationPoolSources({
      keywordMatches: keywordScored,
      semanticMatches: semanticScored
    }),
    termDocumentFrequency: hybridCorpusDistinctiveness.termDocumentFrequency,
    corpusDocumentCount: hybridCorpusDistinctiveness.corpusDocumentCount,
    ...(hybridDevObs ?? {})
  })
  input.trace('info', 'Hybrid：RRF 融合完成', {
    keywordCount: keywordScored.length,
    semanticCount: semanticScored.length,
    fusedCount: collapsed.length,
    timeSoftReopen
  })
  return {
    result,
    effectiveParsed,
    timeSoftReopen,
    keywordLeader: detectSaneKeywordLeader(
      keywordScored.map(m => ({ id: m.item.id, score: m.score }))
    ),
    ascendRelativeFallback
  }
}

export class HybridRecallBackend implements RecallBackend {
  async recallWithClue(clue: string, options?: RecallWithClueOptions): Promise<RecallResult> {
    const trace = createRecallFlowTrace()
    const pipelineStartedAt = Date.now()
    const normalizedClue = clue.trim()
    const entry = options?.entry ?? 'sidepanel'
    const isOmniboxEntry = entry === 'omnibox'
    const isMcpEntry = entry === 'mcp'
    const context = isOmniboxEntry ? undefined : options?.context
    const priorUserUtterances = context?.priorUserUtterances ?? []
    const accumulated = context?.accumulated ?? null
    const dismissedIds = context?.dismissedIds ?? []
    const priorConditions = context?.conditions ?? []
    const behaviorShownCount = context?.behaviorShownCount ?? 0
    const pageContextMode: PageContextMode = context?.pageContextMode ?? 'none'
    const currentTabDomain = pageContextMode === 'none' ? undefined : context?.currentTabDomain

    if (!normalizedClue) {
      return {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: ''
      }
    }

    trace('info', 'Hybrid Recall：流水线开始', {
      entry,
      clue: normalizedClue,
      priorCount: priorUserUtterances.length,
      dismissedCount: dismissedIds.length,
      pageContextMode,
      currentTabDomain: currentTabDomain ?? null
    })

    // 回复语言唯一决策：预热双语 catalog（不改 UI effectiveLocale）
    await ensureReplyLocaleCatalogs()
    const uiLocale = getEffectiveUiLocale()
    const sessionLanguage = context?.activeReplyLanguage ?? null
    const isCrisisClue = detectCrisisInput(normalizedClue)
    const replyDecision = resolveReplyLanguage({
      clue: normalizedClue,
      isCrisis: isCrisisClue,
      sessionLanguage,
      uiLocale
    })
    const stickyReply: StickyReplyLanguage = replyDecision.stickyLanguage ?? 'en'
    const replyTranslate =
      replyDecision.catalogLocale != null
        ? getTranslatorForLocale(replyDecision.catalogLocale)
        : getTranslatorForLocale('en')
    const withReplyLang = <T extends RecallResult>(result: T): T =>
      replyDecision.stickyLanguage
        ? { ...result, replyLanguageSticky: replyDecision.stickyLanguage }
        : result

    // L0 pre-router：危机等确定性短路（空库门禁 / ThreadPivot / LLM 之前；零配额）
    const l0Hit = routeL0PreRouter(normalizedClue, {
      replyLanguage: replyDecision.language,
      translate: replyTranslate
    })
    if (l0Hit) {
      const totalMs = Date.now() - pipelineStartedAt
      trace('info', 'Recall：L0 pre-router 短路', {
        kind: l0Hit.kind,
        clue: normalizedClue,
        replyLanguage: replyDecision.language,
        totalMs
      })
      return withReplyLang(buildL0PreRouterRecallResult(normalizedClue, l0Hit, { totalMs }))
    }

    // 空库门禁：在 understanding / 匿名会话 / LLM 之前；噪音与规则可识别非召回意图不拦截。
    // 寒暄/身份/操作闭集已由上方 L0 短路（空库亦出 canned）；未命中闭集的仍 fail-open。
    const noiseDisposition = selectClueProcessingDisposition(normalizedClue)
    if (noiseDisposition.disposition !== 'reject_noise') {
      const bypassEmptyGateForPreferenceSession = Boolean(accumulated?.preferenceOperator)
      const bypassEmptyGateForRulesNonRecall =
        !isOmniboxEntry &&
        !bypassEmptyGateForPreferenceSession &&
        classifyRulesClueIntent(normalizedClue, parseRecallClue(normalizedClue), stickyReply) !==
          null
      if (!bypassEmptyGateForPreferenceSession && !bypassEmptyGateForRulesNonRecall) {
        let vaultHasAny: boolean | null = null
        try {
          vaultHasAny = await memoryItemService.hasAnyActive()
        } catch (error) {
          // 探活失败 = 未知：不得谎报空库（fail-open 跳过门禁）
          trace('warn', 'Hybrid Recall：库存探活失败，跳过空库门禁', { error })
          vaultHasAny = null
        }
        if (vaultHasAny === false) {
          const totalMs = Date.now() - pipelineStartedAt
          trace('info', 'Hybrid Recall：空库短路（未理解 / 未检索 / 不消耗配额）', {
            entry,
            clue: normalizedClue,
            vaultHasAny: false,
            totalMs
          })
          return {
            outcome: 'no_match',
            topPick: null,
            alsoPossible: [],
            totalRankedCount: 0,
            clue: normalizedClue,
            emptyKind: 'vault_empty',
            pipelineTiming: {
              understandMs: 0,
              candidateLoadMs: 0,
              retrieveMs: 0,
              totalMs,
              understandSource: 'not_run'
            },
            understandSource: 'not_run',
            visibleProgressStages: []
          }
        }
      }
    }

    // Omnibox：本机快跳，从不挂线索 LLM。Side Panel：仅 navigator 断网时薄适配省略 LLM（ADR-021），避免空等云端
    const browserOnline = readBrowserOnline()
    const omitClueLlmForBrowserOffline =
      !isOmniboxEntry && shouldOmitClueLlmCompleterWhenBrowserOffline(browserOnline)
    if (omitClueLlmForBrowserOffline) {
      trace('info', '断网薄适配：跳过线索 LLM，走规则理解', { entry, browserOnline: false })
    }
    // 线索 LLM 解析入口：云端需求时懒创建匿名会话（不等待；本次可走规则降级）
    if (!isOmniboxEntry && !omitClueLlmForBrowserOffline) {
      requestTrialTokenForCloudNeed('recall_clue_llm')
      // 按需 single-flight：冷启动首条 Recall 不等 bootstrap 延后步
      await ensureClueLlmCompleterReady()
    }
    const cancelSignal = options?.signal
    const bindCancelSignal = <T extends LlmChatCompleter | LlmChatCompleterDetailed>(fn: T): T =>
      ((messages, completeOpts) => {
        const signal =
          combineAbortSignals([completeOpts.signal, cancelSignal]) ??
          completeOpts.signal ??
          cancelSignal
        // exactOptionalPropertyTypes：undefined 不得写入 optional signal
        return fn(messages, signal === undefined ? completeOpts : { ...completeOpts, signal })
      }) as T
    const completeRaw =
      isOmniboxEntry || omitClueLlmForBrowserOffline
        ? undefined
        : (getClueLlmCompleter() ?? undefined)
    const complete = completeRaw ? bindCancelSignal(completeRaw) : undefined
    const completeDetailedRaw =
      completeRaw == null ? undefined : (getClueLlmCompleterDetailed() ?? undefined)
    const completeDetailed = completeDetailedRaw ? bindCancelSignal(completeDetailedRaw) : undefined
    const visibleProgressStages: RecallVisibleProgressStage[] = []
    const reportProgress = (stage: RecallVisibleProgressStage) => {
      if (isOmniboxEntry) {
        return
      }
      visibleProgressStages.push(stage)
      options?.onVisibleProgress?.(stage)
    }

    reportProgress('understanding')
    const understandStartedAt = Date.now()
    const understood = await understandRecallClue(normalizedClue, {
      ...(complete ? { complete } : {}),
      ...(completeDetailed ? { completeDetailed } : {}),
      ...(isOmniboxEntry ? { forceMode: 'lexical' as const, skipRulesIntent: true } : {}),
      ...(isMcpEntry ? { skipNonRecallReply: true } : {}),
      replyLanguage: stickyReply,
      // 多轮 prior：注入 LLM + 规则纠正抽取 + 缓存键哈希
      ...(accumulated ? { accumulated } : {}),
      nowMs: pipelineStartedAt,
      trace
    })
    const understandMs = Date.now() - understandStartedAt

    // L1 crisis_flag：L0 未拦时的危机兜底（出危机卡，不用模型回复）
    if (understood.parsed.crisisFlag === true) {
      const totalMs = Date.now() - pipelineStartedAt
      trace('info', 'Recall：LLM crisis_flag → 危机卡', {
        clue: normalizedClue,
        understandSource: understood.source,
        totalMs
      })
      const crisisDecision = resolveReplyLanguage({
        clue: normalizedClue,
        isCrisis: true,
        sessionLanguage,
        uiLocale
      })
      const crisisTranslate =
        crisisDecision.catalogLocale != null
          ? getTranslatorForLocale(crisisDecision.catalogLocale)
          : getTranslatorForLocale('en')
      return {
        ...buildL0PreRouterRecallResult(
          normalizedClue,
          {
            kind: 'crisis_support',
            emptyKind: 'crisis_support',
            assistantReply: buildCrisisSupportReply(crisisTranslate, crisisDecision.language)
          },
          { totalMs }
        ),
        ...(crisisDecision.stickyLanguage
          ? { replyLanguageSticky: crisisDecision.stickyLanguage }
          : {})
      }
    }

    if (understood.disposition === 'reject_noise') {
      const pipelineTiming: RecallPipelineTiming = {
        understandMs,
        candidateLoadMs: 0,
        retrieveMs: 0,
        totalMs: Date.now() - pipelineStartedAt,
        understandSource: understood.source
      }
      return {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: normalizedClue,
        emptyKind: 'rejected_noise',
        pipelineTiming,
        ...pickUnderstandAttributionFields(understood),
        visibleProgressStages: [...visibleProgressStages]
      }
    }

    // 画像可查性：在 Gate A+ 之前短路（「你了解我多少」常被标成 question）。
    if (!isOmniboxEntry && understood.parsed.portraitQuery === true) {
      const pipelineTiming: RecallPipelineTiming = {
        understandMs,
        candidateLoadMs: 0,
        retrieveMs: 0,
        totalMs: Date.now() - pipelineStartedAt,
        understandSource: understood.source
      }
      const portraitResult = await resolvePortraitInspect({
        clue: normalizedClue,
        parsed: understood.parsed
      })
      trace('info', 'Hybrid Recall：画像可查性路径', {
        empty: portraitResult.portraitSummary?.empty ?? true
      })
      return {
        ...portraitResult,
        pipelineTiming,
        ...pickUnderstandAttributionFields(understood),
        visibleProgressStages: [...visibleProgressStages]
      }
    }

    // Gate A+：非召回意图短路（须 intent + 非空回复双全；缺一则 fail-open 走正常 recall）
    // 行为偏好跟进豁免：活跃算子 + 无新槽位 + instruction + 显式跟进闭集（换一个/next/more…）
    // 删书签/导出/写诗等 instruction 不得豁免
    // 库内强词面命中豁免：question 被误路由为纯问答时，仍进检索取回已存卡
    let currentParsed = understood.parsed
    const currentParsedForGate = currentParsed
    const isPureBehaviorFollowUpForGate =
      !currentParsedForGate.preferenceOperator &&
      !currentParsedForGate.timeRange &&
      (currentParsedForGate.contentTerms?.length ?? 0) === 0
    const bypassNonRecallGateForBehaviorFollowUp =
      !isOmniboxEntry &&
      Boolean(accumulated?.preferenceOperator) &&
      isPureBehaviorFollowUpForGate &&
      currentParsedForGate.intent === 'instruction' &&
      isExplicitBehaviorFollowUpClue(normalizedClue)
    if (bypassNonRecallGateForBehaviorFollowUp) {
      trace('info', 'Recall：行为偏好空跟进豁免 Gate A+', {
        clue: normalizedClue,
        intent: currentParsedForGate.intent ?? null,
        accumulatedOperator: accumulated?.preferenceOperator ?? null
      })
    }
    let bypassNonRecallGateForVaultHit = false
    /** 词面未过 how-to question：延后至 query embed 后语义探库（纠错十六）。 */
    let deferQuestionSemanticVaultProbe = false
    /** 词面探库 TopK 合格 id：语义探库并集复用（避免再跑词面）。 */
    let lexicalCandidateIdsForSemanticProbe: ReadonlySet<string> = new Set()
    /** Gate A+ 观测：是否打捞补主题词 / 检索词面数（不记原文）。 */
    let topicTermsSalvaged = false
    let retrievalTermCountAfterGate: number | undefined
    if (
      !bypassNonRecallGateForBehaviorFollowUp &&
      !isOmniboxEntry &&
      !isMcpEntry &&
      currentParsedForGate.intent === 'question'
    ) {
      try {
        const probeItems = await memoryItemService.listAllActive()
        const lexicalProbe = probeVaultLexicalHitForNonRecallBypass({
          intent: currentParsedForGate.intent,
          clue: normalizedClue,
          items: probeItems,
          ...(currentParsedForGate.contentTerms?.length
            ? { parsedContentTerms: currentParsedForGate.contentTerms }
            : {}),
          ...(currentParsedForGate.bridgeTerms?.length
            ? { parsedBridgeTerms: currentParsedForGate.bridgeTerms }
            : {})
        })
        bypassNonRecallGateForVaultHit = lexicalProbe.bypass
        lexicalCandidateIdsForSemanticProbe = lexicalProbe.lexicalCandidateIds
        if (bypassNonRecallGateForVaultHit) {
          // 清非召回槽 + 打捞拉丁实体/中文内容词（防 question 掏空槽后掉进 missing_topic 吞卡）
          const patch = applyVaultHitNonRecallBypassToParsed(normalizedClue, currentParsed)
          currentParsed = patch.parsed
          topicTermsSalvaged = patch.topicTermsSalvaged
          retrievalTermCountAfterGate = patch.retrievalTermCount
          trace('info', 'Recall：库内强词面命中，豁免 Gate A+ 非召回短路', {
            understandSource: understood.source,
            probeItemCount: probeItems.length,
            topicTermsSalvaged: patch.topicTermsSalvaged,
            retrievalTermCount: patch.retrievalTermCount
          })
        }
      } catch (error) {
        // 探库失败 = 未知：保持原非召回短路（不因探库失败误进检索）
        trace('warn', 'Recall：Gate A+ 库内探词失败，保持非召回短路', {
          error: error instanceof Error ? error.message : String(error)
        })
        bypassNonRecallGateForVaultHit = false
      }
      if (
        !bypassNonRecallGateForVaultHit &&
        !isOmniboxEntry &&
        !isMcpEntry &&
        currentParsedForGate.intent === 'question' &&
        clueEligibleForVaultSemanticProbe(normalizedClue)
      ) {
        deferQuestionSemanticVaultProbe = true
      }
    }
    const isNonRecallIntent =
      currentParsed.intent === 'chitchat' ||
      currentParsed.intent === 'question' ||
      currentParsed.intent === 'instruction'
    let nonRecallGateTiming: Pick<
      RecallPipelineTiming,
      'nonRecallGate' | 'topicTermsSalvaged' | 'retrievalTermCount'
    > = bypassNonRecallGateForVaultHit
      ? {
          nonRecallGate: 'bypass_vault_hit',
          ...(topicTermsSalvaged ? { topicTermsSalvaged: true } : {}),
          ...(retrievalTermCountAfterGate === undefined
            ? {}
            : { retrievalTermCount: retrievalTermCountAfterGate })
        }
      : bypassNonRecallGateForBehaviorFollowUp
        ? { nonRecallGate: 'bypass_behavior_follow_up' }
        : isNonRecallIntent
          ? { nonRecallGate: 'short_circuit' }
          : { nonRecallGate: 'n/a' }
    // 非召回：永不 merge / 不回写 accumulated（有无 reply 都短路；缺 reply 用 canned）
    // MCP：不生成对话回复、不扣二次配额
    if (
      isNonRecallIntent &&
      !bypassNonRecallGateForBehaviorFollowUp &&
      !bypassNonRecallGateForVaultHit &&
      !deferQuestionSemanticVaultProbe
    ) {
      const pipelineTiming: RecallPipelineTiming = {
        understandMs,
        candidateLoadMs: 0,
        retrieveMs: 0,
        totalMs: Date.now() - pipelineStartedAt,
        understandSource: understood.source,
        ...nonRecallGateTiming
      }
      // Gate A+ 短路轻量写环：透传真实 content/bridge，不写 clue 原文
      recordBridgeCorroborationObservation({
        contentTerms: currentParsedForGate.contentTerms ?? [],
        bridgeTerms: currentParsedForGate.bridgeTerms ?? [],
        candidates: [],
        result: {
          outcome: 'no_match',
          topPick: null,
          alsoPossible: [],
          totalRankedCount: 0,
          clue: '',
          emptyKind: 'chitchat'
        },
        gateA: 'short_circuit',
        rawIntent: currentParsedForGate.intent ?? null,
        resolvedIntent: currentParsed.intent ?? null,
        finalOutcome: 'no_match'
      })
      if (isMcpEntry) {
        trace('info', 'Recall：MCP 非召回短路（无对话回复）', {
          clue: normalizedClue,
          intent: currentParsed.intent ?? null,
          understandSource: understood.source
        })
        return {
          outcome: 'no_match',
          topPick: null,
          alsoPossible: [],
          totalRankedCount: 0,
          clue: normalizedClue,
          emptyKind: 'chitchat',
          pipelineTiming,
          ...pickUnderstandAttributionFields(understood),
          visibleProgressStages: [...visibleProgressStages]
        }
      }
      const reply =
        currentParsed.assistantReply?.trim() ||
        buildNonRecallCannedFallback(normalizedClue, currentParsed.intent, stickyReply)
      trace('info', 'Recall：非召回意图短路（不进 accumulated）', {
        clue: normalizedClue,
        intent: currentParsed.intent ?? null,
        understandSource: understood.source,
        usedCanned: !currentParsed.assistantReply?.trim()
      })
      return withReplyLang({
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: normalizedClue,
        emptyKind: 'chitchat',
        assistantReply: reply,
        pipelineTiming,
        ...pickUnderstandAttributionFields(understood),
        visibleProgressStages: [...visibleProgressStages]
      })
    }

    const merge = mergeRecallDialogTurn({
      accumulated,
      currentParsed,
      priorUserUtterances,
      currentUtterance: normalizedClue,
      priorConditions,
      nowMs: pipelineStartedAt
    })
    const sessionConditions = merge.conditions
    const conditionTurn = priorUserUtterances.length

    // 行为偏好路径：merge 之后、检索之前；Omnibox 永不进入（无算子 / 无 context）。
    // 开火：本轮新算子，或本轮无新内容条件（裸跟进，含「换一个」）；否则让位文档池（§9.6 软继承 gate）。
    // 让位只清文档检索拷贝上的算子；回写会话仍带 merge.merged 的算子（F7 循环支柱）。
    const hasFreshOperator = Boolean(understood.parsed.preferenceOperator)
    const yieldBehaviorToDocument =
      Boolean(merge.merged.preferenceOperator) &&
      !hasFreshOperator &&
      hasFreshContentConditions(understood.parsed)
    if (yieldBehaviorToDocument) {
      trace('info', 'Recall：累积算子让位文档池（本轮有新内容条件）', {
        clue: normalizedClue,
        contentTermCount: understood.parsed.contentTerms?.length ?? 0,
        hasTimeRange: Boolean(understood.parsed.timeRange),
        objectTypeCount: understood.parsed.objectTypes?.length ?? 0,
        accumulatedOperator: merge.merged.preferenceOperator ?? null
      })
    }
    if (!isOmniboxEntry && merge.merged.preferenceOperator && !yieldBehaviorToDocument) {
      // 裸跟进：上一轮文档词可能仍在 merged.contentTerms；清掉再进行为路径，
      // 避免误触 topic_unsupported，并让 isPureFollowUp 偏移继续（已知近似 · F7 循环支柱）。
      const behaviorMerged =
        !hasFreshOperator && !hasFreshContentConditions(understood.parsed)
          ? { ...merge.merged, contentTerms: [] }
          : merge.merged
      const behaviorResult = await resolveBehaviorPreferenceRecall({
        clue: normalizedClue,
        merged: behaviorMerged,
        currentParsed: understood.parsed,
        behaviorShownCount
      })
      if (behaviorResult) {
        const pipelineTiming: RecallPipelineTiming = {
          understandMs,
          candidateLoadMs: 0,
          retrieveMs: 0,
          totalMs: Date.now() - pipelineStartedAt,
          understandSource: understood.source
        }
        const withMeta = attachDialogMeta(behaviorResult, {
          parsed: merge.merged,
          effectiveClue: merge.effectiveRaw,
          clue: normalizedClue,
          conditions: sessionConditions,
          ...(merge.topicSwitched ? { topicSwitched: true } : {})
        })
        const withFraming = attachBehaviorPreferenceFraming(withMeta, replyTranslate)
        if (!shouldOmitClueLlmCompleterWhenBrowserOffline(readBrowserOnline())) {
          await ensureClueLlmCompleterReady()
        }
        const framingPolishComplete = shouldOmitClueLlmCompleterWhenBrowserOffline(
          readBrowserOnline()
        )
          ? null
          : getClueLlmCompleter()
        const framingPolishCompleteDetailed = framingPolishComplete
          ? getClueLlmCompleterDetailed()
          : null
        const withFramingLlm =
          framingPolishComplete &&
          withFraming.behaviorPreference &&
          withFraming.outcome === 'top_pick'
            ? await attachRecallFramingLlmPolish(withFraming, {
                complete: framingPolishComplete,
                ...(framingPolishCompleteDetailed
                  ? { completeDetailed: framingPolishCompleteDetailed }
                  : {}),
                clue: normalizedClue,
                parsed: merge.merged,
                trace,
                replyLanguage: stickyReply,
                translate: replyTranslate
              })
            : withFraming
        trace('info', 'Hybrid Recall：行为偏好路径结束', {
          emptyKind: withFramingLlm.emptyKind ?? null,
          outcome: withFramingLlm.outcome,
          topDomain:
            withFramingLlm.behaviorPreference?.candidates[
              withFramingLlm.behaviorPreference.shownOffset
            ]?.domain
        })
        return withReplyLang({
          ...withFramingLlm,
          pipelineTiming,
          ...pickUnderstandAttributionFields(understood),
          visibleProgressStages: [...visibleProgressStages]
        })
      }
    }

    // Gate A+ 语义探库：须在 H-topic / topic 填之前完成（纠错十九 · S5）
    // 命中 → 同步 merge.merged + gateA；未命中 → 保 assistantReply 短路
    if (deferQuestionSemanticVaultProbe) {
      let probeVector: number[] | null = null
      const gateASettings = await getUserSettings()
      if (!gateASettings.aiFeaturesEnabled) {
        trace('info', 'Recall：Gate A+ 语义探库跳过（AI 已关）')
      } else if (readBrowserOnline()) {
        try {
          const bearer = await getWorkerApiAccessToken()
          if (bearer) {
            const gate = await gateWorkerEmbedRequest({
              accessToken: bearer,
              allowNetworkPrecheck: false
            })
            if (gate.allow) {
              const embedText = buildClueEmbeddingText({
                effectiveClue: merge.effectiveRaw,
                parsed: merge.merged,
                rawClue: normalizedClue
              })
              const embed = await requestWorkerEmbeddings(bearer, [embedText], undefined, {
                ...(cancelSignal ? { signal: cancelSignal } : {})
              })
              probeVector = embed.embeddings[0] ?? null
            }
          }
        } catch (error) {
          trace('warn', 'Recall：Gate A+ 语义探库 embed 失败', {
            error: error instanceof Error ? error.message : String(error)
          })
        }
      }
      let probeItems: MemoryItem[] = []
      try {
        probeItems = await memoryItemService.listAllActive()
      } catch {
        probeItems = []
      }
      const probeContent = merge.merged.contentTerms ?? []
      const probeBridge = merge.merged.bridgeTerms ?? []
      const semanticBypass =
        probeVector != null &&
        shouldBypassNonRecallGateForVaultSemanticProbe({
          queryVector: probeVector,
          items: probeItems,
          contentTerms: probeContent,
          bridgeTerms: probeBridge,
          ...(lexicalCandidateIdsForSemanticProbe.size > 0
            ? { lexicalCandidateIds: lexicalCandidateIdsForSemanticProbe }
            : {})
        })
      if (!semanticBypass) {
        const pipelineTiming: RecallPipelineTiming = {
          understandMs,
          candidateLoadMs: 0,
          retrieveMs: 0,
          totalMs: Date.now() - pipelineStartedAt,
          understandSource: understood.source,
          nonRecallGate: 'short_circuit'
        }
        const reply =
          merge.merged.assistantReply?.trim() ||
          buildNonRecallCannedFallback(normalizedClue, merge.merged.intent, stickyReply)
        // DEV 去盲：复用已算 probeVector 建 cos 表/df；零额外 embed；生产仍空操作
        let vaultProbeObs: {
          termDocumentFrequency?: ReadonlyMap<string, number>
          corpusDocumentCount?: number
          semanticCosTable?: ReturnType<typeof buildBridgeCorroborationSemanticCosTable>
          semanticCosSummary?: ReturnType<typeof buildBridgeCorroborationSemanticCosSummary>
        } = {}
        if (import.meta.env.DEV && probeVector != null) {
          const dfPack = buildContentTermDocumentFrequency(probeItems, probeContent, probeBridge)
          const cosineById = new Map<string, number>()
          const scoredIds: { id: string; cos: number }[] = []
          // 与语义探库同模口径（core 禁 import infrastructure，本地对齐 Worker 模型名）
          const vaultProbeModel = '@cf/baai/bge-m3'
          for (const item of probeItems) {
            const embedding = item.clues.embedding
            if (!embedding?.length || item.clues.embeddingModel !== vaultProbeModel) {
              continue
            }
            const cos = cosineSimilarity(probeVector, embedding)
            cosineById.set(item.id, cos)
            scoredIds.push({ id: item.id, cos })
          }
          scoredIds.sort((left, right) => right.cos - left.cos)
          const semanticPoolIds = new Set(scoredIds.slice(0, 5).map(row => row.id))
          vaultProbeObs = {
            termDocumentFrequency: dfPack.termDocumentFrequency,
            corpusDocumentCount: dfPack.corpusDocumentCount,
            semanticCosTable: buildBridgeCorroborationSemanticCosTable({
              items: probeItems,
              cosineById,
              semanticPoolIds
            }),
            semanticCosSummary: buildBridgeCorroborationSemanticCosSummary({
              cosineById,
              minSimilarity: HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
            })
          }
        }
        recordBridgeCorroborationObservation({
          contentTerms: probeContent,
          bridgeTerms: probeBridge,
          candidates: [],
          result: {
            outcome: 'no_match',
            topPick: null,
            alsoPossible: [],
            totalRankedCount: 0,
            clue: '',
            emptyKind: 'chitchat'
          },
          gateA: 'short_circuit',
          rawIntent: currentParsedForGate.intent ?? null,
          resolvedIntent: merge.merged.intent ?? null,
          finalOutcome: 'no_match',
          ...(vaultProbeObs.termDocumentFrequency
            ? { termDocumentFrequency: vaultProbeObs.termDocumentFrequency }
            : {}),
          ...(vaultProbeObs.corpusDocumentCount !== undefined
            ? { corpusDocumentCount: vaultProbeObs.corpusDocumentCount }
            : {}),
          ...(vaultProbeObs.semanticCosTable
            ? { semanticCosTable: vaultProbeObs.semanticCosTable }
            : {}),
          ...(vaultProbeObs.semanticCosSummary
            ? { semanticCosSummary: vaultProbeObs.semanticCosSummary }
            : {})
        })
        return withReplyLang({
          outcome: 'no_match',
          topPick: null,
          alsoPossible: [],
          totalRankedCount: 0,
          clue: normalizedClue,
          emptyKind: 'chitchat',
          assistantReply: reply,
          pipelineTiming,
          ...pickUnderstandAttributionFields(understood),
          visibleProgressStages: [...visibleProgressStages]
        })
      }
      const vaultPatch = applyVaultHitNonRecallBypassToParsed(normalizedClue, merge.merged)
      merge.merged = vaultPatch.parsed
      topicTermsSalvaged = vaultPatch.topicTermsSalvaged
      retrievalTermCountAfterGate = vaultPatch.retrievalTermCount
      bypassNonRecallGateForVaultHit = true
      deferQuestionSemanticVaultProbe = false
      nonRecallGateTiming = {
        nonRecallGate: 'bypass_vault_hit',
        ...(topicTermsSalvaged ? { topicTermsSalvaged: true } : {}),
        ...(retrievalTermCountAfterGate === undefined
          ? {}
          : { retrievalTermCount: retrievalTermCountAfterGate })
      }
      trace('info', 'Recall：语义探库命中，豁免 Gate A+ 并同步 merged', {
        topicTermsSalvaged,
        retrievalTermCount: retrievalTermCountAfterGate ?? null
      })
    }

    // D3-C Gap 5：Topic embedding 注入（仅 Side Panel / 完整 Recall 轨）。
    // Omnibox（ADR-007）：完全本地——不注入 Topic embed，miss 也不联网兜底。
    // 让位轮：文档检索用清算子拷贝；会话回写仍用下方 restore 把算子挂回 parsed。
    const retrievalMerged = yieldBehaviorToDocument
      ? stripPreferenceOperatorForDocumentPath(merge.merged)
      : merge.merged
    /** 让位后检索 parsed 无算子；回写会话时把 merge 上的算子贴回，供后续裸跟进续循环。 */
    const restorePreferenceOperatorForDialog = (parsed: ParsedRecallClue): ParsedRecallClue => {
      if (!yieldBehaviorToDocument || !merge.merged.preferenceOperator) {
        return parsed
      }
      return {
        ...parsed,
        preferenceOperator: merge.merged.preferenceOperator,
        ...(merge.merged.preferenceTarget
          ? { preferenceTarget: merge.merged.preferenceTarget }
          : {})
      }
    }
    // 主路径仅同步回填 topic 词法；不再联网 topic embed（topicLookup 仍接受注入 embedding）
    // 宽主题浏览：类型-only / 「关于 X 的东西」→ 抬主题词、清 typeAnchor（硬门代码不变）
    const topicFilled = withRecallTopic(retrievalMerged)
    const merged = applyBroadThemeBrowseNormalization(topicFilled, normalizedClue)
    if (merged !== topicFilled) {
      trace('info', 'Hybrid Recall：宽主题浏览规范化', {
        clue: normalizedClue,
        contentTerms: merged.contentTerms,
        objectTypes: merged.objectTypes ?? [],
        typeAnchor: merged.typeAnchor ?? null
      })
    }

    // H-topic 主题必填（ADR-014 · D1-B 退化弱 Topic，2026-10-06 裁决）：
    // - 完全无锚点（既无 C/G，也无强约束）→ `missing_topic`，未进检索
    // - 约束邻域（高置信时间 / 类型 / 刚存；纯低置信时间已排除）→ 进下方分支
    // 多轮 accumulated 的主题由 merged 自然承接；误判时用户补一句即可继续。
    if (!hasRecallTopicAnchor(merged) && !shouldRecallByConstraintNeighborhood(merged)) {
      const pipelineTiming: RecallPipelineTiming = {
        understandMs,
        candidateLoadMs: 0,
        retrieveMs: 0,
        totalMs: Date.now() - pipelineStartedAt,
        understandSource: understood.source,
        ...nonRecallGateTiming
      }
      trace('info', 'Hybrid Recall：缺主题锚，未进检索', {
        entry,
        topicTermsSalvaged,
        retrievalTermCount: retrievalTermCountAfterGate ?? null,
        nonRecallGate: nonRecallGateTiming.nonRecallGate ?? null
      })
      return {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: normalizedClue,
        parsed: restorePreferenceOperatorForDialog(merged),
        effectiveClue: merge.effectiveRaw,
        emptyKind: 'missing_topic',
        relatedGuess: null,
        ...(sessionConditions.length > 0 ? { conditions: sessionConditions } : {}),
        pipelineTiming,
        ...pickUnderstandAttributionFields(understood),
        visibleProgressStages: [...visibleProgressStages]
      }
    }

    reportProgress('narrowing')
    const clueEmbeddingText = buildClueEmbeddingText({
      effectiveClue: merge.effectiveRaw,
      parsed: merged,
      rawClue: normalizedClue
    })

    // 单轮同文本 embed 只发一次（失败也缓存带 detail 的结果）；三处入口共用
    // I1：已知故障段写结构化 detail；request_null 不得吞 offline/no_token/circuit_open/empty_vector/embed_error
    const embedAttemptByText = new Map<string, Promise<QueryEmbeddingAttemptResult>>()
    const requestQueryEmbeddingOnce = async (
      text: string,
      site: 'hybrid_clue' | 'semantic_note'
    ): Promise<QueryEmbeddingAttemptResult> => {
      const settings = await getUserSettings()
      if (!settings.aiFeaturesEnabled) {
        trace('info', 'embed：AI 已关，跳过 Worker 调用', { site })
        return { ok: false, detail: 'ai_off' }
      }
      if (!readBrowserOnline()) {
        trace('info', 'embed：浏览器离线，跳过 Worker 调用', { site })
        return { ok: false, detail: 'offline' }
      }
      const cached = embedAttemptByText.get(text)
      if (cached) {
        return cached
      }
      const attempt = (async (): Promise<QueryEmbeddingAttemptResult> => {
        const embedEpochAtStart = getSessionEpoch()
        const bearer = await getWorkerApiAccessToken()
        if (!bearer) {
          return { ok: false, detail: 'no_token' }
        }
        const gate = await gateWorkerEmbedRequest({
          accessToken: bearer,
          allowNetworkPrecheck: false
        })
        if (!gate.allow) {
          trace('info', 'embed 熔断开启，跳过 Worker 调用', {
            reason: gate.reason,
            site
          })
          return { ok: false, detail: 'circuit_open' }
        }
        try {
          const embed = await requestWorkerEmbeddings(bearer, [text], undefined, {
            ...(cancelSignal ? { signal: cancelSignal } : {})
          })
          const vector = embed.embeddings[0]
          if (!vector?.length) {
            return { ok: false, detail: 'empty_vector' }
          }
          return { ok: true, vector }
        } catch (error) {
          tripEmbedQuotaBreakerFromError(bearer, error, embedEpochAtStart)
          trace('info', 'embed 失败（本轮同文本不再重试）', {
            site,
            error: error instanceof Error ? error.message : String(error)
          })
          const embedError = extractQueryEmbedErrorInfo(error)
          return {
            ok: false,
            detail: 'embed_error',
            ...(embedError ? { embedError } : {})
          }
        }
      })()
      embedAttemptByText.set(text, attempt)
      return attempt
    }

    // 候选本地加载与 query embed 并行；耗时分计（candidateLoadMs 不含网络）
    const wantSemanticNoteMatch =
      !isOmniboxEntry && DREAMING_PREFER_READ_ENABLED && DREAMING_SEMANTIC_NOTE_MATCH_ENABLED
    const listStartedAt = Date.now()
    const listedPromise = memoryItemService
      .listForKeywordRecall({
        rawClue: normalizedClue,
        parsed: merged,
        limit: RECALL_SCAN_LIMIT
      })
      .then(result => ({ result, ms: Date.now() - listStartedAt }))
    const embedStartedAt = Date.now()
    const queryVectorPromise: Promise<{ vector: number[] | null; ms: number }> =
      wantSemanticNoteMatch
        ? requestQueryEmbeddingOnce(clueEmbeddingText, 'semantic_note').then(result => ({
            // 失败不丢归因：vector 置空后 hybrid 再走注入回调，命中同轮缓存读到同一 detail
            vector: result.ok ? result.vector : null,
            ms: Date.now() - embedStartedAt
          }))
        : Promise.resolve({ vector: null, ms: 0 })

    const [listedTimed, embedTimed] = await Promise.all([listedPromise, queryVectorPromise])
    const listedResult = listedTimed.result
    const candidateLoadMs = listedTimed.ms
    const queryVector = embedTimed.vector
    const queryEmbedMs = embedTimed.ms
    // 候选挂上全部存活时间轴正文（WeakMap 覆盖；不改 clues.note 投影、不双计）
    let listedItems = listedResult.items
    try {
      const ownerIdForNotes = await getCurrentOwnerId()
      const noteMaps = await loadAliveNoteBodiesMaps(ownerIdForNotes)
      listedItems = attachAliveNoteBodiesToItems(listedItems, noteMaps)
    } catch {
      // fail-open：挂载失败仍走投影
    }

    // Dreaming Phase 4：命题合并（仅非 Omnibox 入口）。
    // 合并点在 excludeDismissedMemoryItems 之前：命题合并进来的条目同样过 dismiss 过滤与 sourceScope 过滤。
    // 死链 hint 与命题合并并行：先点查 listed ids，合并后再补新 id。
    const listedIdsForLinkStatus = listedItems.map(item => item.id)
    const noteMergePromise = isOmniboxEntry
      ? Promise.resolve({
          items: listedItems,
          noteMatches: new Map() as NoteMatchSet,
          ownerId: null as string | null
        })
      : mergeNoteMatchesForRecall({
          listedItems,
          listedSource: listedResult.source,
          contentTerms: retrievalContentTerms(merged),
          preferReadEnabled: DREAMING_PREFER_READ_ENABLED,
          ...(queryVector ? { queryVector } : {})
        })
    const linkStatusPromise = isOmniboxEntry
      ? Promise.resolve(new Map<string, RecallLinkStatusHint>())
      : loadLinkStatusHintsByItemIds(listedIdsForLinkStatus, {
          candidateSource: listedResult.source
        })

    const [noteMerge, linkStatusPartial] = await Promise.all([noteMergePromise, linkStatusPromise])
    const noteMatches: NoteMatchSet = noteMerge.noteMatches
    let linkStatusByItemId = linkStatusPartial
    if (!isOmniboxEntry) {
      const listedIdSet = new Set(listedIdsForLinkStatus)
      const missingLinkIds = noteMerge.items.map(item => item.id).filter(id => !listedIdSet.has(id))
      if (missingLinkIds.length > 0) {
        const extra = await loadLinkStatusHintsByItemIds(missingLinkIds, {
          candidateSource: listedResult.source
        })
        if (extra.size > 0) {
          linkStatusByItemId = new Map([...linkStatusByItemId, ...extra])
        }
      }
    }
    let items = excludeDismissedMemoryItems(noteMerge.items, dismissedIds)
    const sourceScope = isOmniboxEntry ? 'all' : (context?.sourceScope ?? 'all')
    if (sourceScope !== 'all') {
      const before = items.length
      items = filterMemoryItemsBySourceScope(items, sourceScope)
      trace('info', 'Recall 来源范围：已按类型硬筛', {
        sourceScope,
        before,
        after: items.length
      })
    }

    trace('info', 'Hybrid Recall：候选已加载', {
      candidateSource: listedResult.source,
      candidateCount: items.length
    })

    reportProgress('checking')
    let usedHybrid = false
    let result: RecallResult
    const retrieveStartedAt = Date.now()

    const pairClue = merge.effectiveRaw
    let effectiveParsedForFraming = merged
    let timeSoftReopen = false
    /** 纯约束浏览：豁免条件 LLM 裁决。 */
    let usedConstraintNeighborhood = false
    /** 本轮已调用裁决席位 / SANE → 跳过 narrow_polish 抵消配额。 */
    let skipNarrowPolishForQuota = false
    /** 词面领先者信号（SANE abstain 门）；缺省未保护。 */
    let keywordLeader: SaneKeywordLeaderSignal = {
      leaderId: null,
      leaderScore: 0,
      margin: 0,
      protected: false
    }
    /** 交给 SANE 的词面领先信号（弱词面可降 protected；异步 A1 须同口径）。 */
    let keywordLeaderForSane: SaneKeywordLeaderSignal = keywordLeader
    /** SANE 是否将异步跑 A1（A0 先返回）。 */
    let saneShouldRunAsync = false
    /** 纠错轮5（B）：Hybrid 预建的升维相对池；裁决判空后回落。 */
    let ascendRelativeFallback: RecallResult | null = null

    // DEV 观测：listForKeywordRecall 来源（旁路写入 bridge 判定；不改交付）
    const candidateItemsSource: BridgeCorroborationItemsSource = listedResult.source

    // 零锚点助手发令 / 无内容且无约束：诚实空，禁止 raw 整句或类型邻域冒充推荐
    if (shouldSkipRecallAsZeroAnchor(normalizedClue, merged)) {
      result = {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: normalizedClue
      }
    } else if (shouldRecallByConstraintNeighborhood(merged)) {
      // 无内容词的时间+类型（如 recently collected bookmark）：Preference-driven 弱 Topic（ADR-014 · D1-B），
      // 走近因邻域 `finalizeKeywordResult`；不走关键词 / 向量扫虚词。
      usedConstraintNeighborhood = true
      const finalized = await finalizeKeywordResult(
        normalizedClue,
        items,
        merged,
        { mode: pageContextMode, currentTabDomain },
        pairClue,
        {
          ...(linkStatusByItemId.size > 0 ? { linkStatusByItemId } : {}),
          ...(sessionConditions.length > 0 ? { conditions: sessionConditions, conditionTurn } : {}),
          itemsSource: candidateItemsSource,
          nowMs: pipelineStartedAt
        }
      )
      result = finalized.result
      effectiveParsedForFraming = finalized.effectiveParsed
      timeSoftReopen = finalized.timeSoftReopen
      keywordLeader = finalized.keywordLeader
    } else if (isOmniboxEntry) {
      // Omnibox 本机快跳（ADR-007 · ADR-021）：已知锚点 → 纯本地关键词（无 Hybrid / 无向量 / 无 Outcome）。
      // 不做查询侧静态缩写字典扩词（ADR-005）；缩写/口语残差 → Side Panel。
      const finalized = await finalizeKeywordResult(
        normalizedClue,
        items,
        merged,
        { mode: pageContextMode, currentTabDomain },
        pairClue,
        {
          skipOutcomePairs: true,
          behaviorProfile: 'omnibox',
          itemsSource: candidateItemsSource,
          nowMs: pipelineStartedAt
        }
      )
      result = finalized.result
      effectiveParsedForFraming = finalized.effectiveParsed
      timeSoftReopen = finalized.timeSoftReopen
      keywordLeader = finalized.keywordLeader
    } else {
      const hybrid =
        (await fuseHybridMatches({
          displayClue: normalizedClue,
          pairClue,
          items,
          filterClue: buildFilterClueFromParsed(merged),
          parsed: merged,
          clueEmbeddingText,
          ...(queryVector
            ? { queryVector }
            : {
                requestQueryEmbedding: (text: string) =>
                  requestQueryEmbeddingOnce(text, 'hybrid_clue')
              }),
          pageContextMode,
          ...(currentTabDomain !== undefined ? { currentTabDomain } : {}),
          trace,
          ...(noteMatches.size > 0 ? { noteMatches } : {}),
          ...(linkStatusByItemId.size > 0 ? { linkStatusByItemId } : {}),
          ...(sessionConditions.length > 0 ? { conditions: sessionConditions, conditionTurn } : {}),
          itemsSource: candidateItemsSource,
          rawIntent: understood.parsed.intent ?? null,
          gateA: nonRecallGateTiming.nonRecallGate ?? null,
          nowMs: pipelineStartedAt
        })) ?? null

      if (hybrid) {
        usedHybrid = true
        result = hybrid.result
        effectiveParsedForFraming = hybrid.effectiveParsed
        timeSoftReopen = hybrid.timeSoftReopen
        keywordLeader = hybrid.keywordLeader
        ascendRelativeFallback = hybrid.ascendRelativeFallback
      } else {
        const finalized = await finalizeKeywordResult(
          normalizedClue,
          items,
          merged,
          { mode: pageContextMode, currentTabDomain },
          pairClue,
          {
            ...(noteMatches.size > 0 ? { noteMatches } : {}),
            ...(linkStatusByItemId.size > 0 ? { linkStatusByItemId } : {}),
            ...(sessionConditions.length > 0
              ? { conditions: sessionConditions, conditionTurn }
              : {}),
            itemsSource: candidateItemsSource,
            nowMs: pipelineStartedAt
          }
        )
        result = finalized.result
        effectiveParsedForFraming = finalized.effectiveParsed
        timeSoftReopen = finalized.timeSoftReopen
        keywordLeader = finalized.keywordLeader
      }
    }

    const retrieveMs = Date.now() - retrieveStartedAt
    const postProcessStartedAt = Date.now()

    // SANE synopsis 融合：弱/空/protected 全触发；A0 先返回、A1 异步补位。
    // 与条件裁决互斥（每 query 至多 1 次选序 LLM）；危机/身份/非检索由 shouldTriggerSane 排除。
    if (!isOmniboxEntry) {
      if (!shouldOmitClueLlmCompleterWhenBrowserOffline(readBrowserOnline())) {
        await ensureClueLlmCompleterReady()
      }
      const saneComplete = shouldOmitClueLlmCompleterWhenBrowserOffline(readBrowserOnline())
        ? null
        : getClueLlmCompleter()
      // SANE：弱/空/protected 触发；强 top_pick 且 !protected 不抢 fitContext 裁决席位
      // 纯约束邻域且 fitContext 空 → skip；fitContext 非空亦 skip 让位契合重排（纠错七）
      // top1LexicalHits<3：keywordLeaderProtected 不跳同步裁决、不锁 abstain（纠错十九 · S4）
      const fitContext = effectiveParsedForFraming.fitContext ?? []
      const skipConstraintNeighborhood = usedConstraintNeighborhood && fitContext.length === 0
      const skipForFitContext = fitContext.length > 0
      const a0Outcome = result.outcome
      const top1ForLexical = result.topPick ?? result.alsoPossible[0] ?? null
      const top1LexicalHitsEarly = countTop1LexicalHits(merge.effectiveRaw, top1ForLexical)
      keywordLeaderForSane =
        keywordLeader.protected && top1LexicalHitsEarly < STRONG_LEXICAL_HIT_MIN
          ? { ...keywordLeader, protected: false }
          : keywordLeader
      const sanePrepared = prepareSanePendingResult({
        a0Result: result,
        query: merge.effectiveRaw,
        complete: saneComplete,
        online: readBrowserOnline(),
        skip: skipConstraintNeighborhood || skipForFitContext,
        keywordLeader: keywordLeaderForSane,
        trace
      })
      result = sanePrepared.result
      const saneOutcome: string | undefined = sanePrepared.shouldRun
        ? 'pending'
        : (sanePrepared.meta.triggerReason ?? 'skipped')
      let adjudicateOutcome: string | undefined
      // DEV：A0 交付瞬间记触发判定（不记 clue）；UI 接受态稍后补写
      void recordSaneFusionDevDecision({
        triggered: sanePrepared.meta.triggered,
        triggerReason: sanePrepared.meta.triggerReason,
        status: sanePrepared.meta.status,
        mode: sanePrepared.meta.mode ?? null,
        a1SelectedCount: null,
        rankedCountAfter: result.totalRankedCount,
        latencyMs: null,
        fallbackReason: sanePrepared.meta.fallbackReason,
        keywordLeaderProtected: sanePrepared.meta.keywordLeaderProtected,
        uiPush: sanePrepared.shouldRun ? 'awaiting' : 'not_applicable'
      })
      if (sanePrepared.shouldRun) {
        saneShouldRunAsync = true
        skipNarrowPolishForQuota = true
        trace('info', 'SANE：A0 先交付，A1 异步补位', {
          keywordLeaderProtected: keywordLeaderForSane.protected,
          rankedCount: result.totalRankedCount,
          triggerReason: sanePrepared.meta.triggerReason
        })
      } else {
        // 未触发 SANE → 保留既有条件裁决（fitContext 非空或弱档；原 skip 条件）
        const adjudicateComplete = saneComplete
        const adjudicated = await completeConditionalLlmAdjudicate({
          result,
          query: merge.effectiveRaw,
          complete: adjudicateComplete,
          online: readBrowserOnline(),
          skip: skipConstraintNeighborhood,
          fitContext,
          softAvoidContext: effectiveParsedForFraming.softAvoidContext ?? [],
          objectTypes: effectiveParsedForFraming.objectTypes ?? [],
          trace,
          replyLanguage: stickyReply
        })
        result = adjudicated.result
        adjudicateOutcome = adjudicated.meta.triggered
          ? (adjudicated.meta.rerankStatus ?? 'triggered')
          : 'skipped'
        if (adjudicated.meta.triggered && adjudicated.meta.called) {
          skipNarrowPolishForQuota = true
        }
        if (adjudicated.meta.triggered) {
          trace('info', 'LLM 裁决：汇合点完成', {
            called: adjudicated.meta.called,
            fitMode: adjudicated.meta.fitMode,
            rerankStatus: adjudicated.meta.rerankStatus,
            triggerReason: adjudicated.meta.triggerReason,
            top1LexicalHits: adjudicated.meta.top1LexicalHits,
            latencyMs: adjudicated.meta.latencyMs,
            outcome: result.outcome,
            emptyKind: result.emptyKind ?? null
          })
        }
        // 纠错轮5（B）：裁决判空后回落升维相对池（仅 ascend；非 ascend 仍诚实空）
        const beforeFallbackOutcome = result.outcome
        result = applyAscendRelativeFallbackAfterAdjudicate(result, ascendRelativeFallback, {
          ascendWiden: effectiveParsedForFraming.dialogOperators?.includes('ascend_widen') === true
        })
        if (beforeFallbackOutcome === 'no_match' && result.outcome === 'need_a_clue') {
          trace('info', 'Hybrid：裁决判空后回落升维相对交付', {
            fallbackCount: result.alsoPossible.length
          })
        }
      }
      // 环补 a0/sane/adjudicate（不写 clue 原文）
      recordBridgeCorroborationObservation({
        contentTerms: effectiveParsedForFraming.contentTerms ?? [],
        bridgeTerms: effectiveParsedForFraming.bridgeTerms ?? [],
        candidates: [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible],
        result,
        a0Outcome,
        ...(saneOutcome !== undefined ? { saneOutcome } : {}),
        ...(adjudicateOutcome !== undefined ? { adjudicateOutcome } : {}),
        finalOutcome: result.outcome,
        gateA: nonRecallGateTiming.nonRecallGate ?? null,
        mergeHybridObservation: true
      })
    }

    const withMeta = attachDialogMeta(result, {
      clue: normalizedClue,
      parsed: restorePreferenceOperatorForDialog(effectiveParsedForFraming),
      effectiveClue: merge.effectiveRaw,
      conditions: sessionConditions,
      ...(merge.topicSwitched ? { topicSwitched: true } : {})
    })

    // Dreaming Phase 4：命题级命中计数（设计稿 §9.2；记在自有 store，不得复用 settledCount）。
    // 在后端计数（Side Panel 没有 ownerId）；fail-open：计数失败只记日志，不挡响应。
    if (noteMerge.ownerId) {
      const countedMatches = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
      for (const match of countedMatches) {
        const provenance = match.noteProvenance
        if (!provenance) {
          continue
        }
        await memoryNotesMetaRepository
          .recordNoteHit(noteMerge.ownerId, provenance.noteId, provenance.matchKind ?? 'literal')
          .catch(() => {
            // recordNoteHit 内部已记日志；此处不再抛错。
          })
      }
    }

    if (isOmniboxEntry) {
      const pipelineTiming: RecallPipelineTiming = {
        understandMs,
        candidateLoadMs,
        retrieveMs,
        totalMs: Date.now() - pipelineStartedAt,
        understandSource: understood.source,
        usedHybrid,
        ...(timeSoftReopen ? { timeSoftReopen: true } : {})
      }
      trace('info', 'Omnibox 本机快跳：流水线结束', {
        durationMs: pipelineTiming.totalMs,
        usedHybrid,
        timeSoftReopen,
        understandSource: understood.source,
        outcome: withMeta.outcome,
        topPickId: withMeta.topPick?.item.id ?? null
      })
      return {
        ...withMeta,
        pipelineTiming,
        ...pickUnderstandAttributionFields(understood)
      }
    }

    const enrichedRaw = enrichEmptyRecallResult(withMeta, items, effectiveParsedForFraming)
    const enriched = attachEvidenceToRecallResult(enrichedRaw, {
      parsed: effectiveParsedForFraming,
      rawParsedBeforeReopen: merged,
      nowMs: pipelineStartedAt,
      timeSoftReopen
    })

    // narrow 与 framing LLM 输入互不依赖（narrow 看芯片/邻域宽；framing 看 facts）→ 并行
    // 已知权衡：并行可能同轮双计 hosted LLM 配额（竞态）；不改计数实现，记为已知取舍。
    // SANE pending：只用规则 framing，尽快返回 A0（A1 异步补位；不叠 framing LLM）。
    const withFramingRules = attachRecallFraming(enriched, replyTranslate)
    if (skipNarrowPolishForQuota) {
      trace('info', 'Narrow 举例：本轮已用选序席位，跳过 LLM 润色以抵消配额', {
        rerankStatus: enriched.rerankStatus ?? null,
        sanePending: saneShouldRunAsync
      })
    }
    // 触发轮不传 complete → 只用确定性举例，不烧 narrow_polish 配额
    const narrowPromise = attachComposerNarrowExamplesIfNeeded(enriched, {
      clue: normalizedClue,
      parsed: effectiveParsedForFraming,
      trace,
      ...(!skipNarrowPolishForQuota && complete ? { complete } : {})
    })
    const framingLlmPromise =
      saneShouldRunAsync || !complete
        ? Promise.resolve(withFramingRules)
        : attachRecallFramingLlmPolish(withFramingRules, {
            complete,
            ...(completeDetailed ? { completeDetailed } : {}),
            clue: normalizedClue,
            parsed: effectiveParsedForFraming,
            trace,
            replyLanguage: stickyReply,
            translate: replyTranslate
          })
    const [withNarrowExamples, withFramingLlm] = await Promise.all([
      narrowPromise,
      framingLlmPromise
    ])
    const withPolishMerged: RecallResult = {
      ...withFramingLlm,
      ...(withNarrowExamples.composerNarrowExamples
        ? { composerNarrowExamples: withNarrowExamples.composerNarrowExamples }
        : {})
    }

    const withFollowUp = attachEnvironmentFollowUpIfNeeded(withPolishMerged, {
      clue: normalizedClue,
      trace
    })

    const postProcessMs = Date.now() - postProcessStartedAt
    const pipelineTiming: RecallPipelineTiming = {
      understandMs,
      candidateLoadMs,
      retrieveMs,
      postProcessMs,
      totalMs: Date.now() - pipelineStartedAt,
      understandSource: understood.source,
      usedHybrid,
      ...(queryEmbedMs > 0 ? { queryEmbedMs } : {}),
      ...(timeSoftReopen ? { timeSoftReopen: true } : {}),
      ...nonRecallGateTiming
    }

    const finalResult = withReplyLang({
      ...withFollowUp,
      pipelineTiming,
      ...pickUnderstandAttributionFields(understood),
      visibleProgressStages: [...visibleProgressStages]
    })

    // A0 已定版：异步跑 A1；超时/失败静默回落（回调仍推送 fallback 元数据，UI 可不改卡）。
    if (saneShouldRunAsync) {
      const saneComplete = shouldOmitClueLlmCompleterWhenBrowserOffline(readBrowserOnline())
        ? null
        : getClueLlmCompleter()
      const onUpdate = options?.onSaneFusionUpdate
      void runSaneFusionFill({
        a0Result: finalResult,
        query: merge.effectiveRaw,
        complete: saneComplete,
        online: readBrowserOnline(),
        skip: false,
        // 与 prepareSanePendingResult 同口径：弱词面不锁 protected（纠错十九 · S4 / FZ-14）
        keywordLeader: keywordLeaderForSane,
        // 双池 RRF 邻域 ≤50（与 buildRecallResult 池软顶对齐）
        candidatePool: [
          ...(finalResult.topPick ? [finalResult.topPick] : []),
          ...finalResult.alsoPossible
        ],
        trace
      })
        .then(({ result: filled, meta: fillMeta }) => {
          // DEV：A1 终态（选中数 / 耗时 / mode）；uiPush 仍 awaiting，等推送后 UI 写回
          void recordSaneFusionDevDecision({
            triggered: true,
            triggerReason: fillMeta.triggerReason,
            status: fillMeta.status,
            mode: fillMeta.mode ?? null,
            a1SelectedCount: fillMeta.a1SelectedCount,
            rankedCountAfter: filled.totalRankedCount,
            latencyMs: fillMeta.latencyMs,
            fallbackReason: fillMeta.fallbackReason,
            keywordLeaderProtected: fillMeta.keywordLeaderProtected,
            uiPush: 'awaiting'
          })
          const patched = withReplyLang(attachRecallFraming(filled, replyTranslate))
          onUpdate?.({ result: patched })
        })
        .catch(error => {
          trace('warn', 'SANE：异步补位异常（已忽略）', {
            error: error instanceof Error ? error.message : String(error)
          })
        })
    }

    trace('info', 'Hybrid Recall：流水线结束', {
      durationMs: pipelineTiming.totalMs,
      understandMs: pipelineTiming.understandMs,
      candidateLoadMs: pipelineTiming.candidateLoadMs,
      queryEmbedMs: pipelineTiming.queryEmbedMs,
      retrieveMs: pipelineTiming.retrieveMs,
      postProcessMs: pipelineTiming.postProcessMs,
      usedHybrid,
      understandSource: understood.source,
      understandMode: understood.mode,
      outcome: finalResult.outcome,
      emptyKind: finalResult.emptyKind ?? null,
      relatedGuessId: finalResult.relatedGuess?.item.id ?? null,
      followUpSource: finalResult.assistantFollowUp?.source ?? 'rules',
      topPickId: finalResult.topPick?.item.id ?? null,
      narrowExampleCount: finalResult.composerNarrowExamples?.length ?? 0,
      framingSource: finalResult.recallFraming?.source ?? null,
      sanePending: saneShouldRunAsync
    })

    return finalResult
  }
}
