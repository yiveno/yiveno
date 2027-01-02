import type { LlmParsedClueProposalInput } from '@/core/recall/understand/llm-parsed-clue-proposal'
import {
  dropMisleadingNoteContentTerm,
  groundBehaviorHints,
  groundObjectTypes,
  groundTimeLabel,
  preservePlatformChannelTerms,
  preserveVideoGenreContentTerms,
  promoteClueSurfaceBridgeTermsToContent,
  stripGroundedSurfacesFromTerms
} from '@/core/recall/understand/ground-llm-parse-slots'
import { inferPreferenceOperatorFromClue } from '@/core/recall/understand/infer-preference-operator-from-clue'
import { shouldReclassifyQuestionAsRecall } from '@/core/recall/understand/reclassify-question-as-recall'
import {
  salvageCjkContentTokensFromClue,
  salvageLatinEntityTokensFromClue
} from '@/core/recall/understand/should-bypass-non-recall-for-vault-hit'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { reconcilePositiveAndExcludeTerms } from '@/core/recall/exclude-content-terms'
import {
  extractExcludeObjectTypes,
  reconcileObjectTypesWithExclude
} from '@/core/recall/exclude-object-types'
import {
  clueImpliesSongObjectType,
  dropWeakPageObjectType,
  extractContentTerms,
  extractContentTermsAfterCluePeel,
  parseRecallClue,
  reinforceBookmarkObjectType,
  reinforceRecentlySavedBehavior,
  reinforceSongObjectType,
  resolveRecallClueConfidence,
  resolveRecallTimeField,
  resolveRelativeTimeRange,
  songObjectTypeCompoundSurfacesInClue,
  timeConfidenceForRelativeLabel,
  timeFieldAllowsHardFilter
} from '@/core/recall/parse-recall-clue'
import { salvageEmotionFitPhrasesFromClue } from '@/core/recall/parse-recall-clue-lexicon'
import {
  ConditionCertaintySchema,
  ParsedRecallClueSchema,
  type ConditionCertainty,
  type ParsedClueCertainty,
  type ParsedRecallClue
} from '@/core/recall/parse-recall-clue-types'

/** 标量确定度；非法 / 缺省 → undefined（消费侧按 neutral；不把畸形写成 neutral）。 */
function normalizeCertaintyScalar(raw: unknown): ConditionCertainty | undefined {
  if (raw === undefined || raw === null) {
    return undefined
  }
  const parsed = ConditionCertaintySchema.safeParse(raw)
  return parsed.success ? parsed.data : undefined
}

/** 多值 map；非法键值丢弃；空 map → undefined。 */
function normalizeCertaintyMap(raw: unknown): Record<string, ConditionCertainty> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined
  }
  const out: Record<string, ConditionCertainty> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const normalizedKey = key.trim().toLowerCase()
    if (!normalizedKey) {
      continue
    }
    const parsed = ConditionCertaintySchema.safeParse(value)
    if (!parsed.success) {
      continue
    }
    out[normalizedKey] = parsed.data
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * LLM certainty → ParsedRecallClue.certainty（透传，不落地、不参与 grounding）。
 * 缺省 / 畸形槽位不写（消费侧按 neutral）。
 */
function mapProposalCertainty(
  proposal: LlmParsedClueProposalInput
): ParsedClueCertainty | undefined {
  const raw = proposal.certainty
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const timeRange = normalizeCertaintyScalar(raw.timeRange)
  const preferenceOperator = normalizeCertaintyScalar(raw.preferenceOperator)
  const contentTerms = normalizeCertaintyMap(raw.contentTerms)
  const objectTypes = normalizeCertaintyMap(raw.objectTypes)
  if (!timeRange && !preferenceOperator && !contentTerms && !objectTypes) {
    return undefined
  }
  return {
    ...(timeRange ? { timeRange } : {}),
    ...(preferenceOperator ? { preferenceOperator } : {}),
    ...(contentTerms ? { contentTerms } : {}),
    ...(objectTypes ? { objectTypes } : {})
  }
}

/**
 * 约束槽位存在时剥掉的模型残留词（具名常量，原内联匿名 Set）。
 * 与 `WEAK_PREFERENCE_RESIDUAL_TERMS` 分工不同：那里管「弱偏好残留不过佐证门」，
 * 这里管「模型在刚存/类型约束线索里常残留的虚词」；两表词面无重叠，不合并。
 * 词汇与近期副词/保存动词同源（just/recently/newly + saved/stored/collected/bookmarked
 * 及其原形/复数），另加 ago/now。`ed` 是模型切词残片，已去掉——它不是词。
 */
const CONSTRAINT_SLOT_NOISE_TERMS = new Set([
  'just',
  'saved',
  'save',
  'stored',
  'store',
  'collected',
  'collect',
  'bookmark',
  'bookmarks',
  'bookmarked',
  'recently',
  'newly',
  'ago',
  'now',
  'watched',
  'watching',
  'watch',
  'listened',
  'listening',
  'listen',
  'viewed',
  'view',
  'saw',
  'read',
  '看',
  '看过',
  '看看',
  '收藏',
  '收藏过',
  '存',
  '存过',
  '读',
  '读过',
  '听',
  '听过'
])

/** bridgeTerms 写入 Parsed 的上限（与检索侧去重后截断一致）。 */
const BRIDGE_TERMS_MAX = 12

/** fitContext / softAvoidContext 短语上限。 */
const FIT_CONTEXT_PHRASE_MAX = 4
const FIT_CONTEXT_PHRASE_CHAR_MAX = 48

/**
 * 规范化处境软槽短语：去空、截长、去重、上限 4。
 * 不拆 token——保留「late-night coding」类短语供重排与回声。
 */
export function normalizeFitContextPhrases(raw: readonly string[] | null | undefined): string[] {
  if (!raw || raw.length === 0) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue
    }
    const trimmed = item.trim().replace(/\s+/g, ' ').slice(0, FIT_CONTEXT_PHRASE_CHAR_MAX)
    if (!trimmed) {
      continue
    }
    const key = normalizeRecallText(trimmed)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(trimmed)
    if (out.length >= FIT_CONTEXT_PHRASE_MAX) {
      break
    }
  }
  return out
}

/**
 * 从正词 / 排除词中剔除已落入 fit/softAvoid 的 token，防情绪状态词污染检索。
 */
function stripFitPhrasesFromTerms(terms: string[], fitPhrases: readonly string[]): string[] {
  if (terms.length === 0 || fitPhrases.length === 0) {
    return terms
  }
  const blocked = new Set<string>()
  for (const phrase of fitPhrases) {
    const folded = normalizeRecallText(phrase)
    if (!folded) {
      continue
    }
    blocked.add(folded)
    for (const token of folded.split(/[^\p{L}\p{N}]+/u)) {
      if (token.length >= 2) {
        blocked.add(token)
      }
    }
  }
  return terms.filter(term => {
    const folded = normalizeRecallText(term)
    return Boolean(folded) && !blocked.has(folded)
  })
}

/**
 * 将 LLM 提议映射为编排层可消费的 ParsedRecallClue（确定性）。
 * - contentTerms：短语拆 token（正向）
 * - bridgeTerms：跨语言桥接（retrieval-only）；与 contentTerms 去重、与 exclude 冲突剔除、上限 12
 * - excludeContentTerms：明确排除；与正词冲突时消解
 * - fitContext / softAvoidContext：处境软槽；不进 ConditionSlot；情绪词从 content/exclude 剥离
 * - objectTypes / behaviorHints：须在线索中有词面支撑
 * - objectTypeOther：未知类型原文词 → 去重追加进 contentTerms，永不进 objectTypes 硬筛
 * - confidence：按槽位重算（忽略模型自评；hasContent 仍只看 contentTerms）
 * - certainty：措辞确定度透传（不落地、不参与 grounding；与 preferenceOperator 同理）
 */
export function mapLlmProposalToParsedClue(
  clue: string,
  proposal: LlmParsedClueProposalInput,
  nowMs: number
): ParsedRecallClue {
  const raw = clue.trim()
  const normalized = normalizeRecallText(raw)

  let fitContext = normalizeFitContextPhrases(proposal.fitContext ?? undefined)
  const softAvoidContext = normalizeFitContextPhrases(proposal.softAvoidContext ?? undefined)
  const fitPhrasePool = [...fitContext, ...softAvoidContext]

  // fitContext 非空且模型未填 timeLabel → 不词典覆写状态时间词（今天心情 ≠ 今天存的）
  const modelTimeEmpty = proposal.timeLabel == null || proposal.timeLabel === undefined
  const timeLabel =
    fitContext.length > 0 && modelTimeEmpty ? undefined : groundTimeLabel(clue, proposal.timeLabel)
  const timeField = timeLabel ? resolveRecallTimeField(clue) : undefined
  const baseTimeRange = timeLabel ? resolveRelativeTimeRange(timeLabel, nowMs) : undefined
  const timeRange =
    baseTimeRange && timeField ? { ...baseTimeRange, field: timeField } : baseTimeRange
  const labelTimeConfidence = timeLabel ? timeConfidenceForRelativeLabel(timeLabel) : undefined
  const timeConfidence =
    timeField && !timeFieldAllowsHardFilter(timeField) ? 'low' : labelTimeConfidence

  let objectTypes = groundObjectTypes(clue, proposal.objectTypes ?? undefined) ?? []
  let behaviorHints = groundBehaviorHints(clue, proposal.behaviorHints ?? undefined) ?? []
  objectTypes = dropWeakPageObjectType(normalized, objectTypes)
  objectTypes = reinforceBookmarkObjectType(normalized, objectTypes)
  objectTypes = reinforceSongObjectType(normalized, objectTypes)
  if (objectTypes.includes('code') && objectTypes.includes('article')) {
    objectTypes = objectTypes.filter(type => type !== 'article')
  }
  // 否定类型：reinforce 之后再摘除，确保不得进 objectTypes / typeAnchor
  const excludeObjectTypesRaw = extractExcludeObjectTypes(normalized)
  const headObjectType = objectTypes[0]
  const reconciledObjectTypes = reconcileObjectTypesWithExclude({
    objectTypes,
    excludeObjectTypes: excludeObjectTypesRaw,
    ...(headObjectType ? { typeAnchor: headObjectType } : {})
  })
  objectTypes = reconciledObjectTypes.objectTypes
  const excludeObjectTypes = reconciledObjectTypes.excludeObjectTypes
  behaviorHints = reinforceRecentlySavedBehavior(normalized, behaviorHints)

  const noteHint = proposal.noteHint === true ? true : undefined
  const portraitQuery = proposal.portraitQuery === true ? true : undefined

  // 偏好算子：语义判断，不做词面 grounding；直接透传（坏值已在 proposal .catch 置空）
  let preferenceOperator =
    proposal.preferenceOperator === 'most_frequent' ||
    proposal.preferenceOperator === 'favorite' ||
    proposal.preferenceOperator === 'recent_frequent'
      ? proposal.preferenceOperator
      : undefined
  let preferenceTarget =
    proposal.preferenceTarget === 'site' || proposal.preferenceTarget === 'page'
      ? proposal.preferenceTarget
      : preferenceOperator
        ? ('site' as const)
        : undefined

  // R7：未知类型出口；非法/超长在此丢弃本字段（与 proposal schema catch 同口径）
  const objectTypeOtherTrimmed =
    typeof proposal.objectTypeOther === 'string' ? proposal.objectTypeOther.trim() : ''
  const objectTypeOther =
    objectTypeOtherTrimmed.length >= 1 && objectTypeOtherTrimmed.length <= 40
      ? objectTypeOtherTrimmed
      : undefined

  // 先 peel filler（含中文 how-to/疑问框），避免整句 CJK 作单一 contentTerm
  let contentTerms = stripGroundedSurfacesFromTerms(
    clue,
    extractContentTermsAfterCluePeel(proposal.contentTerms.join(' ')),
    {
      ...(timeLabel ? { timeLabel } : {}),
      ...(objectTypes.length > 0 ? { objectTypes } : {}),
      ...(behaviorHints.length > 0 ? { behaviorHints } : {})
    }
  )
  contentTerms = dropMisleadingNoteContentTerm(normalized, contentTerms)
  // 平台/渠道表面：clue 中出现则确定性补回，避免模型只留主题词挤掉来源实体
  contentTerms = preservePlatformChannelTerms(clue, contentTerms)
  // 线索表面中文主题：仅当已有非空 content 且尚无 CJK 时并入（防英文-only 丢掉用户字面；
  // 空 content 不发明主题，避免「你好」+ 仅 bridge 被抬成 hasContent）。
  // 须在 preserveVideoGenre 之前：否则「电影」等子体裁会把 hasCjkContent 判真，挡住「漫威」等主题。
  {
    const hasCjkContent = contentTerms.some(term => /[\u3400-\u9fff]/.test(term))
    const hasLatinContent = contentTerms.some(term => /[A-Za-z]/.test(term))
    // 纠错十四：模型已有英文 content 时不再并入线索表层中文（避免 df=0 缺席核抬高覆盖率门）
    if (contentTerms.length > 0 && !hasCjkContent && !hasLatinContent) {
      const clueSurfaceTerms = parseRecallClue(clue, { nowMs }).contentTerms
      const seen = new Set(contentTerms.map(term => normalizeRecallText(term)).filter(Boolean))
      for (const term of clueSurfaceTerms) {
        const folded = normalizeRecallText(term)
        if (!folded || !/[\u3400-\u9fff]/.test(folded) || seen.has(folded)) {
          continue
        }
        seen.add(folded)
        contentTerms.push(folded)
      }
    }
  }
  // video+电影/纪录片/movie/documentary：确定性保留子体裁词（防剥光落入脏约束邻域）
  contentTerms = preserveVideoGenreContentTerms(clue, objectTypes, contentTerms)

  // 刚存/类型约束线索：剥掉模型常残留的虚词，避免挡约束邻域；保留真实内容词
  const hasConstraintSlots =
    objectTypes.length > 0 && (Boolean(timeRange) || behaviorHints.includes('recently_saved'))
  if (hasConstraintSlots) {
    contentTerms = contentTerms.filter(term => !CONSTRAINT_SLOT_NOISE_TERMS.has(term))
  }

  // 在虚词剥离之后追加 other，避免被 CONSTRAINT_SLOT_NOISE_TERMS 误伤；不参与 grounding 剥离
  if (objectTypeOther) {
    const otherTerms = extractContentTerms(objectTypeOther)
    const seen = new Set(contentTerms)
    for (const term of otherTerms) {
      if (!seen.has(term)) {
        seen.add(term)
        contentTerms.push(term)
      }
    }
  }

  const excludeFromProposal = extractContentTerms((proposal.excludeContentTerms ?? []).join(' '))
  const reconciled = reconcilePositiveAndExcludeTerms({
    contentTerms,
    excludeContentTerms: excludeFromProposal
  })
  contentTerms = stripFitPhrasesFromTerms(reconciled.contentTerms, fitPhrasePool)
  const excludeContentTerms = stripFitPhrasesFromTerms(
    reconciled.excludeContentTerms,
    fitPhrasePool
  )

  // 曲目复合已消费为 song： enrichment 后残留风格词（如失恋）入 fitContext
  let emptiedContentForSongCompound = false
  if (
    clueImpliesSongObjectType(normalized) &&
    songObjectTypeCompoundSurfacesInClue(normalized).length > 0 &&
    contentTerms.length > 0
  ) {
    fitContext = normalizeFitContextPhrases([...fitContext, ...contentTerms])
    contentTerms = []
    emptiedContentForSongCompound = true
  }

  // content 与 fitContext 皆空 → 线索原文情绪词表子串打捞（纠错八 · 与规则路径同口径）
  if (contentTerms.length === 0 && fitContext.length === 0) {
    const salvaged = salvageEmotionFitPhrasesFromClue(clue)
    if (salvaged.length > 0) {
      fitContext = normalizeFitContextPhrases(salvaged)
    }
  }

  // bridgeTerms：仅检索用；与 contentTerms 去重；与 exclude 冲突时 exclude 优先；上限 12
  const contentTermNorm = new Set(
    contentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const excludeTermNorm = new Set(
    excludeContentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const bridgeSeen = new Set<string>()
  const bridgeRaw: string[] = []
  for (const term of extractContentTerms((proposal.bridgeTerms ?? []).join(' '))) {
    const bridgeNormalized = normalizeRecallText(term)
    if (
      !bridgeNormalized ||
      contentTermNorm.has(bridgeNormalized) ||
      excludeTermNorm.has(bridgeNormalized)
    ) {
      continue
    }
    if (bridgeSeen.has(bridgeNormalized)) {
      continue
    }
    bridgeSeen.add(bridgeNormalized)
    bridgeRaw.push(bridgeNormalized)
    if (bridgeRaw.length >= BRIDGE_TERMS_MAX) {
      break
    }
  }
  const promoteBlocklist = new Set<string>()
  for (const phrase of [...fitContext, ...softAvoidContext]) {
    for (const token of normalizeRecallText(phrase).split(/[^\p{L}\p{N}]+/u)) {
      if (token) {
        promoteBlocklist.add(token)
      }
    }
  }
  if (clueImpliesSongObjectType(normalized)) {
    for (const surface of songObjectTypeCompoundSurfacesInClue(normalized)) {
      for (const token of normalizeRecallText(surface).split(/[^\p{L}\p{N}]+/u)) {
        if (token) {
          promoteBlocklist.add(token)
        }
      }
      promoteBlocklist.add(normalizeRecallText(surface))
    }
  }
  // 线索原文已出现的 bridge → content（防英文 content + 单中文 bridge 整类空）
  const promotedSlots = promoteClueSurfaceBridgeTermsToContent(clue, contentTerms, bridgeRaw, {
    additionalPromoteBlocklist: promoteBlocklist,
    ...(objectTypes.length > 0 ? { consumedObjectTypes: objectTypes } : {})
  })
  contentTerms = promotedSlots.contentTerms
  // 有类型约束且 content 已空（情歌剥空 / 动词+类型只剩锚）→ 清 bridge 打通约束邻域
  // 无类型时保留纯 bridge（retrieval-only；hasContent 不因 bridge 抬高）
  const bridgeTerms =
    contentTerms.length === 0 && (objectTypes.length > 0 || emptiedContentForSongCompound)
      ? []
      : promotedSlots.bridgeTerms

  const hasTime = Boolean(timeRange)
  const hasObject = objectTypes.length > 0
  const hasBehavior = behaviorHints.length > 0
  const hasNote = noteHint === true
  const typeAnchor = reconciledObjectTypes.typeAnchor
  const certainty = mapProposalCertainty(proposal)

  // 纠错十六：闭集兜底 preferenceOperator（排除具名站点活动问句）
  const inferredPreference = inferPreferenceOperatorFromClue(raw)
  if (inferredPreference && !preferenceOperator) {
    preferenceOperator = inferredPreference.preferenceOperator
    preferenceTarget = preferenceTarget ?? inferredPreference.preferenceTarget
  }

  // 纠错十五：问句 intent 槽位掏空时打捞主题锚，供改判与 contentTerms 回写
  if (proposal.intent === 'question' && contentTerms.length === 0) {
    const seenSalvage = new Set<string>()
    const salvagedTopic: string[] = []
    for (const token of [
      ...salvageCjkContentTokensFromClue(clue),
      ...salvageLatinEntityTokensFromClue(clue)
    ]) {
      const folded = normalizeRecallText(token)
      if (!folded || seenSalvage.has(folded)) {
        continue
      }
      seenSalvage.add(folded)
      salvagedTopic.push(folded)
    }
    if (salvagedTopic.length > 0) {
      contentTerms = salvagedTopic
    }
  }

  // confidence：hasContent 只看打捞后的 contentTerms（纠错十六 · 不因打捞前空槽降置信）
  const hasContent = contentTerms.length > 0

  // 问句式召回护栏：已有具体槽位 + 找回锚 → 改判 recall，清空 assistantReply
  const reclassifyAsRecall = shouldReclassifyQuestionAsRecall({
    clue: raw,
    intent: proposal.intent,
    contentTerms,
    objectTypeOther
  })
  const crisisFlag = proposal.crisis_flag === true
  const resolvedIntent = crisisFlag
    ? 'chitchat'
    : preferenceOperator || reclassifyAsRecall
      ? 'recall'
      : proposal.intent

  const nonRecallReply =
    proposal.reply_if_non_recall?.trim() || proposal.assistantReply?.trim() || ''

  return ParsedRecallClueSchema.parse({
    raw,
    contentTerms,
    confidence: resolveRecallClueConfidence({
      hasTime,
      hasObject,
      hasBehavior,
      hasNote,
      hasContent
    }),
    ...(timeRange ? { timeRange } : {}),
    ...(timeConfidence ? { timeConfidence } : {}),
    ...(hasObject ? { objectTypes } : {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(objectTypeOther ? { objectTypeOther } : {}),
    ...(hasBehavior ? { behaviorHints } : {}),
    ...(preferenceOperator ? { preferenceOperator } : {}),
    ...(preferenceTarget ? { preferenceTarget } : {}),
    ...(noteHint ? { noteHint } : {}),
    ...(portraitQuery ? { portraitQuery } : {}),
    ...(excludeContentTerms.length > 0 ? { excludeContentTerms } : {}),
    ...(excludeObjectTypes.length > 0 ? { excludeObjectTypes } : {}),
    ...(bridgeTerms.length > 0 ? { bridgeTerms } : {}),
    ...(fitContext.length > 0 ? { fitContext } : {}),
    ...(softAvoidContext.length > 0 ? { softAvoidContext } : {}),
    ...(certainty ? { certainty } : {}),
    ...(crisisFlag ? { crisisFlag: true } : {}),
    ...(resolvedIntent && resolvedIntent !== 'recall' ? { intent: resolvedIntent } : {}),
    ...(resolvedIntent && resolvedIntent !== 'recall' && !crisisFlag && nonRecallReply
      ? { assistantReply: nonRecallReply.slice(0, 280) }
      : {})
  })
}
