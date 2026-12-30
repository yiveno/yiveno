/**
 * hedged 软门（P0-C）：对冲措辞的 timeRange / objectTypes 降为软排序，不硬淘汰。
 * 复用 ParsedRecallClue.certainty；不新建账本。
 * 不碰 contentTerms 佐证门、excludeObjectTypes 硬排除。
 */

import { normalizeRecallText } from '@/core/recall/keyword-filter'
import type {
  ConditionCertainty,
  ParsedClueCertainty,
  ParsedRecallClue,
  RecallObjectType
} from '@/core/recall/parse-recall-clue-types'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'

/**
 * 对冲词面（规则降级轻量标记；与 LLM prompt 示例同口径）。
 * 整词/短语子串命中即 hedge；不做开放同义扩词。
 */
const HEDGE_SURFACES: readonly string[] = [
  '好像是',
  '好像',
  '可能是',
  '可能',
  '记不清',
  '大概是',
  '大概',
  '似乎是',
  '似乎',
  '或许',
  '说不定',
  'i think',
  "i'm not sure",
  'im not sure',
  'not sure',
  'probably',
  'maybe',
  'perhaps',
  'might be',
  'i guess'
]

/** 线索是否含对冲词面。 */
export function clueHasHedgeSurface(clue: string): boolean {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return false
  }
  return HEDGE_SURFACES.some(surface => {
    const needle = normalizeRecallText(surface)
    return Boolean(needle) && normalized.includes(needle)
  })
}

/**
 * 从归一化残片中盖掉对冲词面，避免「好像/maybe」落入 contentTerms 误触佐证门。
 * 长表面优先；只盖词面，不改 time/object 词典命中（调用方须在槽位抽取之后、抽 content 之前）。
 */
export function maskHedgeSurfaces(normalizedResidue: string): string {
  if (!normalizedResidue) {
    return normalizedResidue
  }
  const sorted = [...HEDGE_SURFACES]
    .map(surface => normalizeRecallText(surface))
    .filter(Boolean)
    .toSorted((a, b) => b.length - a.length)
  let out = normalizedResidue
  for (const needle of sorted) {
    if (!needle) continue
    out = out.split(needle).join(' ')
  }
  return out.replace(/\s+/g, ' ').trim()
}

/**
 * 从 contentTerms 剔除对冲词面精确残留（防御：残片未完全盖住时）。
 */
export function stripHedgeSurfacesFromContentTerms(terms: readonly string[]): string[] {
  const hedgeExact = new Set(
    HEDGE_SURFACES.map(surface => normalizeRecallText(surface)).filter(Boolean)
  )
  // 英文短语拆出的残片
  hedgeExact.add('think')
  hedgeExact.add('guess')
  return terms.filter(term => {
    const key = normalizeRecallText(term)
    return Boolean(key) && !hedgeExact.has(key)
  })
}

/** timeRange 槽是否对冲 → 不得硬筛时间窗。 */
export function isTimeRangeHedged(parsed: ParsedRecallClue): boolean {
  return parsed.certainty?.timeRange === 'hedge'
}

/**
 * 指定 objectType / typeAnchor 是否对冲 → 不得硬门淘汰。
 * 无 certainty.map 时视为非 hedge（保留既有硬门）。
 */
export function isObjectTypeHedged(
  parsed: ParsedRecallClue,
  type: RecallObjectType | undefined
): boolean {
  if (!type) {
    return false
  }
  const map = parsed.certainty?.objectTypes
  if (!map) {
    return false
  }
  return map[type] === 'hedge' || map[normalizeRecallText(type)] === 'hedge'
}

/** 当前 typeAnchor（或唯一 objectType）是否对冲。 */
export function isTypeAnchorHedged(parsed: ParsedRecallClue): boolean {
  const anchor = parsed.typeAnchor ?? parsed.objectTypes?.[0]
  return isObjectTypeHedged(parsed, anchor)
}

/**
 * 规则路径：对冲词面 → 给已填槽打 hedge（与 LLM 整句对冲同口径）。
 * 无对冲表面 → 原样；不发明 firm；已有 certainty 时只补缺槽。
 */
export function applyRulesHedgeCertainty(clue: string, parsed: ParsedRecallClue): ParsedRecallClue {
  if (!clueHasHedgeSurface(clue)) {
    return parsed
  }

  const next: ParsedClueCertainty = { ...(parsed.certainty ?? {}) }
  let changed = false
  if (parsed.timeRange && next.timeRange !== 'hedge') {
    next.timeRange = 'hedge'
    changed = true
  }
  if (parsed.objectTypes && parsed.objectTypes.length > 0) {
    const objectMap: Record<string, ConditionCertainty> = {
      ...(next.objectTypes ?? {})
    }
    for (const type of parsed.objectTypes) {
      if (objectMap[type] !== 'hedge') {
        objectMap[type] = 'hedge'
        changed = true
      }
    }
    next.objectTypes = objectMap
  }
  const cleanedContentTerms = stripHedgeSurfacesFromContentTerms(parsed.contentTerms)
  const contentTermsChanged =
    cleanedContentTerms.length !== parsed.contentTerms.length ||
    cleanedContentTerms.some((term, index) => term !== parsed.contentTerms[index])
  if (cleanedContentTerms.length > 0) {
    const contentMap: Record<string, ConditionCertainty> = {
      ...(next.contentTerms ?? {})
    }
    for (const term of cleanedContentTerms) {
      const key = normalizeRecallText(term)
      if (key && contentMap[key] !== 'hedge') {
        contentMap[key] = 'hedge'
        changed = true
      }
    }
    next.contentTerms = contentMap
  }

  if (parsed.preferenceOperator && next.preferenceOperator !== 'hedge') {
    next.preferenceOperator = 'hedge'
    changed = true
  }

  if (!changed && !contentTermsChanged) {
    return parsed
  }

  return ParsedRecallClueSchema.parse({
    ...parsed,
    contentTerms: cleanedContentTerms,
    certainty: next
  })
}
