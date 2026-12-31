/**
 * 对话纠正：prior 摘要、纠正信号、规则降级抽取、条件账本接通。
 * 与 synthesize-echo（理解回声芯片）分计——本模块服务多轮口语纠正。
 */

import { hashPromptSystemMaterial } from '@/core/ai/prompt-system-hash'
import {
  applyCredibilityEvent,
  initialCredibility,
  type ScoredCondition
} from '@/core/recall/condition-credibility'
import {
  normalizeExcludeContentTerms,
  reconcilePositiveAndExcludeTerms
} from '@/core/recall/exclude-content-terms'
import {
  normalizeExcludeObjectTypes,
  reconcileObjectTypesWithExclude
} from '@/core/recall/exclude-object-types'
import { isConceptGrainContentTerm } from '@/core/recall/content-term-concept-grain'
import { clueHasHedgeSurface } from '@/core/recall/hedged-soft-gate'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { extractContentTermsAfterCluePeel } from '@/core/recall/parse-recall-clue'
import { RECALL_OBJECT_TYPE_LEXICON } from '@/core/recall/parse-recall-clue-lexicon'
import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'

/** 载体维：按 item.type 判定（Q1）。 */
const CARRIER_OBJECT_TYPES = new Set<RecallObjectType>(['bookmark', 'quote'])

/** 条目指示词（这部/这个…）：只排除条目，不升级整类。 */
const ITEM_DEIXIS_PATTERN = /这[部个首张篇条]|那[部个首张篇条]|this\s+one|that\s+one/iu

/** 还是X吧 / 还是X：类型改回。 */
const ZH_RESTORE_TYPE = /还是(.+?)(?:吧|了)?$/u

/** 英文 not X but Y */
const EN_NOT_X_BUT_Y = /\bnot\s+(.+?)\s+but\s+(.+)$/iu

/** 短句排除专用「歌」等（与 exclude-object-types 同口径）。 */
const EXCLUDE_ONLY_TYPE_SURFACES: ReadonlyArray<{ surface: string; value: RecallObjectType }> = [
  { surface: '歌', value: 'song' }
]

/** 表面 → 闭集类型（长表面优先）。 */
function mapSurfaceSpanToObjectTypes(span: string): RecallObjectType[] {
  const normalized = normalizeRecallText(span)
  if (!normalized) {
    return []
  }
  if (ITEM_DEIXIS_PATTERN.test(normalized)) {
    return []
  }
  const surfaces = [
    ...RECALL_OBJECT_TYPE_LEXICON.map(entry => ({ surface: entry.surface, value: entry.value })),
    ...EXCLUDE_ONLY_TYPE_SURFACES
  ].toSorted((a, b) => b.surface.length - a.surface.length)

  const hit = new Set<RecallObjectType>()
  for (const { surface, value } of surfaces) {
    const needle = normalizeRecallText(surface)
    if (!needle) continue
    if (normalized.includes(needle)) {
      hit.add(value)
      break
    }
  }
  return [...hit]
}

function isCarrierType(type: RecallObjectType): boolean {
  return CARRIER_OBJECT_TYPES.has(type)
}

/** 同维替换：只动载体维或媒体维。 */
function replaceTypesSameDimension(
  priorTypes: readonly RecallObjectType[],
  nextTypes: readonly RecallObjectType[]
): RecallObjectType[] {
  if (nextTypes.length === 0) {
    return [...priorTypes]
  }
  const nextIsCarrier = nextTypes.every(isCarrierType)
  const kept = priorTypes.filter(type => isCarrierType(type) !== nextIsCarrier)
  return normalizeExcludeObjectTypes([...kept, ...nextTypes])
}

/**
 * 传给 LLM 的 compact prior 约束摘要（无 raw / bridge / fit）。
 * 首轮无 prior → null；缓存键只吃本结构的稳定哈希。
 */
export type RecallDialogPriorSummary = {
  contentTerms: string[]
  objectTypes: RecallObjectType[]
  timeLabel: string | null
  excludeContentTerms: string[]
  excludeObjectTypes: RecallObjectType[]
}

/** 中文纠正句式（高置信表面）。 */
const ZH_CORRECTION_SURFACE_PATTERNS: readonly RegExp[] = [/不是.+是/, /记错了/, /说岔了/, /其实是/]

/** 英文纠正表面（轻量；主路径仍靠 LLM + prior）。 */
const EN_CORRECTION_SURFACE_PATTERNS: readonly RegExp[] = [
  /\bnot\b.+\bbut\b/i,
  /\bi meant\b/i,
  /\bactually\b.+\bis\b/i,
  /\bwrong[,.]?\s+(?:it )?was\b/i
]

/** 不是X是Y / 不是X，是Y / 不是X其实是Y */
const ZH_NOT_X_IS_Y = /不是(.+?)(?:，|,)?(?:其实)?是(.+)$/u
/** 记错了是Y / 记错了，是Y / 记错了其实是Y */
const ZH_MISREMEMBER_IS_Y = /记错了(?:了)?(?:，|,)?(?:其实)?是(.+)$/u
/** 说岔了是Y */
const ZH_SAID_WRONG_IS_Y = /说岔了(?:，|,)?(?:其实)?是(.+)$/u
/** 其实是Y（须有 prior 才当纠正） */
const ZH_ACTUALLY_IS_Y = /(?:^|[，,\s])其实是(.+)$/u

/** 从 accumulated 构造 prior 摘要；无有效约束 → null。 */
export function buildRecallDialogPriorSummary(
  accumulated: ParsedRecallClue | null | undefined
): RecallDialogPriorSummary | null {
  if (!accumulated) {
    return null
  }
  const contentTerms = accumulated.contentTerms
    .map(term => normalizeRecallText(term))
    .filter(Boolean)
  const objectTypes = normalizeExcludeObjectTypes(accumulated.objectTypes ?? [])
  const timeLabel = accumulated.timeRange?.label?.trim() || null
  const excludeContentTerms = normalizeExcludeContentTerms(accumulated.excludeContentTerms)
  const excludeObjectTypes = normalizeExcludeObjectTypes(accumulated.excludeObjectTypes)
  if (
    contentTerms.length === 0 &&
    objectTypes.length === 0 &&
    !timeLabel &&
    excludeContentTerms.length === 0 &&
    excludeObjectTypes.length === 0
  ) {
    return null
  }
  return {
    contentTerms,
    objectTypes,
    timeLabel,
    excludeContentTerms,
    excludeObjectTypes
  }
}

/** prior 摘要稳定短哈希；无 prior → `none`。 */
export function hashRecallDialogPriorSummary(
  summary: RecallDialogPriorSummary | null | undefined
): string {
  if (!summary) {
    return 'none'
  }
  const payload = JSON.stringify({
    c: [...summary.contentTerms]
      .map(t => normalizeRecallText(t))
      .filter(Boolean)
      .sort(),
    o: [...summary.objectTypes].sort(),
    t: summary.timeLabel ? normalizeRecallText(summary.timeLabel) : null,
    e: [...summary.excludeContentTerms]
      .map(t => normalizeRecallText(t))
      .filter(Boolean)
      .sort(),
    x: [...summary.excludeObjectTypes].sort()
  })
  return hashPromptSystemMaterial(payload).slice(0, 16)
}

/** 线索是否含纠正句式表面。 */
export function clueHasDialogCorrectionSurface(clue: string): boolean {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return false
  }
  return (
    ZH_CORRECTION_SURFACE_PATTERNS.some(pattern => pattern.test(normalized)) ||
    EN_CORRECTION_SURFACE_PATTERNS.some(pattern => pattern.test(normalized))
  )
}

/**
 * 本轮是否纠正 prior：
 * - exclude 命中 prior 正词 / 正向类型，或
 * - 线索含纠正句式
 */
export function hasDialogCorrectionSignal(
  accumulated: ParsedRecallClue,
  current: ParsedRecallClue,
  currentUtterance?: string
): boolean {
  const priorPositives = new Set(
    accumulated.contentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const turnExclude = normalizeExcludeContentTerms(current.excludeContentTerms)
  if (turnExclude.some(term => priorPositives.has(term))) {
    return true
  }
  const priorTypes = new Set(normalizeExcludeObjectTypes(accumulated.objectTypes ?? []))
  const turnExcludeTypes = normalizeExcludeObjectTypes(current.excludeObjectTypes)
  if (turnExcludeTypes.some(type => priorTypes.has(type))) {
    return true
  }
  const utterance = currentUtterance?.trim() || current.raw
  return clueHasDialogCorrectionSurface(utterance)
}

export type DialogCorrectionSlots = {
  excludeContentTerms: string[]
  contentTerms: string[]
  excludeObjectTypes: RecallObjectType[]
  objectTypes: RecallObjectType[]
  /** 改回某类型时，从 exclude 里拿掉这些（B2）。 */
  restoreObjectTypes: RecallObjectType[]
  /** 条目指示否定：禁止升级整类 exclude（A2）。 */
  itemDeixisOnly: boolean
  mode:
    | 'not_x_is_y'
    | 'misremember_is_y'
    | 'said_wrong_is_y'
    | 'actually_is_y'
    | 'restore_type'
    | 'en_not_x_but_y'
    | null
}

function emptyCorrectionSlots(): DialogCorrectionSlots {
  return {
    excludeContentTerms: [],
    contentTerms: [],
    excludeObjectTypes: [],
    objectTypes: [],
    restoreObjectTypes: [],
    itemDeixisOnly: false,
    mode: null
  }
}

/**
 * 纠正跨度抽词：peel 口径（类型→filler→算子→状态），残差可与类型共存。
 * J1/J2：检出类型时剥类型词面后主题残差仍进 content/exclude；仅残差空才是纯类型纠正。
 */
function peelContentTermsFromCorrectionSpan(span: string): string[] {
  return normalizeExcludeContentTerms(extractContentTermsAfterCluePeel(span)).filter(
    term => mapSurfaceSpanToObjectTypes(term).length === 0
  )
}

/** 从跨度抽类型；闭集外 → 内容词（播客等）；类型与内容可共存。 */
function slotsFromOldNewSpans(
  oldSpan: string,
  newSpan: string,
  mode: DialogCorrectionSlots['mode']
): DialogCorrectionSlots {
  if (ITEM_DEIXIS_PATTERN.test(normalizeRecallText(oldSpan))) {
    return { ...emptyCorrectionSlots(), itemDeixisOnly: true, mode }
  }
  const oldTypes = mapSurfaceSpanToObjectTypes(oldSpan)
  const newTypes = mapSurfaceSpanToObjectTypes(newSpan)
  // 残差始终保留：类型纠正不清零主题（流星雨文章 → article + 流星雨）
  const oldContent = peelContentTermsFromCorrectionSpan(oldSpan)
  const newContent = peelContentTermsFromCorrectionSpan(newSpan)

  return {
    excludeContentTerms: oldContent,
    contentTerms: newContent,
    excludeObjectTypes: oldTypes,
    objectTypes: newTypes,
    restoreObjectTypes: [],
    itemDeixisOnly: false,
    mode
  }
}

/** 单跨度新值（记错了/说岔了/其实是）：peel + 类型共存。 */
function slotsFromNewSpanOnly(
  newSpan: string,
  mode: DialogCorrectionSlots['mode']
): DialogCorrectionSlots {
  const newTypes = mapSurfaceSpanToObjectTypes(newSpan)
  return {
    ...emptyCorrectionSlots(),
    contentTerms: peelContentTermsFromCorrectionSpan(newSpan),
    objectTypes: newTypes,
    mode
  }
}

/**
 * J3：slots 词须过概念粒度；过不了则 peel 修复，再不行保留 LLM 干净词。
 * 禁止「展示隐藏、检索生效」粘连词进入 merged contentTerms。
 */
function resolveCorrectionContentTerms(input: {
  slotsContent: readonly string[]
  llmContent: readonly string[]
  hasObjectTypes: boolean
}): string[] {
  const fromSlots = input.slotsContent
    .map(term => normalizeRecallText(term))
    .filter(Boolean)
    .flatMap(term => {
      if (isConceptGrainContentTerm(term)) {
        return [term]
      }
      // 粘连词再 peel 一次（那篇/那首…）
      return peelContentTermsFromCorrectionSpan(term).filter(isConceptGrainContentTerm)
    })
  if (fromSlots.length > 0) {
    return [...new Set(fromSlots)]
  }
  if (input.hasObjectTypes) {
    return []
  }
  const fromLlm = input.llmContent
    .map(term => normalizeRecallText(term))
    .filter(Boolean)
    .filter(isConceptGrainContentTerm)
  return [...new Set(fromLlm)]
}

/** 规则路径：从纠正句式抽出旧值排除 / 新值正词 / 类型槽。 */
export function extractChineseCorrectionSlots(clue: string): DialogCorrectionSlots {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return emptyCorrectionSlots()
  }

  // 条目指示单独句：不是这部 / 不是这个
  if (
    /^(?:记错了|说岔了)?(?:，|,)?不是这[部个首张篇条]$/u.test(normalized) ||
    /^(?:记错了|说岔了)?(?:，|,)?不是那[部个首张篇条]$/u.test(normalized)
  ) {
    return { ...emptyCorrectionSlots(), itemDeixisOnly: true, mode: 'not_x_is_y' }
  }

  const restore = ZH_RESTORE_TYPE.exec(normalized)
  if (restore?.[1]) {
    const restored = mapSurfaceSpanToObjectTypes(restore[1])
    if (restored.length > 0) {
      return {
        ...emptyCorrectionSlots(),
        objectTypes: restored,
        restoreObjectTypes: restored,
        mode: 'restore_type'
      }
    }
  }

  const notMatch = ZH_NOT_X_IS_Y.exec(normalized)
  if (notMatch?.[1] && notMatch[2]) {
    return slotsFromOldNewSpans(notMatch[1], notMatch[2], 'not_x_is_y')
  }

  const enNotBut = EN_NOT_X_BUT_Y.exec(normalized)
  if (enNotBut?.[1] && enNotBut[2]) {
    return slotsFromOldNewSpans(enNotBut[1], enNotBut[2], 'en_not_x_but_y')
  }

  const misremember = ZH_MISREMEMBER_IS_Y.exec(normalized)
  if (misremember?.[1]) {
    return slotsFromNewSpanOnly(misremember[1], 'misremember_is_y')
  }

  const saidWrong = ZH_SAID_WRONG_IS_Y.exec(normalized)
  if (saidWrong?.[1]) {
    return slotsFromNewSpanOnly(saidWrong[1], 'said_wrong_is_y')
  }

  const actually = ZH_ACTUALLY_IS_Y.exec(normalized)
  if (actually?.[1]) {
    return slotsFromNewSpanOnly(actually[1], 'actually_is_y')
  }

  return emptyCorrectionSlots()
}

/**
 * 规则降级：有 prior 时，纠正句式 → 旧正词进 exclude、新值进 content；
 * 类型词映射闭集时确定性写入 excludeObjectTypes / objectTypes（I1；LLM 提案冲突时本函数优先）。
 * 无 prior 时仅落地「不是X是Y」显式跨度。
 */
export function applyRulesDialogCorrection(
  clue: string,
  parsed: ParsedRecallClue,
  prior: ParsedRecallClue | null
): ParsedRecallClue {
  const slots = extractChineseCorrectionSlots(clue)
  const surfaceOnly = clueHasDialogCorrectionSurface(clue)
  if (!slots.mode && !surfaceOnly) {
    return parsed
  }

  // A2：条目指示否定不升级整类
  if (slots.itemDeixisOnly) {
    return parsed
  }

  const hedged = clueHasHedgeSurface(clue)

  // J3：slots 粘连词 peel 修复或回退 LLM 干净词；禁止展示隐藏检索生效
  const newContent = resolveCorrectionContentTerms({
    slotsContent: slots.contentTerms,
    llmContent: parsed.contentTerms,
    hasObjectTypes: slots.objectTypes.length > 0
  })

  const excludeFromCorrection = [...slots.excludeContentTerms]
  if (
    prior &&
    (slots.mode === 'misremember_is_y' ||
      slots.mode === 'said_wrong_is_y' ||
      slots.mode === 'actually_is_y' ||
      slots.mode === 'restore_type' ||
      (surfaceOnly && slots.mode === null))
  ) {
    const newSet = new Set(newContent)
    for (const term of prior.contentTerms) {
      const normalized = normalizeRecallText(term)
      if (normalized && !newSet.has(normalized)) {
        // 类型纠正时丢掉 prior 框架残留（听过/看过），勿当内容硬佐证
        if (slots.objectTypes.length > 0 && mapSurfaceSpanToObjectTypes(normalized).length === 0) {
          const framing = new Set(['听过', '看过', '存过', '读过', '听', '看', '存', '文档'])
          if (framing.has(normalized)) {
            continue
          }
        }
        excludeFromCorrection.push(normalized)
      }
    }
  }

  // 类型纠正：prior 同维旧类型进 exclude；改回则从 exclude 拿掉
  let nextObjectTypes = [...(parsed.objectTypes ?? [])]
  let nextExcludeTypes = normalizeExcludeObjectTypes(parsed.excludeObjectTypes)

  if (slots.mode === 'restore_type' && slots.restoreObjectTypes.length > 0) {
    const restoreSet = new Set(slots.restoreObjectTypes)
    nextExcludeTypes = nextExcludeTypes.filter(type => !restoreSet.has(type))
    // 同维其它正向类型改 exclude（还是歌吧 → video 进 exclude）
    if (prior) {
      const priorSameDim = (prior.objectTypes ?? []).filter(
        type => isCarrierType(type) === isCarrierType(slots.restoreObjectTypes[0]!)
      )
      for (const old of priorSameDim) {
        if (!restoreSet.has(old)) {
          nextExcludeTypes.push(old)
        }
      }
      // 纠正链上已 exclude 的同维类型：恢复目标以外保留 exclude
      for (const old of prior.excludeObjectTypes ?? []) {
        if (
          !restoreSet.has(old) &&
          isCarrierType(old) === isCarrierType(slots.restoreObjectTypes[0]!)
        ) {
          nextExcludeTypes.push(old)
        }
      }
      // 当前链上的 media 正向（如 video）在改回 song 时应 exclude
      for (const cur of parsed.objectTypes ?? []) {
        if (
          !restoreSet.has(cur) &&
          isCarrierType(cur) === isCarrierType(slots.restoreObjectTypes[0]!)
        ) {
          nextExcludeTypes.push(cur)
        }
      }
    }
    nextObjectTypes = replaceTypesSameDimension(
      prior?.objectTypes ?? parsed.objectTypes ?? [],
      slots.restoreObjectTypes
    )
    nextExcludeTypes = normalizeExcludeObjectTypes(nextExcludeTypes)
  } else if (slots.excludeObjectTypes.length > 0 || slots.objectTypes.length > 0) {
    if (!hedged) {
      nextExcludeTypes = normalizeExcludeObjectTypes([
        ...nextExcludeTypes,
        ...slots.excludeObjectTypes,
        // misremember 等无显式旧类型跨度时，排除 prior 同维类型
        ...(prior && slots.objectTypes.length > 0 && slots.excludeObjectTypes.length === 0
          ? (prior.objectTypes ?? []).filter(
              type => isCarrierType(type) === isCarrierType(slots.objectTypes[0]!)
            )
          : [])
      ])
    } else {
      // B3：对冲纠正不硬 exclude 旧类型
      nextExcludeTypes = nextExcludeTypes.filter(type => !slots.excludeObjectTypes.includes(type))
    }
    if (slots.objectTypes.length > 0) {
      nextObjectTypes = replaceTypesSameDimension(
        prior?.objectTypes ?? parsed.objectTypes ?? [],
        slots.objectTypes
      )
    }
  }

  // 闭集外新值（播客）：不回退旧类型；旧类型仍 exclude；正向类型摘掉旧值
  if (
    !hedged &&
    slots.mode === 'not_x_is_y' &&
    slots.excludeObjectTypes.length > 0 &&
    slots.objectTypes.length === 0 &&
    slots.contentTerms.length > 0
  ) {
    nextExcludeTypes = normalizeExcludeObjectTypes([
      ...nextExcludeTypes,
      ...slots.excludeObjectTypes
    ])
    nextObjectTypes = nextObjectTypes.filter(type => !slots.excludeObjectTypes.includes(type))
  }

  // J4：显式 not_x_is_y / en_not_x_but_y 时硬排除以 old span 残差收口；
  // LLM 超出跨度的 prior-only exclude（如「录制」）不无核对硬排除。
  const groundedHardExclude =
    slots.mode === 'not_x_is_y' || slots.mode === 'en_not_x_but_y'
      ? normalizeExcludeContentTerms(excludeFromCorrection)
      : normalizeExcludeContentTerms([
          ...(parsed.excludeContentTerms ?? []),
          ...excludeFromCorrection
        ])

  const reconciled = reconcilePositiveAndExcludeTerms({
    contentTerms:
      newContent.length > 0 ? newContent : slots.objectTypes.length > 0 ? [] : parsed.contentTerms,
    excludeContentTerms: groundedHardExclude
  })

  const reconciledTypes = reconcileObjectTypesWithExclude({
    objectTypes: nextObjectTypes,
    excludeObjectTypes: nextExcludeTypes,
    ...(nextObjectTypes[0] ? { typeAnchor: nextObjectTypes[0] } : {})
  })

  let certainty = parsed.certainty
  if (hedged && reconciledTypes.objectTypes.length > 0) {
    const objectMap = { ...(certainty?.objectTypes ?? {}) }
    for (const type of reconciledTypes.objectTypes) {
      objectMap[type] = 'hedge'
    }
    // 旧类型保留在正向时也标 hedge（降权）
    for (const type of slots.excludeObjectTypes) {
      if (reconciledTypes.objectTypes.includes(type)) {
        objectMap[type] = 'hedge'
      }
    }
    certainty = { ...certainty, objectTypes: objectMap }
  }

  const {
    excludeContentTerms: _dropExclude,
    excludeObjectTypes: _dropExcludeTypes,
    objectTypes: _dropTypes,
    typeAnchor: _dropAnchor,
    certainty: _dropCertainty,
    ...rest
  } = parsed
  return ParsedRecallClueSchema.parse({
    ...rest,
    contentTerms: reconciled.contentTerms,
    ...(reconciled.excludeContentTerms.length > 0
      ? { excludeContentTerms: reconciled.excludeContentTerms }
      : {}),
    ...(reconciledTypes.objectTypes.length > 0 ? { objectTypes: reconciledTypes.objectTypes } : {}),
    ...(reconciledTypes.typeAnchor ? { typeAnchor: reconciledTypes.typeAnchor } : {}),
    ...(reconciledTypes.excludeObjectTypes.length > 0
      ? { excludeObjectTypes: reconciledTypes.excludeObjectTypes }
      : {}),
    ...(certainty ? { certainty } : {})
  })
}

/**
 * 纠正发生时接通条件账本：
 * - 新值（本轮有、prior 无）→ source=correction
 * - 旧值（被 exclude 或被替换）→ applyCredibilityEvent(correction) + active=false
 */
export function applyDialogCorrectionToConditions(input: {
  conditions: readonly ScoredCondition[]
  prior: ParsedRecallClue
  current: ParsedRecallClue
  turnIndex: number
  nowMs: number
}): ScoredCondition[] {
  const priorContent = new Set(
    input.prior.contentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const currentContent = new Set(
    input.current.contentTerms.map(term => normalizeRecallText(term)).filter(Boolean)
  )
  const excludeContent = new Set(normalizeExcludeContentTerms(input.current.excludeContentTerms))
  const priorTypes = new Set(normalizeExcludeObjectTypes(input.prior.objectTypes ?? []))
  const currentTypes = new Set(normalizeExcludeObjectTypes(input.current.objectTypes ?? []))
  const excludeTypes = new Set(normalizeExcludeObjectTypes(input.current.excludeObjectTypes))

  const correctedOldContent = new Set(
    [...priorContent].filter(term => excludeContent.has(term) || !currentContent.has(term))
  )
  const correctedOldTypes = new Set(
    [...priorTypes].filter(type => excludeTypes.has(type) || !currentTypes.has(type))
  )
  const newContent = new Set([...currentContent].filter(term => !priorContent.has(term)))
  const newTypes = new Set([...currentTypes].filter(type => !priorTypes.has(type)))

  return input.conditions.map(row => {
    const value = normalizeRecallText(row.value)
    if (row.slot === 'contentTerm') {
      if (correctedOldContent.has(value)) {
        return {
          ...row,
          credibility: applyCredibilityEvent(row.credibility, 'correction'),
          active: false
        }
      }
      if (newContent.has(value) && row.lastMentionedTurn === input.turnIndex) {
        return {
          ...row,
          source: 'correction' as const,
          credibility: initialCredibility('correction', row.certainty),
          active: true,
          effectiveAtMs: Math.max(row.effectiveAtMs, input.nowMs)
        }
      }
    }
    if (row.slot === 'objectType') {
      if (
        correctedOldTypes.has(value as RecallObjectType) ||
        correctedOldTypes.has(row.value as RecallObjectType)
      ) {
        return {
          ...row,
          credibility: applyCredibilityEvent(row.credibility, 'correction'),
          active: false
        }
      }
      if (
        (newTypes.has(value as RecallObjectType) || newTypes.has(row.value as RecallObjectType)) &&
        row.lastMentionedTurn === input.turnIndex
      ) {
        return {
          ...row,
          source: 'correction' as const,
          credibility: initialCredibility('correction', row.certainty),
          active: true,
          effectiveAtMs: Math.max(row.effectiveAtMs, input.nowMs)
        }
      }
    }
    return row
  })
}

/** 渲染注入 user 消息的 prior 块（无 prior → 空串）。 */
export function formatPriorSummaryForLlmPrompt(
  summary: RecallDialogPriorSummary | null | undefined
): string {
  if (!summary) {
    return ''
  }
  const lines = [
    'Prior session constraints (compact JSON; this turn may refine or correct them):',
    JSON.stringify({
      contentTerms: summary.contentTerms,
      objectTypes: summary.objectTypes,
      timeLabel: summary.timeLabel,
      excludeContentTerms: summary.excludeContentTerms,
      excludeObjectTypes: summary.excludeObjectTypes
    }),
    'If this turn CORRECTS the prior (Chinese: 不是X是Y / 记错了 / 说岔了 / 其实是; English: not X but Y / I meant / actually …):',
    '- Put the OLD corrected values into excludeContentTerms (and excludeObjectTypes when correcting a type).',
    '- Put the NEW values into contentTerms / objectTypes.',
    '- Do NOT treat the turn as an unrelated new find; keep compatible prior slots that were not corrected.'
  ]
  return lines.join('\n')
}
