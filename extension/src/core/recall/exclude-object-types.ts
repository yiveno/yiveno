/**
 * 线索内明确排除的对象类型（excludeObjectTypes）。
 * 语义：用户**明确不要**的形态（不要视频 / not videos / 别给我歌）；
 * 与 excludeContentTerms（内容词排除）分计；与 dismiss/Outcome 分计。
 * 执行：候选显式 tag 或类型判定命中任一排除类型 → **硬剔除**（无 soft 回退）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { isUncertainNegationClue } from '@/core/recall/exclude-content-terms'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import { RECALL_OBJECT_TYPE_LEXICON } from '@/core/recall/parse-recall-clue-lexicon'
import type { RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch } from '@/core/recall/recall-result'

/**
 * 中文否定前缀（紧贴或短粒子后接类型表面）。
 * 覆盖：不要 / 别给我 / 别要 / 排除 / 不是 / 别
 */
const ZH_OBJECT_TYPE_NEGATION_PREFIXES = ['别给我', '不要', '别要', '排除', '不是', '别'] as const

/**
 * 英文否定前缀末端（not / no / except [for] + 可选冠词），紧贴类型表面。
 */
const EN_OBJECT_TYPE_NEGATION_BEFORE =
  /(?:^|[^\p{L}\p{N}])(?:not|no|except(?:\s+for)?)\s+(?:a|an|the|any|more)?\s*$/iu

/**
 * 排除专用短表面：仅在否定后认；不进正向词典（避免裸「歌」误钉）。
 * 「别给我歌」靠本表进 excludeObjectTypes=song。
 */
const EXCLUDE_ONLY_OBJECT_TYPE_SURFACES: ReadonlyArray<{
  surface: string
  value: RecallObjectType
}> = [{ surface: '歌', value: 'song' }]

/** 裸「歌」后接颂/剧/手/功/咏 → 非歌曲排除。 */
const SONG_GE_FALSE_FRIEND_AFTER = /[颂剧手功咏]/

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 归一化去重 excludeObjectTypes。 */
export function normalizeExcludeObjectTypes(
  types: readonly RecallObjectType[] | undefined
): RecallObjectType[] {
  if (!types || types.length === 0) {
    return []
  }
  const seen = new Set<RecallObjectType>()
  const out: RecallObjectType[] = []
  for (const type of types) {
    if (seen.has(type)) {
      continue
    }
    seen.add(type)
    out.push(type)
  }
  return out
}

/**
 * 类型表面在 surfaceStart 是否处于否定辖域。
 */
export function isNegatedObjectTypeSurfaceAt(
  normalizedClue: string,
  surfaceStart: number,
  surfaceNormalized: string
): boolean {
  if (surfaceStart < 0 || surfaceStart > normalizedClue.length) {
    return false
  }
  const before = normalizedClue.slice(0, surfaceStart)
  for (const prefix of ZH_OBJECT_TYPE_NEGATION_PREFIXES) {
    const needle = normalizeRecallText(prefix)
    if (!needle) {
      continue
    }
    // 前缀 + 可选短粒子（的/了/些/那些/这些）+ 类型表面
    if (new RegExp(`${escapeRegExp(needle)}(?:的|了|些|那些|这些)?$`, 'u').test(before)) {
      // 排除专用「歌」：后接假友续字则不算
      if (surfaceNormalized === '歌') {
        const after = normalizedClue[surfaceStart + surfaceNormalized.length]
        if (after && SONG_GE_FALSE_FRIEND_AFTER.test(after)) {
          return false
        }
      }
      return true
    }
  }
  if (EN_OBJECT_TYPE_NEGATION_BEFORE.test(before)) {
    return true
  }
  return false
}

/** 线索是否否定指定对象类型。 */
export function clueExcludesObjectType(clue: string, type: RecallObjectType): boolean {
  return extractExcludeObjectTypes(clue).includes(type)
}

/**
 * 从线索抽取被否定的对象类型（规则 / grounding 共用）。
 * 不确定元否定（not sure / 不确定）→ 空。
 */
export function extractExcludeObjectTypes(clue: string): RecallObjectType[] {
  const normalized = normalizeRecallText(clue)
  if (!normalized || isUncertainNegationClue(normalized)) {
    return []
  }

  const surfaces: Array<{ surface: string; value: RecallObjectType }> = [
    ...RECALL_OBJECT_TYPE_LEXICON.map(entry => ({
      surface: entry.surface,
      value: entry.value
    })),
    ...EXCLUDE_ONLY_OBJECT_TYPE_SURFACES
  ]
  // 长表面优先，避免「诗歌」被短「歌」抢成 song
  surfaces.sort((a, b) => b.surface.length - a.surface.length)

  const excluded = new Set<RecallObjectType>()
  const claimedSpans: Array<{ start: number; end: number }> = []

  for (const { surface, value } of surfaces) {
    const needle = normalizeRecallText(surface)
    if (!needle) {
      continue
    }
    let from = 0
    while (from < normalized.length) {
      const idx = normalized.indexOf(needle, from)
      if (idx < 0) {
        break
      }
      const end = idx + needle.length
      const overlapped = claimedSpans.some(span => idx < span.end && end > span.start)
      if (!overlapped && isNegatedObjectTypeSurfaceAt(normalized, idx, needle)) {
        excluded.add(value)
        claimedSpans.push({ start: idx, end })
        break
      }
      from = idx + 1
    }
  }

  return normalizeExcludeObjectTypes([...excluded])
}

/**
 * 正向类型 / 排除冲突：排除优先，摘除正向 objectTypes 与冲突 typeAnchor。
 */
export function reconcileObjectTypesWithExclude(input: {
  objectTypes: readonly RecallObjectType[]
  excludeObjectTypes: readonly RecallObjectType[]
  typeAnchor?: RecallObjectType
}): {
  objectTypes: RecallObjectType[]
  excludeObjectTypes: RecallObjectType[]
  typeAnchor?: RecallObjectType
} {
  const excludeObjectTypes = normalizeExcludeObjectTypes(input.excludeObjectTypes)
  const excludeSet = new Set(excludeObjectTypes)
  const objectTypes = input.objectTypes.filter(type => !excludeSet.has(type))
  let typeAnchor = input.typeAnchor
  if (typeAnchor && excludeSet.has(typeAnchor)) {
    typeAnchor = undefined
  }
  if (typeAnchor && !objectTypes.includes(typeAnchor)) {
    typeAnchor = objectTypes[0]
  }
  if (!typeAnchor && objectTypes.length > 0) {
    typeAnchor = objectTypes[0]
  }
  return {
    objectTypes,
    excludeObjectTypes,
    ...(typeAnchor ? { typeAnchor } : {})
  }
}

/** 条目是否命中排除类型（显式 tag 或类型判定）。 */
export function itemHitsExcludeObjectTypes(
  item: MemoryItem,
  excludeObjectTypes: readonly RecallObjectType[] | undefined,
  matchesObjectType: (item: MemoryItem, objectType: RecallObjectType) => boolean
): boolean {
  const types = normalizeExcludeObjectTypes(excludeObjectTypes)
  if (types.length === 0) {
    return false
  }
  return types.some(type => {
    const needle = normalizeRecallText(type)
    const hasExplicitTag = item.clues.tags.some(tag => normalizeRecallText(tag) === needle)
    return hasExplicitTag || matchesObjectType(item, type)
  })
}

/**
 * 硬过滤：命中排除类型的候选一律剔除。
 * 空 exclude → 原样；硬过滤后空池 = 诚实空（不因排除做 soft 回退）。
 */
export function filterMatchesByExcludeObjectTypes(
  matches: RecallMatch[],
  excludeObjectTypes: readonly RecallObjectType[] | undefined,
  matchesObjectType: (item: MemoryItem, objectType: RecallObjectType) => boolean
): RecallMatch[] {
  const types = normalizeExcludeObjectTypes(excludeObjectTypes)
  if (types.length === 0) {
    return matches
  }
  return matches.filter(match => !itemHitsExcludeObjectTypes(match.item, types, matchesObjectType))
}
