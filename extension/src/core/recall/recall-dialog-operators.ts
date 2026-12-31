/**
 * 对话算子层（升维/放宽 / 对冲类型替代）：闭集表面检测 + 残片剥离。
 * 与 hedged-soft-gate（对冲→不硬淘汰）分计：本模块管对话控制语义，不进 contentTerms。
 */

import { clueHasHedgeSurface } from '@/core/recall/hedged-soft-gate'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import {
  ParsedRecallClueSchema,
  type ConditionCertainty,
  type ParsedClueCertainty,
  type ParsedRecallClue
} from '@/core/recall/parse-recall-clue-types'

/** 对话算子闭集（规则表面检测；非 LLM 开放分类）。 */
export const RecallDialogOperatorSchemaValues = ['ascend_widen', 'hedge_type_substitute'] as const
export type RecallDialogOperator = (typeof RecallDialogOperatorSchemaValues)[number]

/**
 * 升维/放宽算子词面（类级闭集；与 HEDGE_SURFACES 同口径扩词）。
 * 命中 → 标记 ascend_widen，且永不进 contentTerms。
 */
export const ASCEND_WIDEN_SURFACES: readonly string[] = [
  '都行',
  '也行',
  '随便',
  '无所谓',
  "doesn't matter which",
  'doesnt matter which',
  "doesn't matter",
  'doesnt matter',
  'whatever',
  'any' // 与 doesn't matter / 都行 同句时由检测门控；单独剥词亦安全（检索侧不靠 any）
]

/**
 * 话语 / 确定度标记：只进 certainty 或丢弃，永不进 contentTerms / pivot 锚点计数。
 */
export const DISCOURSE_MARKER_SURFACES: readonly string[] = [
  '想起来了',
  '想起来',
  '来着',
  'it was',
  'it'
]

/** 坚定标记 → certainty=firm，并剥离出 contentTerms。 */
export const FIRM_MARKER_SURFACES: readonly string[] = [
  '确定',
  '肯定是',
  '我记得很清楚',
  "i'm sure",
  'im sure',
  'definitely',
  'for sure'
]

/** 升维句式：any … doesn't matter / X 都行（类级，非整句特判）。 */
const ASCEND_WIDEN_PATTERN =
  /都行|也行|随便|无所谓|\bwhatever\b|\bdoesn'?t\s+matter\b|\bany\b.+\bdoesn'?t\s+matter\b/i

/** 合并算子表面表（长优先 mask）。 */
export function allDialogOperatorStripSurfaces(): readonly string[] {
  return [...ASCEND_WIDEN_SURFACES, ...DISCOURSE_MARKER_SURFACES, ...FIRM_MARKER_SURFACES]
}

function surfaceNeedles(surfaces: readonly string[]): string[] {
  return [...surfaces]
    .map(surface => normalizeRecallText(surface))
    .filter(Boolean)
    .toSorted((a, b) => b.length - a.length)
}

function isAsciiWordChar(char: string | undefined): boolean {
  return Boolean(char && /[a-z0-9]/i.test(char))
}

/** ASCII surface 须近似词边界，避免 any⊂company。 */
function canMatchOperatorAt(text: string, index: number, needle: string): boolean {
  if (!/^[a-z0-9 ']+$/i.test(needle)) {
    return true
  }
  const before = index > 0 ? text[index - 1] : undefined
  const after = index + needle.length < text.length ? text[index + needle.length] : undefined
  return !isAsciiWordChar(before) && !isAsciiWordChar(after)
}

/** 线索是否含升维/放宽算子。 */
export function clueHasAscendWidenOperator(clue: string): boolean {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return false
  }
  return ASCEND_WIDEN_PATTERN.test(normalized)
}

/** 升维三信号判定（A4 · 不靠词表扩词）。 */
export type AscendWidenSignal =
  | 'explicit_marker' // ① 显式扩围（any / doesn't matter / 都行）
  | 'hypernym_relax' // ② 类别上位 + 放宽语气
  | 'category_replaces_instance' // ③ 类别名词替代 prior 实例

export type AscendWidenAssessment = {
  ascend: boolean
  /** high = 显式标记；low = 仅②/③，默认当升维 */
  confidence: 'high' | 'low'
  signals: AscendWidenSignal[]
}

/**
 * 放宽语气（J8：单独 some 不升维；与 ASCEND_WIDEN 闭集分计）。
 * any/whatever 仅作语气信号，须另有类别上位才构成②。
 */
const HYPERNYM_RELAX_TONE_RE = /\b(?:any|whatever|whichever)\b|之类|一类|都行|也行|无所谓|随便/i

/** 中文类别框（③ 最小表面；不扩英文名词词表）。 */
const ZH_CATEGORY_FRAME_RE = /一类|之类/

/**
 * A4 升维定义：三信号带置信（J8 收紧）。
 * ①显式闭集标记；②放宽语气 + 类别上位（objectTypes 或中文一类/之类）；③prior 实例被类别框替代。
 * 低置信（仅②/③）默认当升维。禁止 some 单独 / 无关换题误标升维。
 */
export function assessAscendWiden(input: {
  clue: string
  parsed: ParsedRecallClue
  prior?: ParsedRecallClue | null
}): AscendWidenAssessment {
  const signals: AscendWidenSignal[] = []
  const normalized = normalizeRecallText(input.clue)

  if (clueHasAscendWidenOperator(input.clue)) {
    signals.push('explicit_marker')
  }

  const content = (input.parsed.contentTerms ?? [])
    .map(term => normalizeRecallText(term))
    .filter(Boolean)
  const hasRelaxTone = HYPERNYM_RELAX_TONE_RE.test(normalized)
  // 类别上位：形态类别槽 或 中文一类/之类（不靠 framework/docs 词表堆）
  const hasHypernymRelation =
    Boolean(input.parsed.objectTypes && input.parsed.objectTypes.length > 0) ||
    ZH_CATEGORY_FRAME_RE.test(normalized)
  // ②：须同时放宽语气 + 类别上位
  if (content.length >= 1 && hasRelaxTone && hasHypernymRelation) {
    signals.push('hypernym_relax')
  }

  const prior = input.prior
  if (prior && content.length > 0 && ZH_CATEGORY_FRAME_RE.test(normalized)) {
    const priorContent = new Set(
      (prior.contentTerms ?? []).map(term => normalizeRecallText(term)).filter(Boolean)
    )
    const replacedInstance = [...priorContent].some(term => !content.includes(term))
    const hasNewCategoryTerm = content.some(term => !priorContent.has(term))
    // ③：中文类别框 + prior 实例被替；另须放宽语气或显式标记
    if (
      replacedInstance &&
      hasNewCategoryTerm &&
      (hasRelaxTone || signals.includes('explicit_marker'))
    ) {
      signals.push('category_replaces_instance')
    }
  }

  if (signals.length === 0) {
    return { ascend: false, confidence: 'low', signals: [] }
  }
  const confidence = signals.includes('explicit_marker') ? 'high' : 'low'
  return { ascend: true, confidence, signals }
}

/** 线索是否含话语标记（想起来了 / 来着 一类）。 */
export function clueHasDiscourseMarker(clue: string): boolean {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return false
  }
  return surfaceNeedles(DISCOURSE_MARKER_SURFACES).some(needle => normalized.includes(needle))
}

/** 线索是否含坚定标记。 */
export function clueHasFirmMarker(clue: string): boolean {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return false
  }
  return surfaceNeedles(FIRM_MARKER_SURFACES).some(needle => normalized.includes(needle))
}

/**
 * 盖掉算子 / 话语 / 坚定表面，避免落入 contentTerms。
 * 调用方须在 filler→hedge 同层、抽 content 之前；ASCII 走词边界。
 */
export function maskDialogOperatorSurfaces(normalizedResidue: string): string {
  if (!normalizedResidue) {
    return normalizedResidue
  }
  let masked = normalizedResidue
  for (const needle of surfaceNeedles(allDialogOperatorStripSurfaces())) {
    let next = ''
    let cursor = 0
    while (cursor < masked.length) {
      const index = masked.indexOf(needle, cursor)
      if (index < 0) {
        next += masked.slice(cursor)
        break
      }
      if (!canMatchOperatorAt(masked, index, needle)) {
        next += masked.slice(cursor, index + 1)
        cursor = index + 1
        continue
      }
      next += masked.slice(cursor, index)
      next += ' '.repeat(needle.length)
      cursor = index + needle.length
    }
    masked = next
  }
  return masked.replace(/\s+/g, ' ').trim()
}

/** 升维拆片残词（仅当升维算子出现时整词剔除；避免误伤 dark matter）。 */
const ASCEND_FRAGMENT_TERMS = new Set(['doesn', 't', 'matter', 'which', 'any', 'was'])

/** 从 contentTerms 剔除算子/话语/坚定残片（防御）。 */
export function stripDialogOperatorSurfacesFromContentTerms(
  terms: readonly string[],
  options: { stripAscendFragments?: boolean } = {}
): string[] {
  const banned = new Set(surfaceNeedles(allDialogOperatorStripSurfaces()))
  if (options.stripAscendFragments) {
    for (const frag of ASCEND_FRAGMENT_TERMS) {
      banned.add(frag)
    }
  }
  return terms.filter(term => {
    const key = normalizeRecallText(term)
    return Boolean(key) && !banned.has(key)
  })
}

/** 词是否算子/话语残片（pivot 豁免用）。 */
export function isDialogOperatorOrDiscourseTerm(term: string): boolean {
  const key = normalizeRecallText(term)
  if (!key) {
    return false
  }
  const banned = new Set(surfaceNeedles(allDialogOperatorStripSurfaces()))
  for (const frag of ASCEND_FRAGMENT_TERMS) {
    banned.add(frag)
  }
  banned.add('那')
  return banned.has(key)
}

/**
 * 对冲类型替代句式：对冲表面 + 本轮有类型 +（话语「来着」或无纠正硬表面的软替代）。
 * 与 firm「不是…是」纠正分计。
 */
export function clueLooksLikeHedgeTypeSubstitute(clue: string, parsed: ParsedRecallClue): boolean {
  if (!clueHasHedgeSurface(clue)) {
    return false
  }
  if (!(parsed.objectTypes && parsed.objectTypes.length > 0)) {
    return false
  }
  // 有 firm 纠正句式时走 dialog-correction，不在此抢
  if (
    /不是.+是|记错了|说岔了|其实是|\bnot\b.+\bbut\b|\bi meant\b/i.test(normalizeRecallText(clue))
  ) {
    return false
  }
  return true
}

/**
 * 规则路径：剥算子残片 + 落 dialogOperators / firm certainty。
 * prior 有 firm 旧类型且本轮对冲新类型 → hedge_type_substitute（不硬 exclude 旧类型）。
 */
export function applyDialogOperators(
  clue: string,
  parsed: ParsedRecallClue,
  prior: ParsedRecallClue | null = null
): ParsedRecallClue {
  const ascendAssessment = assessAscendWiden({ clue, parsed, prior })
  const ascendWiden = ascendAssessment.ascend
  const hedgeSubstitute = clueLooksLikeHedgeTypeSubstitute(clue, parsed)
  const firm = clueHasFirmMarker(clue)

  const cleanedTerms = stripDialogOperatorSurfacesFromContentTerms(parsed.contentTerms, {
    stripAscendFragments: ascendWiden
  })
  const contentChanged =
    cleanedTerms.length !== parsed.contentTerms.length ||
    cleanedTerms.some((term, index) => term !== parsed.contentTerms[index])

  const operators: RecallDialogOperator[] = [...(parsed.dialogOperators ?? [])]
  if (ascendWiden && !operators.includes('ascend_widen')) {
    operators.push('ascend_widen')
  }

  let nextObjectTypes = parsed.objectTypes ? [...parsed.objectTypes] : undefined
  let nextTypeAnchor = parsed.typeAnchor
  let nextExcludeTypes = parsed.excludeObjectTypes ? [...parsed.excludeObjectTypes] : undefined
  let certainty: ParsedClueCertainty | undefined = parsed.certainty
    ? { ...parsed.certainty }
    : undefined

  // 对冲类型替代：prior firm 旧类型 → 本轮 hedged 新类型，旧类型不硬 exclude
  if (hedgeSubstitute) {
    if (!operators.includes('hedge_type_substitute')) {
      operators.push('hedge_type_substitute')
    }
    const newTypes = nextObjectTypes ?? []
    if (prior && newTypes.length > 0) {
      const priorTypes = prior.objectTypes ?? []
      const priorFirm = priorTypes.filter(type => prior.certainty?.objectTypes?.[type] !== 'hedge')
      const replaced = priorFirm.some(old => !newTypes.includes(old))
      if (replaced || priorFirm.length > 0) {
        // 不写入 exclude；正向仅保留本轮新类型（旧类型退出正向但不硬排除）
        nextObjectTypes = newTypes
        nextTypeAnchor = newTypes[0]
        if (nextExcludeTypes && nextExcludeTypes.length > 0) {
          const newSet = new Set(newTypes)
          nextExcludeTypes = nextExcludeTypes.filter(type => !newSet.has(type))
        }
      }
    }
    const objectMap: Record<string, ConditionCertainty> = {
      ...(certainty?.objectTypes ?? {})
    }
    for (const type of nextObjectTypes ?? []) {
      objectMap[type] = 'hedge'
    }
    certainty = { ...certainty, objectTypes: objectMap }
  }

  // 坚定标记：已填类型/时间槽 → firm
  if (firm) {
    const next: ParsedClueCertainty = { ...(certainty ?? {}) }
    if (parsed.timeRange && next.timeRange !== 'firm') {
      next.timeRange = 'firm'
    }
    if (nextObjectTypes && nextObjectTypes.length > 0) {
      const objectMap: Record<string, ConditionCertainty> = {
        ...(next.objectTypes ?? {})
      }
      for (const type of nextObjectTypes) {
        if (objectMap[type] !== 'hedge') {
          objectMap[type] = 'firm'
        }
      }
      next.objectTypes = objectMap
    }
    certainty = next
  }

  const operatorsChanged =
    operators.length !== (parsed.dialogOperators?.length ?? 0) ||
    operators.some((op, index) => op !== parsed.dialogOperators?.[index])

  if (!contentChanged && !operatorsChanged && !firm && !hedgeSubstitute) {
    return parsed
  }

  return ParsedRecallClueSchema.parse({
    ...parsed,
    contentTerms: cleanedTerms,
    ...(nextObjectTypes && nextObjectTypes.length > 0 ? { objectTypes: nextObjectTypes } : {}),
    ...(nextTypeAnchor ? { typeAnchor: nextTypeAnchor } : { typeAnchor: undefined }),
    ...(nextExcludeTypes && nextExcludeTypes.length > 0
      ? { excludeObjectTypes: nextExcludeTypes }
      : {}),
    ...(operators.length > 0 ? { dialogOperators: operators } : {}),
    ...(certainty ? { certainty } : {})
  })
}

/** parsed 是否携带升维/放宽算子。 */
export function parsedHasAscendWiden(parsed: ParsedRecallClue): boolean {
  return Boolean(parsed.dialogOperators?.includes('ascend_widen'))
}

/** parsed 是否携带对冲类型替代算子。 */
export function parsedHasHedgeTypeSubstitute(parsed: ParsedRecallClue): boolean {
  return Boolean(parsed.dialogOperators?.includes('hedge_type_substitute'))
}

/** 升维合并：本轮 content 替换 prior 细词（单调放宽；旧残片清掉）。 */
export function contentTermsForAscendWidenMerge(
  accumulated: ParsedRecallClue,
  current: ParsedRecallClue
): string[] {
  // 本轮有类型且无内容（空结果后换类型 / 那视频也行）→ type-only，清 prior 残片
  if (current.objectTypes && current.objectTypes.length > 0 && current.contentTerms.length === 0) {
    return []
  }
  // 本轮有实质主题词 → 只用本轮（prior 细词退出硬佐证）
  if (current.contentTerms.length > 0) {
    return [...current.contentTerms]
  }
  // 纯算子轮无新主题：不并入 prior 细词（避免放宽变收窄）；留空走类型/邻域
  void accumulated
  return []
}
