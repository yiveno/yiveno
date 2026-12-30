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
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { extractContentTerms } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'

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

/** 规则路径：从中文纠正句式抽出旧值排除 / 新值正词。 */
export function extractChineseCorrectionSlots(clue: string): {
  excludeContentTerms: string[]
  contentTerms: string[]
  mode: 'not_x_is_y' | 'misremember_is_y' | 'said_wrong_is_y' | 'actually_is_y' | null
} {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return { excludeContentTerms: [], contentTerms: [], mode: null }
  }

  const notMatch = ZH_NOT_X_IS_Y.exec(normalized)
  if (notMatch?.[1] && notMatch[2]) {
    return {
      excludeContentTerms: normalizeExcludeContentTerms(extractContentTerms(notMatch[1])),
      contentTerms: extractContentTerms(notMatch[2])
        .map(t => normalizeRecallText(t))
        .filter(Boolean),
      mode: 'not_x_is_y'
    }
  }

  const misremember = ZH_MISREMEMBER_IS_Y.exec(normalized)
  if (misremember?.[1]) {
    return {
      excludeContentTerms: [],
      contentTerms: extractContentTerms(misremember[1])
        .map(t => normalizeRecallText(t))
        .filter(Boolean),
      mode: 'misremember_is_y'
    }
  }

  const saidWrong = ZH_SAID_WRONG_IS_Y.exec(normalized)
  if (saidWrong?.[1]) {
    return {
      excludeContentTerms: [],
      contentTerms: extractContentTerms(saidWrong[1])
        .map(t => normalizeRecallText(t))
        .filter(Boolean),
      mode: 'said_wrong_is_y'
    }
  }

  const actually = ZH_ACTUALLY_IS_Y.exec(normalized)
  if (actually?.[1]) {
    return {
      excludeContentTerms: [],
      contentTerms: extractContentTerms(actually[1])
        .map(t => normalizeRecallText(t))
        .filter(Boolean),
      mode: 'actually_is_y'
    }
  }

  return { excludeContentTerms: [], contentTerms: [], mode: null }
}

/**
 * 规则降级：有 prior 时，纠正句式 → 旧正词进 exclude、新值进 content。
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

  const newContent =
    slots.contentTerms.length > 0
      ? slots.contentTerms
      : parsed.contentTerms.map(t => normalizeRecallText(t)).filter(Boolean)

  const excludeFromCorrection = [...slots.excludeContentTerms]
  if (
    prior &&
    (slots.mode === 'misremember_is_y' ||
      slots.mode === 'said_wrong_is_y' ||
      slots.mode === 'actually_is_y' ||
      (surfaceOnly && slots.mode === null))
  ) {
    const newSet = new Set(newContent)
    for (const term of prior.contentTerms) {
      const normalized = normalizeRecallText(term)
      if (normalized && !newSet.has(normalized)) {
        excludeFromCorrection.push(normalized)
      }
    }
  }

  const reconciled = reconcilePositiveAndExcludeTerms({
    contentTerms: newContent.length > 0 ? newContent : parsed.contentTerms,
    excludeContentTerms: [...(parsed.excludeContentTerms ?? []), ...excludeFromCorrection]
  })

  const reconciledTypes = reconcileObjectTypesWithExclude({
    objectTypes: parsed.objectTypes ?? [],
    excludeObjectTypes: normalizeExcludeObjectTypes(parsed.excludeObjectTypes),
    ...(parsed.typeAnchor ? { typeAnchor: parsed.typeAnchor } : {})
  })

  const {
    excludeContentTerms: _dropExclude,
    excludeObjectTypes: _dropExcludeTypes,
    objectTypes: _dropTypes,
    typeAnchor: _dropAnchor,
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
      : {})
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
