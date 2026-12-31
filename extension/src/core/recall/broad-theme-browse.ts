/**
 * 宽主题浏览：单主题词 / 「关于 X 的东西」类请求不按精确类型硬空。
 * 机制：把类型词面抬进 contentTerms、去掉 typeAnchor（硬门代码不变；仅本路径不挂锚）。
 * 精确线索（有时间 / 排除 / 多内容词 / 属性细节）行为不变。
 */

import { isGenericTopicTerm } from '@/core/recall/recall-topic'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import {
  RECALL_OBJECT_TYPE_CANONICAL_SURFACES,
  RECALL_OBJECT_TYPE_LEXICON
} from '@/core/recall/parse-recall-clue-lexicon'
import {
  ParsedRecallClueSchema,
  type ParsedRecallClue,
  type RecallObjectType
} from '@/core/recall/parse-recall-clue-types'
import { resolveRecallClueConfidence } from '@/core/recall/parse-recall-clue'
import { parsedHasAscendWiden } from '@/core/recall/recall-dialog-operators'
import { withRecallTopic } from '@/core/recall/recall-topic'

/** 「关于…的东西 / stuff about… / things about…」宽包装。 */
const BROAD_WRAPPER_PATTERN =
  /^(关于|有关|跟).{0,24}(的东西|的事儿|的事|相关)|^(stuff|things|something)\s+(about|on|re)\b|\b(about|regarding)\s+\S{1,24}\s+(stuff|things)\b/i

/** 线索过长则不当宽浏览（更像精确找）。 */
const BROAD_CLUE_MAX_CHARS = 36

function primaryTypeSurface(type: RecallObjectType, clue: string): string {
  const folded = normalizeRecallText(clue)
  const hit = RECALL_OBJECT_TYPE_LEXICON.find(
    entry =>
      entry.value === type && !entry.clueOnly && folded.includes(normalizeRecallText(entry.surface))
  )
  if (hit) {
    return hit.surface
  }
  return RECALL_OBJECT_TYPE_CANONICAL_SURFACES[type]
}

/**
 * 是否宽主题浏览请求（单主题 / 类型-only 宽包装）。
 * 有时间硬窗、排除词、多内容词或行为刚存 → 否。
 * 显式升维算子（any X doesn't matter / X 都行）→ 去锚宽浏览（I6），不受长度/多词上限卡死。
 */
export function isBroadThemeBrowseClue(parsed: ParsedRecallClue, clue: string): boolean {
  const trimmed = clue.trim()
  if (!trimmed) {
    return false
  }
  if (parsed.timeRange || (parsed.excludeContentTerms?.length ?? 0) > 0) {
    return false
  }
  // 带处境契合软槽：保类型硬门，不走宽主题去锚
  if ((parsed.fitContext?.length ?? 0) > 0) {
    return false
  }
  if (parsed.behaviorHints && parsed.behaviorHints.length > 0) {
    return false
  }

  const content = (parsed.contentTerms ?? []).filter(term => !isGenericTopicTerm(term))
  const types = parsed.objectTypes ?? []
  // I6：升维算子 → 主题词保留、类型去锚（不因算子残片触发假空）
  if (parsedHasAscendWiden(parsed) && content.length >= 1) {
    return true
  }
  if (trimmed.length > BROAD_CLUE_MAX_CHARS) {
    return false
  }
  const wrapper = BROAD_WRAPPER_PATTERN.test(trimmed)

  // 类型-only + 宽包装（「关于代码的东西」）：去锚浏览。
  // 裸「找首歌」/状态词剥净后的类型锚 → 约束邻域硬门，禁止当宽主题去锚。
  if (content.length === 0 && types.length === 1) {
    return wrapper
  }
  // 单内容词 + 无类型，或宽包装
  if (content.length === 1 && types.length === 0) {
    return true
  }
  if (wrapper && content.length <= 1 && types.length <= 1) {
    return true
  }
  return false
}

/**
 * 宽主题规范化：主题词进 contentTerms；清 typeAnchor（硬门不触发）；保留 objectTypes 软排。
 */
export function applyBroadThemeBrowseNormalization(
  parsed: ParsedRecallClue,
  clue: string
): ParsedRecallClue {
  if (!isBroadThemeBrowseClue(parsed, clue)) {
    return parsed
  }

  const types = parsed.objectTypes ?? []
  const themeTerms: string[] = []
  for (const term of parsed.contentTerms ?? []) {
    if (!isGenericTopicTerm(term)) {
      themeTerms.push(term)
    }
  }
  if (themeTerms.length === 0 && types[0]) {
    themeTerms.push(primaryTypeSurface(types[0], clue))
  }
  if (themeTerms.length === 0) {
    return parsed
  }

  const contentTerms = [...new Set(themeTerms.map(term => term.trim()).filter(Boolean))]
  const hasObject = Boolean(types.length > 0)
  const hasContent = contentTerms.length > 0
  const next = ParsedRecallClueSchema.parse({
    ...parsed,
    contentTerms,
    // 宽浏览：不挂类型硬锚；类型仅软排
    typeAnchor: undefined,
    confidence: resolveRecallClueConfidence({
      hasTime: Boolean(parsed.timeRange),
      hasObject,
      hasBehavior: Boolean(parsed.behaviorHints?.length),
      hasNote: parsed.noteHint === true,
      hasContent
    })
  })
  return withRecallTopic(next)
}
