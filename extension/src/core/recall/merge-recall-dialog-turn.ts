/**
 * 对话式 Recall：多轮槽位合并（确定性 · 非 UI 拼串）。
 * 本轮理解结果 refine accumulated；短补充（如 yesterday）不得冲掉 prior content。
 */

import {
  mergeSessionConditions,
  relevanceForTurnsSinceMentioned,
  type ScoredCondition
} from '@/core/recall/condition-credibility'
import { dropContentTermsNearDuplicateOfExcluded } from '@/core/recall/content-term-near-duplicate'
import {
  applyDialogCorrectionToConditions,
  hasDialogCorrectionSignal
} from '@/core/recall/dialog-correction'
import {
  normalizeExcludeContentTerms,
  reconcilePositiveAndExcludeTerms
} from '@/core/recall/exclude-content-terms'
import {
  normalizeExcludeObjectTypes,
  reconcileObjectTypesWithExclude
} from '@/core/recall/exclude-object-types'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { parseRecallClue, resolveRecallClueConfidence } from '@/core/recall/parse-recall-clue'
import {
  ParsedRecallClueSchema,
  type ParsedRecallClue,
  type PreferenceOperator,
  type PreferenceTarget,
  type RecallBehaviorHint,
  type RecallDialogOperator,
  type RecallObjectType
} from '@/core/recall/parse-recall-clue-types'
import {
  applyDialogOperators,
  clueHasDiscourseMarker,
  contentTermsForAscendWidenMerge,
  parsedHasAscendWiden,
  parsedHasHedgeTypeSubstitute
} from '@/core/recall/recall-dialog-operators'

/** 主题明显切换：本轮实质内容词与 prior 无重叠时，不强行并入旧线索。 */
export function isClearTopicSwitch(
  accumulated: ParsedRecallClue,
  current: ParsedRecallClue,
  currentUtterance?: string
): boolean {
  // 纠正信号豁免：exclude 命中 prior 正词 / 纠正句式 → 不清 accumulated
  if (hasDialogCorrectionSignal(accumulated, current, currentUtterance)) {
    return false
  }
  // 升维/放宽 / 对冲类型替代：放宽或软替代，不当换题清线程
  if (parsedHasAscendWiden(current) || parsedHasHedgeTypeSubstitute(current)) {
    return false
  }
  const currentTerms = current.contentTerms
    .map(term => normalizeRecallText(term))
    .filter((term): term is string => Boolean(term))
  if (currentTerms.length < 2 && !(current.objectTypes && current.objectTypes.length > 0)) {
    // 短补充（yesterday / 单字 refine）不当切换
    return false
  }
  if (currentTerms.length === 0) {
    return false
  }
  const prior = new Set(
    accumulated.contentTerms
      .map(term => normalizeRecallText(term))
      .filter((term): term is string => Boolean(term))
  )
  if (prior.size === 0) {
    return false
  }
  return !currentTerms.some(term => prior.has(term))
}

/**
 * 按条件 lastMentionedTurn 衰减检索用 contentTerms。
 * 超过 3 轮未再提的词 relevance&lt;0.5 → 从检索正词拿掉（条件仍保留供 boost）。
 * 若裁完为空 → 保留本轮/最近提及词，避免误空。
 */
export function decayContentTermsByTurn(
  contentTerms: readonly string[],
  conditions: readonly ScoredCondition[],
  currentTurn: number
): string[] {
  if (contentTerms.length === 0) {
    return []
  }
  const mentionByTerm = new Map<string, number>()
  for (const row of conditions) {
    if (row.slot !== 'contentTerm' || row.active === false) {
      continue
    }
    const key = normalizeRecallText(row.value)
    if (!key) {
      continue
    }
    const prev = mentionByTerm.get(key)
    mentionByTerm.set(
      key,
      prev === undefined ? row.lastMentionedTurn : Math.max(prev, row.lastMentionedTurn)
    )
  }

  const kept: string[] = []
  const recentFallback: string[] = []
  for (const term of contentTerms) {
    const key = normalizeRecallText(term)
    if (!key) {
      continue
    }
    const last = mentionByTerm.get(key)
    const turnsSince = last === undefined ? 0 : Math.max(0, currentTurn - last)
    const relevance = relevanceForTurnsSinceMentioned(turnsSince)
    if (relevance >= 0.5) {
      kept.push(term)
    }
    if (last === undefined || last === currentTurn || turnsSince <= 1) {
      recentFallback.push(term)
    }
  }
  if (kept.length > 0) {
    return kept
  }
  return recentFallback.length > 0 ? recentFallback : [...contentTerms]
}

/** 合并模式：首轮 / 澄清补充。 */
export type RecallDialogMergeMode =
  | 'initial' // 首轮：无 accumulated
  | 'refine' // 补充：槽位 merge

/** Side Panel 会话内持有的寻回约束（不入 IndexedDB）。 */
export type RecallDialogState = {
  /** 已发送的用户轮次原文（有序；最多由调用方截断）。 */
  priorUserUtterances: string[]
  /** 上一轮合并后的解析结果。 */
  accumulated: ParsedRecallClue | null
  /** 本会话已否定的 MemoryItem id。 */
  dismissedIds: string[]
  /**
   * A 层会话条件（可信度计分；关 Panel / New find 丢弃）。
   * 不入 IndexedDB；不晋升 B 层。
   */
  conditions: ScoredCondition[]
  /**
   * 行为偏好轮换：本会话已展示过的候选位数（从 top1 起累计）。
   * 会话内；不入 IndexedDB。
   */
  behaviorShownCount?: number
  /**
   * 活跃查找会话已钉回复语言（en|zh）。
   * topic switch / New find / 关 Panel 清零；不入 IndexedDB。
   */
  activeReplyLanguage?: 'en' | 'zh'
}

export type MergeRecallDialogTurnInput = {
  /** 上一轮合并结果；首轮为 null */
  accumulated: ParsedRecallClue | null
  /** 本轮 `understandRecallClue` 产出的 parsed（Hybrid 的 currentParsed） */
  currentParsed: ParsedRecallClue
  /** 本轮之前已发送的用户原文（有序） */
  priorUserUtterances: readonly string[]
  /** 本轮用户原文 */
  currentUtterance: string
  /** 上一轮会话条件；缺省 = [] */
  priorConditions?: readonly ScoredCondition[]
  /** 合并时刻（条件 effectiveAtMs）；缺省 = Date.now() */
  nowMs?: number
}

export type MergeRecallDialogTurnResult = {
  /** 合并后的 ParsedRecallClue（供 topic / Filter / Hybrid） */
  merged: ParsedRecallClue
  /** 首轮 initial 或补充 refine */
  mergeMode: RecallDialogMergeMode
  /** 合并后的有效原文（空格拼接 prior + 本轮）。 */
  effectiveRaw: string
  /** 合并后的 A 层会话条件 */
  conditions: ScoredCondition[]
  /** 主题明显切换：UI 应丢掉旧 prior 句 */
  topicSwitched?: boolean
}

const MAX_PRIOR_UTTERANCES_IN_RAW = 5

/** 去重并保持顺序（先出现优先）。 */
export function unionUniqueStrings(prior: readonly string[], next: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const term of [...prior, ...next]) {
    const normalized = term.trim()
    if (!normalized) {
      continue
    }
    const key = normalized.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(normalized)
  }
  return out
}

/** 行为提示并集（保持 prior 顺序，再追加本轮新项）。 */
export function unionBehaviorHints(
  prior: readonly RecallBehaviorHint[] | undefined,
  next: readonly RecallBehaviorHint[] | undefined
): RecallBehaviorHint[] | undefined {
  const merged = unionUniqueStrings(prior ?? [], next ?? []) as RecallBehaviorHint[]
  return merged.length > 0 ? merged : undefined
}

/** 由 prior 用户句 + 本轮拼 effectiveRaw。 */
export function buildEffectiveRecallRaw(
  priorUserUtterances: readonly string[],
  currentUtterance: string
): string {
  const current = currentUtterance.trim()
  const priors = priorUserUtterances
    .map(part => part.trim())
    .filter(Boolean)
    .slice(-MAX_PRIOR_UTTERANCES_IN_RAW)
  const parts = [...priors, ...(current ? [current] : [])]
  return parts.join(' ').trim()
}

/**
 * 合并两轮 ParsedRecallClue（槽位规则见产品文档 §7.0）。
 * - contentTerms：并集；若本轮明确 exclude 命中 prior 正词 → 从正词侧拿掉（纠错优先）
 * - excludeContentTerms：并集，再与正词做冲突消解（同轮双挂仍保正词）
 * - excludeObjectTypes：并集；与 objectTypes 冲突时排除优先并摘除正向锚
 * - timeRange / objectTypes：本轮有则覆盖
 * - behaviorHints：并集
 * - noteHint：OR
 */
export function mergeParsedRecallClues(
  accumulated: ParsedRecallClue | null,
  current: ParsedRecallClue,
  effectiveRaw: string
): ParsedRecallClue {
  if (!accumulated) {
    return ParsedRecallClueSchema.parse({
      ...current,
      raw: effectiveRaw || current.raw
    })
  }

  // certainty：本轮有则覆盖对应展示；无则继承（条件计分走 conditions 数组）
  const certainty = current.certainty ?? accumulated.certainty

  /** 本轮明确排除 ∩ prior 正词 → 纠错优先，不走「同轮双挂保正词」。 */
  const turnExcludeNormalized = normalizeExcludeContentTerms(current.excludeContentTerms ?? [])
  const priorPositiveNormalized = new Set(
    accumulated.contentTerms
      .map(term => normalizeRecallText(term))
      .filter((term): term is string => Boolean(term))
  )
  const dropPositiveForTurnExclude = new Set(
    turnExcludeNormalized.filter(term => priorPositiveNormalized.has(term))
  )

  // 主题明显切换：本轮内容词替换 prior，不强行并入旧线索（纠正豁免见 isClearTopicSwitch）
  const topicSwitch = isClearTopicSwitch(accumulated, current, current.raw)
  const ascendWiden = parsedHasAscendWiden(current) || parsedHasHedgeTypeSubstitute(current)
  // 话语收窄（想起来了，CSS 的）：本轮实质词替换 prior 宽主题，不并集粘连
  const discourseNarrow =
    clueHasDiscourseMarker(current.raw) &&
    current.contentTerms.length > 0 &&
    !ascendWiden &&
    !topicSwitch
  const contentTermsMerged = (
    topicSwitch || discourseNarrow
      ? [...current.contentTerms]
      : ascendWiden
        ? contentTermsForAscendWidenMerge(accumulated, current)
        : unionUniqueStrings(accumulated.contentTerms, current.contentTerms)
  ).filter(term => {
    const normalized = normalizeRecallText(term)
    return !normalized || !dropPositiveForTurnExclude.has(normalized)
  })
  // 对话算子：本轮有则并入；升维/对冲替代轮保留本轮算子
  const dialogOperators: RecallDialogOperator[] | undefined = (() => {
    const merged = new Set<RecallDialogOperator>([
      ...(accumulated.dialogOperators ?? []),
      ...(current.dialogOperators ?? [])
    ])
    if (ascendWiden) {
      // 放宽后 prior 升维标记可清，只留本轮仍有效的算子
      return current.dialogOperators && current.dialogOperators.length > 0
        ? [...current.dialogOperators]
        : merged.size > 0
          ? [...merged]
          : undefined
    }
    return merged.size > 0 ? [...merged] : undefined
  })()
  const excludeMerged = unionUniqueStrings(
    accumulated.excludeContentTerms ?? [],
    current.excludeContentTerms ?? []
  )
  const reconciled = reconcilePositiveAndExcludeTerms({
    contentTerms: contentTermsMerged,
    excludeContentTerms: excludeMerged
  })
  // 排除长词后吞掉 CJK 近重复短正词（展示与 accumulated 正词侧；检索少短弱锚）
  const contentTerms = dropContentTermsNearDuplicateOfExcluded(
    reconciled.contentTerms,
    reconciled.excludeContentTerms
  )
  const excludeContentTerms = reconciled.excludeContentTerms
  // bridgeTerms：多轮并集；剔除已并入 contentTerms / exclude 的词（exclude 优先）
  const contentNorm = new Set(contentTerms.map(term => normalizeRecallText(term)).filter(Boolean))
  const excludeNorm = new Set(
    excludeContentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const bridgeTerms = unionUniqueStrings(
    accumulated.bridgeTerms ?? [],
    current.bridgeTerms ?? []
  ).filter(term => {
    const normalized = normalizeRecallText(term)
    return Boolean(normalized) && !contentNorm.has(normalized) && !excludeNorm.has(normalized)
  })
  // T1：同 label 保留首次绝对区间，禁止后续轮次用新 now 重解析导致窗口漂移
  // J7：同 label 跨字段纠正（存的→发表的）移 field，不沿用旧 field 挡期望
  const timeRange =
    current.timeRange &&
    accumulated.timeRange &&
    current.timeRange.label === accumulated.timeRange.label
      ? current.timeRange.field && current.timeRange.field !== accumulated.timeRange.field
        ? {
            ...accumulated.timeRange,
            field: current.timeRange.field
          }
        : accumulated.timeRange
      : (current.timeRange ?? accumulated.timeRange)
  const timeConfidence = current.timeRange
    ? current.timeRange.label === accumulated.timeRange?.label &&
      (!current.timeRange.field || current.timeRange.field === accumulated.timeRange?.field)
      ? accumulated.timeConfidence
      : current.timeConfidence
    : accumulated.timeConfidence
  const objectTypesRaw: RecallObjectType[] =
    current.objectTypes && current.objectTypes.length > 0
      ? current.objectTypes
      : (accumulated.objectTypes ?? [])
  // 类型锚：本轮有则覆盖；否则随 objectTypes 派生 / 继承
  const typeAnchorRaw =
    current.typeAnchor ??
    (current.objectTypes && current.objectTypes.length > 0
      ? current.objectTypes[0]
      : (accumulated.typeAnchor ??
        (accumulated.objectTypes && accumulated.objectTypes.length > 0
          ? accumulated.objectTypes[0]
          : undefined)))
  // excludeObjectTypes：多轮并集；本轮显式「恢复」的类型从并集摘掉（B2 还是歌吧）
  const currentExclude = normalizeExcludeObjectTypes(current.excludeObjectTypes)
  const currentPositives = new Set(normalizeExcludeObjectTypes(current.objectTypes ?? []))
  const excludeObjectTypesMerged = normalizeExcludeObjectTypes([
    ...(accumulated.excludeObjectTypes ?? []).filter(type => !currentPositives.has(type)),
    ...currentExclude
  ])
  const reconciledObjectTypes = reconcileObjectTypesWithExclude({
    objectTypes: objectTypesRaw,
    excludeObjectTypes: excludeObjectTypesMerged,
    ...(typeAnchorRaw ? { typeAnchor: typeAnchorRaw } : {})
  })
  const objectTypes =
    reconciledObjectTypes.objectTypes.length > 0 ? reconciledObjectTypes.objectTypes : undefined
  const typeAnchor = reconciledObjectTypes.typeAnchor
  const excludeObjectTypes = reconciledObjectTypes.excludeObjectTypes
  const behaviorHints = unionBehaviorHints(accumulated.behaviorHints, current.behaviorHints)
  const noteHint = current.noteHint === true || accumulated.noteHint === true ? true : undefined
  // 偏好算子：本轮有则覆盖；无则继承 accumulated
  const preferenceOperator: PreferenceOperator | undefined =
    current.preferenceOperator ?? accumulated.preferenceOperator
  const preferenceTarget: PreferenceTarget | undefined = current.preferenceOperator
    ? (current.preferenceTarget ?? 'site')
    : (current.preferenceTarget ?? accumulated.preferenceTarget)

  // 处境软槽：同主题本轮有则覆盖、无则继承；话题切换由调用方以 accumulated=null 清零
  const fitContext =
    current.fitContext && current.fitContext.length > 0
      ? current.fitContext
      : accumulated.fitContext
  const softAvoidContext =
    current.softAvoidContext && current.softAvoidContext.length > 0
      ? current.softAvoidContext
      : accumulated.softAvoidContext

  const hasTime = Boolean(timeRange)
  const hasObject = Boolean(objectTypes && objectTypes.length > 0)
  const hasBehavior = Boolean(behaviorHints && behaviorHints.length > 0)
  const hasNote = noteHint === true
  const hasContent = contentTerms.length > 0

  return ParsedRecallClueSchema.parse({
    raw: effectiveRaw || current.raw || accumulated.raw,
    contentTerms,
    confidence: resolveRecallClueConfidence({
      hasTime,
      hasObject,
      hasBehavior,
      hasNote,
      hasContent
    }),
    ...(timeRange ? { timeRange } : {}),
    ...(timeRange && timeConfidence ? { timeConfidence } : {}),
    ...(objectTypes && objectTypes.length > 0 ? { objectTypes } : {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(behaviorHints ? { behaviorHints } : {}),
    ...(preferenceOperator ? { preferenceOperator } : {}),
    ...(preferenceTarget ? { preferenceTarget } : {}),
    ...(dialogOperators && dialogOperators.length > 0 ? { dialogOperators } : {}),
    ...(noteHint ? { noteHint } : {}),
    ...(excludeContentTerms.length > 0 ? { excludeContentTerms } : {}),
    ...(excludeObjectTypes.length > 0 ? { excludeObjectTypes } : {}),
    ...(bridgeTerms.length > 0 ? { bridgeTerms } : {}),
    ...(fitContext && fitContext.length > 0 ? { fitContext } : {}),
    ...(softAvoidContext && softAvoidContext.length > 0 ? { softAvoidContext } : {}),
    ...(certainty ? { certainty } : {})
  })
}

/** 将本轮理解结果 merge 进会话 accumulated（含 A 层条件计分）。 */
export function mergeRecallDialogTurn(
  input: MergeRecallDialogTurnInput
): MergeRecallDialogTurnResult {
  const currentUtterance = input.currentUtterance.trim()
  const effectiveRaw = buildEffectiveRecallRaw(input.priorUserUtterances, currentUtterance)
  const mergeMode: RecallDialogMergeMode = input.accumulated ? 'refine' : 'initial'
  // 本轮再跑算子（带 prior）：对冲类型替代 / 升维残片需看 accumulated
  const currentParsed = applyDialogOperators(
    currentUtterance,
    input.currentParsed,
    input.accumulated ?? null
  )
  const topicSwitch =
    Boolean(input.accumulated) &&
    isClearTopicSwitch(input.accumulated!, currentParsed, currentUtterance)
  const isCorrection =
    Boolean(input.accumulated) &&
    !topicSwitch &&
    hasDialogCorrectionSignal(input.accumulated!, currentParsed, currentUtterance)
  // 主题切换：有效原文只用本轮，避免旧句永久污染 filter / embed
  const rawForMerge = topicSwitch ? currentUtterance : effectiveRaw
  const mergedBase = mergeParsedRecallClues(
    topicSwitch ? null : input.accumulated,
    currentParsed,
    rawForMerge
  )
  const turnIndex = input.priorUserUtterances.length
  const nowMs = input.nowMs ?? Date.now()
  // 主题切换：条件从本轮重算，不继承旧槽
  let conditions = mergeSessionConditions({
    existing: topicSwitch ? [] : (input.priorConditions ?? []),
    incomingParsed: currentParsed,
    turnIndex: topicSwitch ? 0 : turnIndex,
    nowMs
  })
  // 纠正：新值 source=correction；旧值 applyCredibilityEvent(correction)+inactive
  if (isCorrection && input.accumulated) {
    conditions = applyDialogCorrectionToConditions({
      conditions,
      prior: input.accumulated,
      current: currentParsed,
      turnIndex,
      nowMs
    })
  }
  // 细化词按轮次衰减：久未再提的正词退出检索 contentTerms（条件 boost 仍可弱加分）
  const decayTurn = topicSwitch ? 0 : turnIndex
  const decayedTerms = decayContentTermsByTurn(mergedBase.contentTerms, conditions, decayTurn)
  const merged =
    decayedTerms.length === mergedBase.contentTerms.length &&
    decayedTerms.every((term, index) => term === mergedBase.contentTerms[index])
      ? mergedBase
      : ParsedRecallClueSchema.parse({
          ...mergedBase,
          contentTerms: decayedTerms,
          confidence: resolveRecallClueConfidence({
            hasTime: Boolean(mergedBase.timeRange),
            hasObject: Boolean(mergedBase.objectTypes && mergedBase.objectTypes.length > 0),
            hasBehavior: Boolean(mergedBase.behaviorHints && mergedBase.behaviorHints.length > 0),
            hasNote: mergedBase.noteHint === true,
            hasContent: decayedTerms.length > 0
          })
        })

  return {
    merged,
    mergeMode,
    effectiveRaw: topicSwitch ? currentUtterance : effectiveRaw,
    conditions,
    ...(topicSwitch ? { topicSwitched: true as const } : {})
  }
}

/** 从候选列表硬排除本会话已否定的 id。 */
export function excludeDismissedMemoryItems<T extends { id: string }>(
  items: readonly T[],
  dismissedIds: readonly string[] | undefined
): T[] {
  if (!dismissedIds || dismissedIds.length === 0) {
    return [...items]
  }
  const banned = new Set(dismissedIds)
  return items.filter(item => !banned.has(item.id))
}

/**
 * 将多轮用户原文按序规则 parse + 槽位 merge。
 * 供 eval / 缩短再试回滚 / 调试共用。
 */
export function mergeDialogUtterances(
  utterances: readonly string[],
  options: { nowMs?: number } = {}
): { merged: ParsedRecallClue | null; effectiveRaw: string; conditions: ScoredCondition[] } {
  const turns = utterances.map(part => part.trim()).filter(Boolean)
  if (turns.length === 0) {
    return { merged: null, effectiveRaw: '', conditions: [] }
  }

  const nowMs = options.nowMs
  let accumulated: ParsedRecallClue | null = null
  let prior: string[] = []
  let lastEffectiveRaw = ''
  let lastMerged: ParsedRecallClue | null = null
  let conditions: ScoredCondition[] = []

  for (const turn of turns) {
    const currentParsed = parseRecallClue(turn, nowMs === undefined ? {} : { nowMs })
    const result = mergeRecallDialogTurn({
      accumulated,
      currentParsed,
      priorUserUtterances: prior,
      currentUtterance: turn,
      priorConditions: conditions,
      ...(nowMs !== undefined ? { nowMs } : {})
    })
    accumulated = result.merged
    lastMerged = result.merged
    lastEffectiveRaw = result.effectiveRaw
    conditions = result.conditions
    prior = [...prior, turn]
  }

  return { merged: lastMerged, effectiveRaw: lastEffectiveRaw, conditions }
}

/**
 * 缩短再试：丢掉会话中最后一句用户原文，并按剩余句重算 accumulated。
 * dismissedIds 原样保留；conditions 按剩余句重算。
 */
export function rollbackLastDialogUtterance(
  state: RecallDialogState,
  options: { nowMs?: number } = {}
): RecallDialogState {
  const remaining = state.priorUserUtterances.slice(0, -1)
  const { merged, conditions } = mergeDialogUtterances(remaining, options)

  return {
    priorUserUtterances: remaining,
    accumulated: merged,
    dismissedIds: [...state.dismissedIds],
    conditions,
    ...(state.behaviorShownCount !== undefined
      ? { behaviorShownCount: state.behaviorShownCount }
      : {})
  }
}
