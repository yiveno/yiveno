/**
 * P0 关键词 Recall 编排：口语解析 → 检索词选择 → 约束软加权 → 折叠出结果。
 * 不改变 Filter 内核；只在候选分上叠加时间/类型/附注/行为信号。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { resolveMemoryItemSavedAtMs } from '@/core/memory/memory-item-saved-at'
import { attachEvidenceToRecallResult } from '@/core/recall/attach-recall-match-evidence'
import {
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_PAGE_SIZE,
  RECALL_RESULT_POOL_LIMIT,
  RECALL_TYPE_UNCONFIRMED_FIELD,
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse
} from '@/core/recall/build-recall-result'
import { collapseRecallMatches } from '@/core/recall/collapse-recall-duplicates'
import { pickPostingLookupTokens } from '@/core/recall/extract-document-index-tokens'
import { getAliveNoteBodiesOverride } from '@/core/memory/alive-note-bodies-override'
import {
  applyStalePenaltiesToMatches,
  computeBehaviorBoost,
  isGenericOnlyHitAgainstSpecificClue,
  normalizeRecallText,
  RECALL_TOP_PICK_MIN_SCORE,
  shouldApplyGenericOnlyHitAgainstSpecificClue,
  type RecallBehaviorProfile,
  type RecallLinkStatusHint
} from '@/core/recall/keyword-filter'
import {
  RECALL_BEHAVIOR_BOOST_CAP,
  RECALL_HALF_READ_OPENED_BONUS
} from '@/core/recall/keyword-filter-weights'
import {
  looksLikeAssistantImperativeClue,
  looksLikeNonRecallLifeRequest
} from '@/core/recall/non-recall-clue-surfaces'
import {
  buildContentTermDocumentFrequency,
  corroborationTermsFromParsed,
  effectiveContentTermsForRecall,
  retrievalContentTerms,
  filterMatchesByContentTermCorroboration,
  parsedClueForTimeSoftReopen,
  shouldAttemptTimeSoftReopen,
  withObjectTypeCorroborationOptions
} from '@/core/recall/content-term-corroboration'
import type { NoteMatchSet } from '@/core/recall/note-match'
import { filterMatchesByExcludeContentTerms } from '@/core/recall/exclude-content-terms'
import {
  clueExcludesObjectType,
  filterMatchesByExcludeObjectTypes,
  itemHitsExcludeObjectTypes
} from '@/core/recall/exclude-object-types'
import { isObjectTypeHedged, isTimeRangeHedged } from '@/core/recall/hedged-soft-gate'
import { hasRecallTopicAnchor, withRecallTopic } from '@/core/recall/recall-topic'
import { mergeTopicLookupWithKeywordMatches, topicLookup } from '@/core/recall/topic-lookup'
import type { TopicDescriptor } from '@/core/recall/parse-recall-clue-types'
import { TopicDescriptorSchema } from '@/core/recall/parse-recall-clue-types'

import {
  memoryItemEmpiricalMediaObjectTypes,
  pathnameTokensFromUrl
} from '@/core/memory/enrich-memory-clues'
import {
  parseRecallClue,
  resolveRelativeTimeRange,
  timeConfidenceForRelativeLabel,
  timeFieldAllowsHardFilter
} from '@/core/recall/parse-recall-clue'
import {
  RECALL_OBJECT_TYPE_CANONICAL_SURFACES,
  RECALL_OBJECT_TYPE_LEXICON
} from '@/core/recall/parse-recall-clue-lexicon'
import type {
  ParsedRecallClue,
  RecallObjectType,
  RecallTimeConfidence,
  RecallTimeRange
} from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** 对象类型命中软加成。 */
export const RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST = 8

/** 附注指向且条目有 note 时的软加成。 */
export const RECALL_ORCHESTRATION_NOTE_HINT_BOOST = 6

/** often_opened 且 settledCount 较高时的软加成（§7.2：不吃裸 openCount）。 */
export const RECALL_ORCHESTRATION_OFTEN_OPENED_BOOST = 4

/** recently_saved：近 7 天内创建的软加成。 */
export const RECALL_ORCHESTRATION_RECENTLY_SAVED_BOOST = 5

/** 低置信时间：落在中心窗内的软加成（ADR-011）。 */
export const RECALL_ORCHESTRATION_TIME_SOFT_IN_RANGE_BOOST = 12

/**
 * 约束邻域：低置信窗外条目相对窗内的分差（仍可进邻域）。
 * J5：罚分后地板须 ≥ RECALL_MIN_MATCH_SCORE，避免整池压到交付阈值下形成假诚实空；
 * 且仍 < RECALL_TOP_PICK_MIN_SCORE，窗外永不冒充 top_pick。
 */
const CONSTRAINT_OUT_OF_RANGE_SCORE_PENALTY = 20
/** 软窗外交付地板（need_a_clue 可进；禁压到 1 被下游丢弃）。 */
const CONSTRAINT_SOFT_OUT_OF_RANGE_SCORE_FLOOR = 10

const OFTEN_OPENED_MIN_COUNT = 3
const RECENTLY_SAVED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

export interface OrchestrateKeywordRecallOptions {
  candidateLimit?: number
  nowMs?: number
  /** 预解析结果；提供则跳过内部 parseRecallClue（供理解层注入）。 */
  parsed?: ParsedRecallClue
  /**
   * 行为加权档（Omnibox 传 `omnibox`：略抬 open/近因/settled）。
   * Side Panel / 默认不传。
   */
  behaviorProfile?: RecallBehaviorProfile
  /**
   * 命题命中集（Phase 4）；Omnibox 档位下会被忽略（见 recallByKeywordWithParsedClue）。
   * 约束邻域分支不传。
   */
  noteMatches?: NoteMatchSet
  /** 死链巡检结论；Omnibox 档位忽略。 */
  linkStatusByItemId?: ReadonlyMap<string, RecallLinkStatusHint>
}

/** 对象类型 → 条目证据词面（跳过 clueOnly；用于 MemoryItem 类型弱匹配）。 */
const OBJECT_TYPE_SURFACES = (() => {
  const map = new Map<RecallObjectType, string[]>()
  for (const entry of RECALL_OBJECT_TYPE_LEXICON) {
    if (entry.clueOnly) {
      continue
    }
    const list = map.get(entry.value) ?? []
    list.push(normalizeRecallText(entry.surface))
    map.set(entry.value, list)
  }
  return map
})()

/**
 * 由 parsed.topic 构造 RecallResult.topic 字段（窄子集）。
 * 仅在 parsed.topic 存在时填充；Gap 3/5 落地。
 *
 * 注意：不传完整 parsed，只传其 topic 子集——source/strength 等管线内部字段
 * 不对外暴露；tokens 取自 RecallTopic.terms（检索词）。
 * Gap 5：embedding 字段从 parsed.topic.embedding 透传。
 */
function buildTopicDescriptor(topic: NonNullable<ParsedRecallClue['topic']>): TopicDescriptor {
  // displayName = terms 拼接（供 UI Debug 展示）；若无 terms 则用 raw clue 摘要
  const displayName = topic.terms.length > 0 ? topic.terms.join(' ') : '(weak topic)'
  return TopicDescriptorSchema.parse({
    displayName,
    tokens: topic.terms,
    ...(topic.embedding ? { embedding: topic.embedding } : {})
  })
}

/**
 * 给 RecallResult 注入 topic（parsed.topic → TopicDescriptor）。
 * 仅当 parsed.topic 存在时填充；Gap 3 落地。
 */
export function injectTopic(result: RecallResult, parsed: ParsedRecallClue): RecallResult {
  if (!parsed.topic) {
    // 无 topic：topic 字段不出现（严格保持现状不依赖 Topic）
    return result
  }
  return {
    ...result,
    topic: buildTopicDescriptor(parsed.topic)
  }
}

/**
 * 零锚点 / 非找回：生活助手意图，或助手发令且无有效内容词，或无有效内容词且无约束 → 不扫库。
 */
export function shouldSkipRecallAsZeroAnchor(clue: string, parsed: ParsedRecallClue): boolean {
  if (looksLikeNonRecallLifeRequest(clue)) {
    return true
  }
  const effectiveTerms = retrievalContentTerms(parsed)
  // 助手发令优先：无有效内容词时不得放行扫库。情绪词（如 bored）若是唯一内容词，
  // 按正常召回处理（有相关条目就找，没有就诚实 no_match），不再为单个词单列集合。
  if (looksLikeAssistantImperativeClue(clue) && effectiveTerms.length === 0) {
    return true
  }
  if (effectiveTerms.length > 0) {
    return false
  }
  return !shouldRecallByConstraintNeighborhood(parsed)
}

/**
 * 闭集 objectType → canonical 英文词面（保序去重）。
 */
function objectTypeCanonicalSurfaces(parsed: ParsedRecallClue): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const type of parsed.objectTypes ?? []) {
    const surface = RECALL_OBJECT_TYPE_CANONICAL_SURFACES[type]
    if (!surface) continue
    const key = surface.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(surface)
  }
  return out
}

/**
 * 由解析结果拼 Filter 检索词面（`filterClue`）。不做内容别名扩词。
 *
 * Gap 4（D3-C）：filterClue 仅含 contentTerms，不含 Topic terms。
 * - topicLookup 并集仅发生在约束邻域分支
 * - 主关键词 / Hybrid 路径不调用 topicLookup；topic 词面覆盖来自派生 topic.terms 为 contentTerms 子集
 * - contentTerms 走关键词检索（本函数）
 *
 * 精排 / 佐证用本函数；倒排 posting 查表用 {@link buildPostingLookupClueFromParsed}
 *（可额外带 objectType 词面，避免类型槽位抠词后候选进不了池）。
 */
export function buildFilterClueFromParsed(parsed: ParsedRecallClue): string {
  const contentTerms = retrievalContentTerms(parsed)
  if (contentTerms.length > 0) {
    return contentTerms.join(' ')
  }

  const objectSurfaces = objectTypeCanonicalSurfaces(parsed)
  if (objectSurfaces.length > 0) {
    return objectSurfaces.join(' ')
  }

  return parsed.raw
}

/**
 * 倒排 posting 查表词面（调试/兼容字符串 API）：contentTerms + 类型词面空格拼接。
 * **查 posting 请优先用 {@link pickPostingLookupTokensFromParsed}**：分别分词再并集，
 * 避免「tidy-up」+「page」拼成一句后丢 hyphen 折出的 `up` 等 token。
 */
export function buildPostingLookupClueFromParsed(parsed: ParsedRecallClue): string {
  const contentTerms = retrievalContentTerms(parsed)
  const objectSurfaces = objectTypeCanonicalSurfaces(parsed)
  if (contentTerms.length === 0 && objectSurfaces.length === 0) {
    return parsed.raw
  }
  const seen = new Set<string>()
  const parts: string[] = []
  for (const part of [...contentTerms, ...objectSurfaces]) {
    const key = part.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    parts.push(part)
  }
  return parts.join(' ')
}

/**
 * 倒排 posting lookup tokens：对 content 词面与各 objectType canonical **分别**分词后并集。
 * 解析占槽抠掉的 video/page/… 在此补回；不放宽精排/佐证。
 */
export function pickPostingLookupTokensFromParsed(parsed: ParsedRecallClue): string[] {
  const contentTerms = retrievalContentTerms(parsed)
  const objectSurfaces = objectTypeCanonicalSurfaces(parsed)
  const seen = new Set<string>()
  const out: string[] = []
  const pushClue = (clue: string): void => {
    for (const token of pickPostingLookupTokens(clue)) {
      if (seen.has(token)) continue
      seen.add(token)
      out.push(token)
    }
  }
  if (contentTerms.length > 0) {
    pushClue(contentTerms.join(' '))
  } else if (objectSurfaces.length === 0) {
    pushClue(parsed.raw)
  }
  for (const surface of objectSurfaces) {
    pushClue(surface)
  }
  return out
}

function parseIsoMs(value: string | undefined | null): number | null {
  if (!value) {
    return null
  }
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

/** 条目「收藏/保存」时刻：书签优先 Chrome dateAdded，否则 createdAt。 */
export function memoryItemSavedAtMs(item: MemoryItem): number | null {
  return resolveMemoryItemSavedAtMs(item)
}

/**
 * 条目是否落在时间窗内（J7 · 按 timeRange.field 收口）。
 * - saved：只判保存侧（createdAt / chromeCreatedAt）
 * - published / highlighted：无可靠存储 → 永不硬命中（调用方须已降软）
 * - ambiguous / 缺省：多字段软判（createdAt / lastOpenedAt / chromeCreatedAt）
 */
export function memoryItemInTimeRange(item: MemoryItem, timeRange: RecallTimeRange): boolean {
  const fromMs = Date.parse(timeRange.from)
  const toMs = Date.parse(timeRange.to)
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return false
  }

  const field = timeRange.field
  if (field === 'published' || field === 'highlighted') {
    // 无发表/划重点时刻存储：禁止静默映射保存时间
    return false
  }

  const savedSide = [
    item.createdAt,
    item.type === 'bookmark' ? item.payload.chromeCreatedAt : undefined
  ]
  const candidates = field === 'saved' ? savedSide : [...savedSide, item.clues.lastOpenedAt]

  for (const value of candidates) {
    const ms = parseIsoMs(value)
    if (ms !== null && ms >= fromMs && ms <= toMs) {
      return true
    }
  }
  return false
}

/**
 * 解析后的时间约束是否应硬筛（ADR-011）。
 * - 显式 timeConfidence 优先
 * - 无字段时按 label 派生
 * - recently_saved 合成 recent 窗（无显式 timeLabel）按 high
 */
export function resolveEffectiveTimeConfidence(
  parsed: ParsedRecallClue,
  range: RecallTimeRange | undefined
): RecallTimeConfidence | undefined {
  if (!range) {
    return undefined
  }
  if (parsed.timeConfidence) {
    return parsed.timeConfidence
  }
  if (parsed.timeRange) {
    return timeConfidenceForRelativeLabel(parsed.timeRange.label)
  }
  // effectiveParsedTimeRange 合成的 recent（刚存）→ 硬筛近窗
  if (parsed.behaviorHints?.includes('recently_saved') && range.label === 'recent') {
    return 'high'
  }
  return timeConfidenceForRelativeLabel(range.label)
}

/** 是否应对命中列表做时间硬排除。hedged → 永不硬筛（软加分见 applyParsedClueScoreBoosts）。 */
export function shouldHardFilterByTime(
  parsed: ParsedRecallClue,
  range: RecallTimeRange | undefined = parsed.timeRange
): boolean {
  if (isTimeRangeHedged(parsed)) {
    return false
  }
  // J7：ambiguous/published/highlighted 不硬门（无存储或字段未明示）
  if (range && !timeFieldAllowsHardFilter(range.field)) {
    return false
  }
  return resolveEffectiveTimeConfidence(parsed, range) === 'high'
}

/**
 * high 置信时硬排除窗外命中（含刚存合成的 recent 窗）。
 * low 置信不硬切（软加分见 applyParsedClueScoreBoosts）。
 */
export function filterMatchesByParsedTimeRange(
  matches: RecallMatch[],
  parsed: ParsedRecallClue,
  nowMs: number = Date.now()
): RecallMatch[] {
  const range = effectiveParsedTimeRange(parsed, nowMs)
  if (!range) {
    return matches
  }
  if (!shouldHardFilterByTime(parsed, range)) {
    return matches
  }
  return matches.filter(match => memoryItemInTimeRange(match.item, range))
}

/**
 * 类型硬门用内容证据 blob（书签/摘录同权）。
 * **认：** tags（enrichment objectType）/ title / summary(synopsis) / note / pageTitle / sourceLabel
 * **不认：** selectedText / textExcerpt（正文污染）；url / domain / host（仅软排，不作硬门）
 * **不认 keywords：** 词面兜底不再拼 clues.keywords（纠错九；防 song 残留放行 Lyria）。
 * R1b：song 词面复核用 `excludeTags`，避免 song tag 自引用冒充媒体实证。
 */
function collectItemMatchBlob(item: MemoryItem, options: { excludeTags?: boolean } = {}): string {
  const { clues } = item
  // 时间轴覆盖优先；无覆盖才用 clues.note 投影（禁止双计）
  const override = getAliveNoteBodiesOverride(item)
  const noteParts =
    override != null
      ? override.map(entry => entry.body)
      : clues.note?.trim()
        ? [clues.note.trim()]
        : []
  const parts = [
    clues.title,
    clues.summary,
    ...noteParts,
    ...(options.excludeTags ? [] : clues.tags),
    ...(item.type === 'bookmark'
      ? [item.payload.title]
      : [item.payload.pageTitle, item.payload.sourceLabel ?? ''])
  ].filter((value): value is string => Boolean(value))

  // 保留空格：compact 会把 notes+on+g 粘成 notesong，伪命中 song
  return normalizeRecallText(parts.join(' '))
}

function isAsciiWordChar(char: string | undefined): boolean {
  return Boolean(char && /[a-z0-9]/.test(char))
}

/** 条目文本是否含类型词面（ASCII 须词边界，避免 notesong⊂song）。 */
function itemBlobHasSurface(normalizedBlob: string, surface: string): boolean {
  const needle = normalizeRecallText(surface)
  if (!needle) {
    return false
  }
  const isAsciiNeedle = /^[a-z0-9 ]+$/.test(needle)
  if (!isAsciiNeedle) {
    return normalizedBlob.includes(needle)
  }

  let fromIndex = 0
  while (fromIndex < normalizedBlob.length) {
    const index = normalizedBlob.indexOf(needle, fromIndex)
    if (index < 0) {
      return false
    }
    const before = normalizedBlob[index - 1]
    const after = normalizedBlob[index + needle.length]
    if (!isAsciiWordChar(before) && !isAsciiWordChar(after)) {
      return true
    }
    fromIndex = index + 1
  }
  return false
}

/** 与 article 硬门冲突的媒体/专有类型 tag（有则摘录/书签不再默认算文章）。 */
const ARTICLE_CONFLICT_TYPE_TAGS = new Set(['song', 'video', 'poem', 'code', 'command', 'password'])

/** 线索含明确视频形态（不含歧义 clip；含 documentary/纪录片子体裁）。 */
const STRONG_VIDEO_CLUE_PATTERN =
  /\b(video|movie|film|youtube|documentar(?:y|ies))\b|视频|电影|影片|纪录片/

/**
 * 该 typeAnchor 是否启用硬门（否则仅软加分）。
 * - song/poem/code/…：始终硬门
 * - article：硬门（证据含无冲突 tag 的摘录/书签载体）
 * - video：仅强表面硬门（clip 口语不硬切，避免误杀摘录）
 * - quote/page/bookmark：易与资产 kind / excerpt 词面混淆 → 仅软排
 * - certainty.objectTypes[type]=hedge：关硬门（软加分保留）
 */
export function shouldApplyTypeHardGate(
  typeAnchor: RecallObjectType,
  clue: string,
  parsed?: ParsedRecallClue
): boolean {
  // 对冲类型：不得硬淘汰（excludeObjectTypes 硬排除仍另走）
  if (parsed && isObjectTypeHedged(parsed, typeAnchor)) {
    return false
  }
  // 否定+类型：对被排除类型不开硬门（防「不要视频」反转成 video 硬门）
  if (clueExcludesObjectType(clue, typeAnchor)) {
    return false
  }
  switch (typeAnchor) {
    case 'song':
    case 'poem':
    case 'code':
    case 'command':
    case 'password':
    case 'article':
      return true
    case 'video':
      return STRONG_VIDEO_CLUE_PATTERN.test(normalizeRecallText(clue))
    case 'quote':
    case 'page':
    case 'bookmark':
      return false
    default:
      return false
  }
}

/** 条目是否仅有弱 song tag（无媒体实证 / 非 clueOnly 词面）——可软加分，不可单独过硬门。 */
export function memoryItemHasWeakSongTagOnly(item: MemoryItem): boolean {
  const tags = item.clues.tags.map(tag => normalizeRecallText(tag))
  if (!tags.includes('song')) {
    return false
  }
  if (memoryItemEmpiricalMediaObjectTypes(item).has('song')) {
    return false
  }
  const blob = collectItemMatchBlob(item, { excludeTags: true })
  const surfaces = OBJECT_TYPE_SURFACES.get('song') ?? []
  if (surfaces.some(surface => surface.length > 0 && itemBlobHasSurface(blob, surface))) {
    return false
  }
  return true
}

/**
 * 代码文档形态信号（I4）：title/summary/keywords/tags 内容理解，禁止 host 枚举。
 * 文档站/组件库/API 参考类；换库仍成立。
 */
const CODE_DOC_MORPHOLOGY_SURFACES: readonly string[] = [
  'api reference',
  'api documentation',
  'component reference',
  'component api',
  'web docs',
  'web api',
  'components',
  'documentation',
  'api docs',
  'hooks',
  'props',
  'typescript',
  'javascript api',
  '组件文档',
  '接口文档',
  '组件库',
  '组件',
  'api'
]

function memoryItemHasCodeDocMorphology(item: MemoryItem): boolean {
  const blob = collectItemMatchBlob(item, { excludeTags: false })
  return CODE_DOC_MORPHOLOGY_SURFACES.some(
    surface => surface.length > 0 && itemBlobHasSurface(blob, surface)
  )
}

/**
 * 条目是否像指定对象类型（软加分 / 约束邻域主证据）。
 *
 * 证据规则（内容理解 · 无 host 表）：
 * - bookmark（objectType）：资产 kind → MemoryItem.type === 'bookmark'
 * - page：载体维别名 → bookmark item（I3）；亦认 page tag / 词面
 * - quote：载体维 → text_excerpt item（划重点）；亦认 quote tag / 词面
 * - code：tag/词面，或文档形态信号（I4；禁止 article 载体兜底复制）
 * - song（R1b）：单 song tag 不够；须媒体实证（scrub 同源）或非 clueOnly 词面；
 *   单 tag 仅弱信号见 {@link memoryItemHasWeakSongTagOnly}
 * - video：tag / 词面 / URL 结构实证（{@link memoryItemEmpiricalMediaObjectTypes} 单源）；
 *   不设「单 tag 不够」（存量 video tag 行为不变）；**禁止** article 载体兜底复制
 * - 其余：tags 含 slug（enrichment objectType），或紧凑字段词典词面
 *   （title / summary / note / pageTitle；跳过 clueOnly；ASCII 词边界）
 * - **禁止** host/domain 名单作硬门放行或拦截；URL 结构形态仅经 empirical 单源
 *
 * 注意：article 软加分**不含**「凡摘录/书签皆文章」——否则全库齐加分压扁排序。
 * 硬门空集判定另见 {@link memoryItemMatchesObjectTypeForHardGate}。
 */
export function memoryItemMatchesObjectType(
  item: MemoryItem,
  objectType: RecallObjectType
): boolean {
  // bookmark 是语料源类型：直接对齐 MemoryItem.type，不依赖标题里出现 "bookmark"
  if (objectType === 'bookmark') {
    return item.type === 'bookmark'
  }
  // page：网页/页面 type-only → 书签载体（I3）
  if (objectType === 'page') {
    if (item.type === 'bookmark') {
      return true
    }
  }
  // quote / 划重点：text_excerpt 载体（I3 · Q11 A4）
  if (objectType === 'quote') {
    if (item.type === 'text_excerpt') {
      return true
    }
  }

  const tags = item.clues.tags.map(tag => normalizeRecallText(tag))
  const hasSummary = Boolean(item.clues.summary?.trim())
  const closedObjectSlugs = new Set<RecallObjectType>(OBJECT_TYPE_SURFACES.keys())
  const hasOtherMutexTypeTag = tags.some(
    tag =>
      tag !== 'bookmark' && tag !== objectType && closedObjectSlugs.has(tag as RecallObjectType)
  )

  if (objectType === 'code') {
    if (tags.includes('code')) {
      return true
    }
    const blob = collectItemMatchBlob(item)
    const surfaces = OBJECT_TYPE_SURFACES.get('code') ?? []
    if (surfaces.some(surface => surface.length > 0 && itemBlobHasSurface(blob, surface))) {
      return true
    }
    // I4：无 code tag 时靠文档形态信号；禁止 article 载体兜底
    return memoryItemHasCodeDocMorphology(item)
  }

  if (objectType === 'song') {
    // enrich 后存量 song+page 脏 tag：读时不得再认 song（纠错八）
    if (hasSummary && hasOtherMutexTypeTag) {
      return false
    }
    const hasEmpirical = memoryItemEmpiricalMediaObjectTypes(item).has('song')
    // 词面复核不含 tags，避免 song tag 自引用冒充实证
    const songBlob = collectItemMatchBlob(item, { excludeTags: true })
    const songSurfaces = OBJECT_TYPE_SURFACES.get('song') ?? []
    const hasSurface = songSurfaces.some(
      surface => surface.length > 0 && itemBlobHasSurface(songBlob, surface)
    )
    // R1b：单 song tag 不单独过门；须实证或词面
    if (hasEmpirical || hasSurface) {
      // 纠错七：已 enrich 无 song tag → 不走纯词面兜底（实证仍认）
      if (!tags.includes('song') && hasSummary && !hasEmpirical) {
        return false
      }
      return true
    }
    return false
  }

  if (objectType === 'video') {
    // 存量 video tag 单独成立（不设 song 式「单 tag 不够」）
    if (tags.includes('video')) {
      return true
    }
    if (memoryItemEmpiricalMediaObjectTypes(item).has('video')) {
      return true
    }
    const videoBlob = collectItemMatchBlob(item)
    const videoSurfaces = OBJECT_TYPE_SURFACES.get('video') ?? []
    return videoSurfaces.some(
      surface => surface.length > 0 && itemBlobHasSurface(videoBlob, surface)
    )
  }

  if (tags.includes(objectType)) {
    return true
  }

  const blob = collectItemMatchBlob(item)
  const surfaces = OBJECT_TYPE_SURFACES.get(objectType) ?? []
  return surfaces.some(surface => surface.length > 0 && itemBlobHasSurface(blob, surface))
}

/**
 * 硬门用类型证据：在软证据之上，article 额外认「无冲突媒体 tag 的摘录/书签载体」。
 * 新闻书签常无 article 词面，硬切不得整池清空；软排仍靠字面/标签区分。
 * **禁止**把 article 载体兜底复制给 code（I4）或 video（非默认媒体类，不对称）。
 */
export function memoryItemMatchesObjectTypeForHardGate(
  item: MemoryItem,
  objectType: RecallObjectType
): boolean {
  if (memoryItemMatchesObjectType(item, objectType)) {
    return true
  }
  if (objectType !== 'article') {
    return false
  }
  const tags = item.clues.tags.map(tag => normalizeRecallText(tag))
  if (tags.some(tag => ARTICLE_CONFLICT_TYPE_TAGS.has(tag))) {
    return false
  }
  return item.type === 'text_excerpt' || item.type === 'bookmark'
}

/** 未知层 pathname 冲突 token（精确轴护栏；工具页/文档/登录等）。 */
const BARE_VIDEO_UNKNOWN_CONFLICT_PATH_TOKENS = new Set([
  'article',
  'articles',
  'blog',
  'post',
  'posts',
  'docs',
  'doc',
  'tool',
  'tools',
  'api',
  'reference',
  'help',
  'support',
  'login',
  'auth'
])

/** 未知层正向非 video 闭集（tag/词面；不含 page/quote 载体兜底）。 */
const BARE_VIDEO_UNKNOWN_CONFLICT_OBJECT_TYPES = [
  'article',
  'code',
  'song',
  'poem',
  'command',
  'password',
  'page',
  'quote'
] as const

/**
 * bare video 有界未知层：条目是否带正向非 video 冲突证据（不得补位）。
 * page/quote 只认 tag/词面，不认载体兜底（否则全书签皆冲突）。
 */
export function memoryItemHasBareVideoUnknownLayerConflict(item: MemoryItem): boolean {
  const tags = item.clues.tags.map(tag => normalizeRecallText(tag))
  for (const type of BARE_VIDEO_UNKNOWN_CONFLICT_OBJECT_TYPES) {
    if (tags.includes(type)) {
      return true
    }
  }
  const blob = collectItemMatchBlob(item, { excludeTags: true })
  for (const type of BARE_VIDEO_UNKNOWN_CONFLICT_OBJECT_TYPES) {
    const surfaces = OBJECT_TYPE_SURFACES.get(type) ?? []
    if (surfaces.some(surface => surface.length > 0 && itemBlobHasSurface(blob, surface))) {
      return true
    }
  }
  if (memoryItemHasCodeDocMorphology(item)) {
    return true
  }
  const empirical = memoryItemEmpiricalMediaObjectTypes(item)
  if (empirical.has('song') || empirical.has('poem')) {
    return true
  }
  if (item.type === 'bookmark') {
    const url = item.payload.url.trim()
    if (
      url &&
      pathnameTokensFromUrl(url).some(token => BARE_VIDEO_UNKNOWN_CONFLICT_PATH_TOKENS.has(token))
    ) {
      return true
    }
  }
  return false
}

/** firm video + 无内容词 → 允许在证据池空时触发未知层。 */
function shouldFillBareVideoUnknownLayer(parsed: ParsedRecallClue): boolean {
  const firmTypes = (parsed.objectTypes ?? []).filter(type => !isObjectTypeHedged(parsed, type))
  if (firmTypes.length === 0 || !firmTypes.every(type => type === 'video')) {
    return false
  }
  return retrievalContentTerms(parsed).length === 0
}

/**
 * 类型未知、无冲突证据的书签补位（need_a_clue 层；上限 pageSize）。
 * 仍过 exclude / firm 时间硬筛；不挂 constraint_neighborhood。
 */
function collectBareVideoUnknownLayerMatches(
  items: readonly MemoryItem[],
  parsed: ParsedRecallClue,
  nowMs: number,
  limit: number
): RecallMatch[] {
  const range = effectiveParsedTimeRange(parsed, nowMs)
  let candidates = items.filter(item => item.type === 'bookmark')
  candidates = candidates.filter(item => !memoryItemMatchesObjectTypeForHardGate(item, 'video'))
  candidates = candidates.filter(item => !memoryItemHasBareVideoUnknownLayerConflict(item))
  if (parsed.excludeObjectTypes && parsed.excludeObjectTypes.length > 0) {
    candidates = candidates.filter(
      item =>
        !itemHitsExcludeObjectTypes(item, parsed.excludeObjectTypes, memoryItemMatchesObjectType)
    )
  }
  if (range && shouldHardFilterByTime(parsed, range)) {
    candidates = candidates.filter(item => memoryItemInTimeRange(item, range))
  }
  const ranked = candidates.toSorted((left, right) => {
    const byTime = itemCreatedMs(right) - itemCreatedMs(left)
    if (byTime !== 0) {
      return byTime
    }
    return left.id.localeCompare(right.id)
  })
  return ranked.slice(0, limit).map((item, index) => ({
    item,
    // 地板 < top_pick 门槛，交付侧再以 type_unconfirmed 降级兜底
    score: Math.max(1, CONSTRAINT_SOFT_OUT_OF_RANGE_SCORE_FLOOR - index),
    matchedFields: [RECALL_TYPE_UNCONFIRMED_FIELD]
  }))
}

/**
 * typeAnchor 硬门：有锚点且应硬切时只保留有类型证据的候选；否则原样返回。
 * 空集由调用方诚实弃答（禁止属性词跨类型凑数）。
 */
export function filterMatchesByTypeAnchor(
  matches: readonly RecallMatch[],
  typeAnchor: RecallObjectType | undefined,
  options: { clue?: string; parsed?: ParsedRecallClue } = {}
): RecallMatch[] {
  if (!typeAnchor) {
    return [...matches]
  }
  if (!shouldApplyTypeHardGate(typeAnchor, options.clue ?? '', options.parsed)) {
    return [...matches]
  }
  return matches.filter(match => memoryItemMatchesObjectTypeForHardGate(match.item, typeAnchor))
}

/**
 * 1-102-4：提取本轮须前置实证硬门的 firm 媒体类型（song/video；hedged 类型维持软门不入列）。
 */
export function firmMediaHardGateTypes(parsed: ParsedRecallClue, clue: string): RecallObjectType[] {
  const effectiveClue = parsed.raw || clue
  const candidates = new Set<RecallObjectType>()
  for (const type of parsed.objectTypes ?? []) {
    if (type === 'song' || type === 'video') {
      candidates.add(type)
    }
  }
  if (parsed.typeAnchor === 'song' || parsed.typeAnchor === 'video') {
    candidates.add(parsed.typeAnchor)
  }
  return [...candidates].filter(type => shouldApplyTypeHardGate(type, effectiveClue, parsed))
}

/**
 * 1-102-4：统一类型硬门过滤（typeAnchor 硬门 + firm 媒体类型 song/video 实证硬门前置）。
 */
export function filterMatchesByFirmTypeHardGate(
  matches: readonly RecallMatch[],
  parsed: ParsedRecallClue,
  clue: string
): RecallMatch[] {
  const effectiveClue = parsed.raw || clue
  const afterAnchor = filterMatchesByTypeAnchor(matches, parsed.typeAnchor, {
    clue: effectiveClue,
    parsed
  })
  const firmMedia = firmMediaHardGateTypes(parsed, effectiveClue)
  if (firmMedia.length === 0) {
    return afterAnchor
  }
  return afterAnchor.filter(
    match =>
      match.matchedFields.includes(RECALL_TYPE_UNCONFIRMED_FIELD) ||
      firmMedia.some(type => memoryItemMatchesObjectTypeForHardGate(match.item, type))
  )
}

/**
 * 无内容词 + 时间/刚存/类型约束：按近因列邻域，禁止把虚词当关键词扫库。
 * 产品：用户忘了标题才开口；「just saved」「recently collected bookmark」均须出邻域。
 *
 * **模型语义（§7.05 · ADR-014 · D1-B 退化弱 Topic，2026-10-06 裁决）：**
 * 本函数是 Recall Request 模型中 **Preference-driven 路径** 的入口判定器——
 * 当请求无内容词、但存在强类型 / 时间（high 置信）/ 刚存约束时，认为请求携带一个退化弱 Topic，
 * 仍属 Recall 范畴（区别于 `missing_topic` → Discovery 边界）。
 * 不可与「零锚点助手发令」混淆；后者走 `shouldSkipRecallAsZeroAnchor`。
 */
export function shouldRecallByConstraintNeighborhood(parsed: ParsedRecallClue): boolean {
  // 用检索有效内容词（含 bridgeTerms）：play/like 等弱残留不得挡约束邻域（R0 助手发令）
  if (retrievalContentTerms(parsed).length > 0) {
    return false
  }
  const hasType = Boolean(parsed.objectTypes && parsed.objectTypes.length > 0)
  const hasRecentSaved = Boolean(parsed.behaviorHints?.includes('recently_saved'))
  const hasTime = Boolean(parsed.timeRange)
  // 纯低置信/对冲时间 + 无类型 + 无刚存 → 不进约束邻域（「上次那个」/「好像上周」假 top_pick 止血）
  if (hasTime && !hasType && !hasRecentSaved) {
    if (isTimeRangeHedged(parsed)) {
      return false
    }
    const confidence = resolveEffectiveTimeConfidence(parsed, parsed.timeRange)
    if (confidence !== 'high') {
      return false
    }
  }
  // 仅「just saved」也成立：不要求再说 bookmark / article
  return hasRecentSaved || hasTime || hasType
}

/** recently_saved 且无线性时间词时，视为 recent 窗。 */
export function effectiveParsedTimeRange(
  parsed: ParsedRecallClue,
  nowMs: number
): RecallTimeRange | undefined {
  if (parsed.timeRange) {
    return parsed.timeRange
  }
  if (parsed.behaviorHints?.includes('recently_saved')) {
    // 刚存合成窗：默认 saved 字段（行为侧）
    return { ...resolveRelativeTimeRange('recent', nowMs), field: 'saved' as const }
  }
  return undefined
}

function itemCreatedMs(item: MemoryItem): number {
  return memoryItemSavedAtMs(item) ?? 0
}

/**
 * 获取约束邻域过滤后的 item 池（时间/类型硬筛）。
 *
 * 用途：Gap 4 TopicLookup 须在约束过滤后的池中运行，而非全量 items，
 * 避免 TopicLookup 绕过时间/类型过滤。
 *
 * @param items 全量候选池
 * @param parsed 解析结果
 * @param nowMs 当前时间戳
 * @returns 约束过滤后的 MemoryItem[]（时间/类型硬筛后）
 */
function getConstraintFilteredPool(
  items: MemoryItem[],
  parsed: ParsedRecallClue,
  nowMs: number
): MemoryItem[] {
  const range = effectiveParsedTimeRange(parsed, nowMs)
  const types = parsed.objectTypes

  let pool = items
  if (types && types.length > 0) {
    // hedged 类型不硬筛；仅 firm 类型参与硬门
    const firmTypes = types.filter(type => !isObjectTypeHedged(parsed, type))
    if (firmTypes.length > 0) {
      pool = pool.filter(item =>
        firmTypes.some(type => memoryItemMatchesObjectTypeForHardGate(item, type))
      )
    }
  }
  if (range && shouldHardFilterByTime(parsed, range)) {
    pool = pool.filter(item => memoryItemInTimeRange(item, range))
  }
  if (parsed.excludeObjectTypes && parsed.excludeObjectTypes.length > 0) {
    pool = pool.filter(
      item =>
        !itemHitsExcludeObjectTypes(item, parsed.excludeObjectTypes, memoryItemMatchesObjectType)
    )
  }
  return pool
}

/**
 * 约束邻域：时间按置信硬筛或软排 + 可选类型过滤，按 createdAt 近因打分。
 * 最新一条须达 Top Pick 阈值（建议，非神谕）。
 */
export function recallMatchesByConstraintNeighborhood(
  items: MemoryItem[],
  parsed: ParsedRecallClue,
  nowMs: number
): RecallMatch[] {
  const range = effectiveParsedTimeRange(parsed, nowMs)
  const types = parsed.objectTypes
  const timeConfidence = resolveEffectiveTimeConfidence(parsed, range)
  const softTimeRank = Boolean(range) && (timeConfidence === 'low' || isTimeRangeHedged(parsed))
  const hedgedTypes = (types ?? []).filter(type => isObjectTypeHedged(parsed, type))
  const firmTypes = (types ?? []).filter(type => !isObjectTypeHedged(parsed, type))

  let pool = items
  if (firmTypes.length > 0) {
    // 与交付类型硬门同口径；hedged 类型不参与硬筛
    pool = pool.filter(item =>
      firmTypes.some(type => memoryItemMatchesObjectTypeForHardGate(item, type))
    )
  }
  // I2：excludeObjectTypes 在约束邻域收口硬滤（与 keyword/hybrid 交付同规）
  if (parsed.excludeObjectTypes && parsed.excludeObjectTypes.length > 0) {
    pool = pool.filter(
      item =>
        !itemHitsExcludeObjectTypes(item, parsed.excludeObjectTypes, memoryItemMatchesObjectType)
    )
  }

  // V5：firm video + 无内容词 + 有证据池空 → 有界未知层补位（单落点；不复制到 getConstraintFilteredPool）
  if (pool.length === 0 && shouldFillBareVideoUnknownLayer(parsed)) {
    return collectBareVideoUnknownLayerMatches(items, parsed, nowMs, RECALL_RESULT_PAGE_SIZE)
  }

  if (range && shouldHardFilterByTime(parsed, range)) {
    pool = pool.filter(item => memoryItemInTimeRange(item, range))
  }

  if (pool.length === 0) {
    return []
  }

  // Q3：同层 savedAt 近因；同分以 id tie-break
  // 1-102-3：firm 类型按软证据分层（tier0 软证据 / tier1 carrier-only），与 I5 hedged 证据层正交并存
  // 排序键序：firm 证据 tier → hedged 证据 tier → soft 时间窗内 → savedAt 近因 → id tie-break
  const FIRM_TYPE_EVIDENCE_TIER = 0
  const FIRM_TYPE_CARRIER_ONLY_TIER = 1
  const HEDGED_TYPE_EVIDENCE_TIER = 0
  const HEDGED_TYPE_NO_EVIDENCE_TIER = 1
  const firmEvidenceTierOf = (item: MemoryItem): number =>
    firmTypes.some(type => memoryItemMatchesObjectType(item, type))
      ? FIRM_TYPE_EVIDENCE_TIER
      : FIRM_TYPE_CARRIER_ONLY_TIER
  const hedgedEvidenceTierOf = (item: MemoryItem): number =>
    hedgedTypes.some(type => memoryItemMatchesObjectTypeForHardGate(item, type))
      ? HEDGED_TYPE_EVIDENCE_TIER
      : HEDGED_TYPE_NO_EVIDENCE_TIER
  const ranked = pool.toSorted((left, right) => {
    if (firmTypes.length > 0) {
      const firmDiff = firmEvidenceTierOf(left) - firmEvidenceTierOf(right)
      if (firmDiff !== 0) {
        return firmDiff
      }
    }
    if (hedgedTypes.length > 0) {
      const hedgedDiff = hedgedEvidenceTierOf(left) - hedgedEvidenceTierOf(right)
      if (hedgedDiff !== 0) {
        return hedgedDiff
      }
    }
    if (range && softTimeRank) {
      const leftIn = memoryItemInTimeRange(left, range) ? 1 : 0
      const rightIn = memoryItemInTimeRange(right, range) ? 1 : 0
      if (rightIn !== leftIn) {
        return rightIn - leftIn
      }
    }
    const byTime = itemCreatedMs(right) - itemCreatedMs(left)
    if (byTime !== 0) {
      return byTime
    }
    return left.id.localeCompare(right.id)
  })
  const newestMs = itemCreatedMs(ranked[0]!)

  return ranked.map((item, index) => {
    const ageGapDays = Math.max(0, (newestMs - itemCreatedMs(item)) / (24 * 60 * 60 * 1000))
    // 最新 = Top Pick 门槛；越旧分越低，仍可进 Also Possible
    let score = Math.max(1, RECALL_TOP_PICK_MIN_SCORE - index - Math.floor(ageGapDays))
    const softOutOfRange =
      Boolean(range) &&
      softTimeRank &&
      // published/highlighted 无存储可比：不按 saved 窗外罚分
      range!.field !== 'published' &&
      range!.field !== 'highlighted' &&
      !memoryItemInTimeRange(item, range!)
    if (softOutOfRange) {
      // J5：地板保住 need_a_clue 交付，禁压到 1 假诚实空
      score = Math.max(
        CONSTRAINT_SOFT_OUT_OF_RANGE_SCORE_FLOOR,
        score - CONSTRAINT_OUT_OF_RANGE_SCORE_PENALTY
      )
    }
    const hasFirmSoftEvidence =
      firmTypes.length > 0 && firmTypes.some(type => memoryItemMatchesObjectType(item, type))
    const hasHedgedTypeEvidence =
      hedgedTypes.length > 0 &&
      hedgedTypes.some(type => memoryItemMatchesObjectTypeForHardGate(item, type))
    const hasAnyTypeConstraint = firmTypes.length > 0 || hedgedTypes.length > 0
    // 类型解释诚实：无类型纯时间邻域照旧；有类型约束时仅真实类型证据才挂 constraint_neighborhood（Fits this type）
    const matchedFields =
      !hasAnyTypeConstraint || hasFirmSoftEvidence || hasHedgedTypeEvidence
        ? ([
            'constraint_neighborhood',
            ...(softOutOfRange ? (['time_soft_out_of_range'] as const) : [])
          ] as string[])
        : softOutOfRange
          ? (['time_soft_out_of_range'] as string[])
          : ([] as string[])
    const firmTier = hasFirmSoftEvidence ? FIRM_TYPE_EVIDENCE_TIER : FIRM_TYPE_CARRIER_ONLY_TIER
    const hedgedTier = hasHedgedTypeEvidence
      ? HEDGED_TYPE_EVIDENCE_TIER
      : HEDGED_TYPE_NO_EVIDENCE_TIER
    const deliveryOrderTier =
      firmTypes.length > 0 && hedgedTypes.length > 0
        ? firmTier * 2 + hedgedTier
        : firmTypes.length > 0
          ? firmTier
          : hedgedTypes.length > 0
            ? hedgedTier
            : undefined
    return {
      item,
      score,
      matchedFields,
      ...(deliveryOrderTier !== undefined ? { deliveryOrderTier } : {})
    }
  })
}

/** 在已有词面分上叠加结构化软加权（无词面命中不加）。high 时间已硬过滤；low 时间窗内另加 soft boost。 */
export function applyParsedClueScoreBoosts(
  match: RecallMatch,
  parsed: ParsedRecallClue,
  nowMs: number = Date.now()
): RecallMatch {
  if (match.score <= 0) {
    return match
  }

  let boost = 0

  if (parsed.objectTypes?.some(type => memoryItemMatchesObjectType(match.item, type))) {
    boost += RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST
  } else if (parsed.objectTypes?.includes('song') && memoryItemHasWeakSongTagOnly(match.item)) {
    // R1b：单 song 脏/弱 tag 仅软加分，不构成硬门通过
    boost += RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST
  }

  if (
    parsed.noteHint &&
    (getAliveNoteBodiesOverride(match.item)?.some(entry => entry.body.trim().length > 0) ||
      match.item.clues.note?.trim())
  ) {
    boost += RECALL_ORCHESTRATION_NOTE_HINT_BOOST
  }

  if (
    parsed.behaviorHints?.includes('often_opened') &&
    (match.item.clues.settledCount ?? 0) >= OFTEN_OPENED_MIN_COUNT
  ) {
    boost += RECALL_ORCHESTRATION_OFTEN_OPENED_BOOST
  }

  if (parsed.behaviorHints?.includes('recently_saved')) {
    const savedMs = memoryItemSavedAtMs(match.item)
    if (savedMs !== null && nowMs - savedMs <= RECENTLY_SAVED_WINDOW_MS) {
      boost += RECALL_ORCHESTRATION_RECENTLY_SAVED_BOOST
    }
  }

  // half_read：仅 openCount≥1 软加分，计入行为加成上限（不再抬「未打开」项）
  if (parsed.behaviorHints?.includes('half_read')) {
    const openCount = match.item.clues.openCount ?? 0
    if (openCount >= 1) {
      const already = computeBehaviorBoost(match.item, { nowMs })
      const room = Math.max(0, RECALL_BEHAVIOR_BOOST_CAP - already)
      boost += Math.min(RECALL_HALF_READ_OPENED_BONUS, room)
    }
  }

  // low 置信或 hedged：窗内软加分（hedged 不硬筛，命中仍靠前）
  const softTimeRange = parsed.timeRange
  if (
    softTimeRange &&
    (resolveEffectiveTimeConfidence(parsed, softTimeRange) === 'low' ||
      isTimeRangeHedged(parsed)) &&
    memoryItemInTimeRange(match.item, softTimeRange)
  ) {
    boost += RECALL_ORCHESTRATION_TIME_SOFT_IN_RANGE_BOOST
  }

  if (boost === 0) {
    return match
  }

  return {
    ...match,
    score: match.score + boost
  }
}

/**
 * 时间硬/软筛 → 内容佐证；high 空佐证时一次 soft 回退。
 */
export function applyTimeFilterThenContentCorroborationWithSoftReopen(
  scoredMatches: RecallMatch[],
  parsed: ParsedRecallClue,
  nowMs: number = Date.now(),
  noteMatches?: NoteMatchSet,
  corpusDistinctiveness?: {
    termDocumentFrequency: ReadonlyMap<string, number>
    corpusDocumentCount: number
  }
): {
  matches: RecallMatch[]
  effectiveParsed: ParsedRecallClue
  timeSoftReopen: boolean
} {
  const hardTimed = filterMatchesByParsedTimeRange(scoredMatches, parsed, nowMs)
  const { contentTerms: corroborationContent, bridgeTerms: corroborationBridge } =
    corroborationTermsFromParsed(parsed)
  const objectTypeOpts = withObjectTypeCorroborationOptions(
    parsed.objectTypes,
    memoryItemMatchesObjectType
  )
  const bridgeOpts = {
    ...(corroborationBridge.length > 0 ? { bridgeTerms: corroborationBridge } : {}),
    ...(objectTypeOpts ?? {}),
    ...(corpusDistinctiveness?.termDocumentFrequency &&
    corpusDistinctiveness.corpusDocumentCount != null
      ? {
          termDocumentFrequency: corpusDistinctiveness.termDocumentFrequency,
          corpusDocumentCount: corpusDistinctiveness.corpusDocumentCount
        }
      : {})
  }
  const corroborationOpts = Object.keys(bridgeOpts).length > 0 ? bridgeOpts : undefined
  let corroborated = filterMatchesByContentTermCorroboration(
    hardTimed,
    corroborationContent,
    noteMatches,
    corroborationOpts
  )
  // 明确排除：词面命中任一 excludeContentTerms → 硬剔除（不因排除空池做时间 soft 回退）
  corroborated = filterMatchesByExcludeContentTerms(corroborated, parsed.excludeContentTerms)
  // 类型排除：命中 excludeObjectTypes → 硬剔除（与内容排除同级；无 soft 回退）
  corroborated = filterMatchesByExcludeObjectTypes(
    corroborated,
    parsed.excludeObjectTypes,
    memoryItemMatchesObjectType
  )
  if (!shouldAttemptTimeSoftReopen(parsed, corroborated.length)) {
    return { matches: corroborated, effectiveParsed: parsed, timeSoftReopen: false }
  }
  const softParsed = parsedClueForTimeSoftReopen(parsed)
  const softTimed = filterMatchesByParsedTimeRange(scoredMatches, softParsed, nowMs)
  corroborated = filterMatchesByContentTermCorroboration(
    softTimed,
    corroborationContent,
    noteMatches,
    corroborationOpts
  )
  corroborated = filterMatchesByExcludeContentTerms(corroborated, softParsed.excludeContentTerms)
  corroborated = filterMatchesByExcludeObjectTypes(
    corroborated,
    softParsed.excludeObjectTypes,
    memoryItemMatchesObjectType
  )
  return {
    matches: corroborated,
    effectiveParsed: softParsed,
    timeSoftReopen: true
  }
}

/**
 * 约束邻域 → buildRecallResult 的类型代选参（与主路径硬门口径对齐）。
 * 无 contentTerms 时仍须挡「仅页名表面」摘录占位。
 */
function buildConstraintDeliveryOptions(
  parsed: ParsedRecallClue,
  rawClue: string
): {
  typeAnchor?: RecallObjectType
  objectTypes?: readonly RecallObjectType[]
  firmMediaTypes?: readonly RecallObjectType[]
  matchesObjectType?: typeof memoryItemMatchesObjectType
  matchesObjectTypeForHardGate?: typeof memoryItemMatchesObjectTypeForHardGate
  typeHardGateApplied: boolean
  ascendWiden?: boolean
} {
  const effectiveClue = parsed.raw || rawClue
  const typeAnchor = parsed.typeAnchor
  const applyHardGate = Boolean(
    typeAnchor && shouldApplyTypeHardGate(typeAnchor, effectiveClue, parsed)
  )
  const firmMediaTypes = firmMediaHardGateTypes(parsed, effectiveClue)
  return {
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(parsed.objectTypes && parsed.objectTypes.length > 0
      ? {
          objectTypes: parsed.objectTypes,
          matchesObjectType: memoryItemMatchesObjectType
        }
      : {}),
    ...(firmMediaTypes.length > 0 ? { firmMediaTypes } : {}),
    // J6 / 1-102-4：升维或 firm 媒体类型时即使去锚也须透传硬门判定器
    ...(applyHardGate ||
    firmMediaTypes.length > 0 ||
    parsed.dialogOperators?.includes('ascend_widen')
      ? { matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate }
      : {}),
    typeHardGateApplied: applyHardGate,
    ...(parsed.dialogOperators?.includes('ascend_widen') ? { ascendWiden: true } : {})
  }
}

/**
 * 带口语解析的关键词 Recall。
 * RecallResult.clue 仍为用户原始 clue（UI 展示）；内部 Filter 可用剥离槽位后的 `filterClue`。
 * 无内容词且具备时间+类型（或刚存）时走约束邻域，不把虚词当检索词。
 */
export function recallByKeywordWithParsedClue(
  items: MemoryItem[],
  clue: string,
  options: OrchestrateKeywordRecallOptions = {}
): RecallResult {
  const raw = clue.trim()
  if (!raw) {
    return {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: ''
    }
  }

  const nowMs = options.nowMs ?? Date.now()
  const parsed = withRecallTopic(options.parsed ?? parseRecallClue(raw, { nowMs }))
  const poolLimit = options.candidateLimit ?? RECALL_RESULT_POOL_LIMIT

  if (shouldSkipRecallAsZeroAnchor(raw, parsed)) {
    return injectTopic(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: raw,
        parsed,
        // H-topic：零锚点即无主题锚，标缺主题。
        ...(hasRecallTopicAnchor(parsed) ? {} : { emptyKind: 'missing_topic' as const })
      },
      parsed
    )
  }

  // H-topic 主题必填：无主题锚（无 C/G）且非时间/类型约束邻域 → 不进检索。
  // 泛词撑不起一次检索（如 "A word that was learned before"）：返回什么都是错的。
  if (!hasRecallTopicAnchor(parsed) && !shouldRecallByConstraintNeighborhood(parsed)) {
    return injectTopic(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: raw,
        parsed,
        emptyKind: 'missing_topic',
        relatedGuess: null
      },
      parsed
    )
  }

  if (shouldRecallByConstraintNeighborhood(parsed)) {
    // 约束邻域分支：时间/类型过滤后，补充 TopicLookup（独立语义路径）。
    // 注意：约束邻域本身无 contentTerms，Topic terms 来自 parsed.topic（独立来源）。

    // 获取约束过滤后的 item 池（时间/类型硬筛后的条目，供 TopicLookup 用）。
    // 注意：这里直接复用 recallMatchesByConstraintNeighborhood 内部的过滤逻辑。
    // 为避免重复计算，先用约束邻域获取过滤后的 pool。
    const constraintPool = getConstraintFilteredPool(items, parsed, nowMs)

    const constraintLinkStatus =
      options.behaviorProfile === 'omnibox' ? undefined : options.linkStatusByItemId

    let effectiveConstraintParsed = parsed
    let constraintTimeSoftReopen = false
    let constraintMatches = applyStalePenaltiesToMatches(
      recallMatchesByConstraintNeighborhood(items, parsed, nowMs).map(match =>
        applyParsedClueScoreBoosts(match, parsed, nowMs)
      ),
      constraintLinkStatus,
      options.behaviorProfile
    )
    let activeConstraintPool = constraintPool

    // C2：type-only + 时间硬窗空 → 一次 soft reopen（明示，不静默空）
    if (
      constraintMatches.length === 0 &&
      activeConstraintPool.length === 0 &&
      shouldAttemptTimeSoftReopen(parsed, 0)
    ) {
      constraintTimeSoftReopen = true
      effectiveConstraintParsed = parsedClueForTimeSoftReopen(parsed)
      activeConstraintPool = getConstraintFilteredPool(items, effectiveConstraintParsed, nowMs)
      constraintMatches = applyStalePenaltiesToMatches(
        recallMatchesByConstraintNeighborhood(items, effectiveConstraintParsed, nowMs).map(match =>
          applyParsedClueScoreBoosts(match, effectiveConstraintParsed, nowMs)
        ),
        constraintLinkStatus,
        options.behaviorProfile
      )
    }

    // 类型/时间约束邻域空池 → 诚实弃答（禁止缺 emptyKind；与类型硬门空集同口径）
    if (constraintMatches.length === 0 && activeConstraintPool.length === 0) {
      const firmTypes = (effectiveConstraintParsed.objectTypes ?? []).filter(
        type => !isObjectTypeHedged(effectiveConstraintParsed, type)
      )
      const hasTypeConstraint = firmTypes.length > 0
      const range = effectiveParsedTimeRange(effectiveConstraintParsed, nowMs)
      const hasHardTime = Boolean(range) && shouldHardFilterByTime(effectiveConstraintParsed, range)
      if (hasTypeConstraint || hasHardTime) {
        return injectTopic(
          {
            outcome: 'no_match',
            topPick: null,
            alsoPossible: [],
            totalRankedCount: 0,
            clue: raw,
            parsed: effectiveConstraintParsed,
            emptyKind: 'constrained_none',
            relatedGuess: null
          },
          effectiveConstraintParsed
        )
      }
    }

    // TopicLookup：约束邻域池中补充 topic 相关条目（并集 · 不删现有）。
    // 注意：用过滤后的 constraintPool 而非全量 items，避免 TopicLookup 绕过时间过滤。
    // D3-C：Gap 5 Topic 语义化——topicEmbedding 从 parsed.topic 透传；有则走 embedding 路径，无则走词法路径。
    if (effectiveConstraintParsed.topic && activeConstraintPool.length < items.length) {
      // 仅在约束邻域有实质过滤时调用 TopicLookup（全量池无需补充）。
      const topicDescriptor: TopicDescriptor = {
        displayName:
          effectiveConstraintParsed.topic.terms.length > 0
            ? effectiveConstraintParsed.topic.terms.join(' ')
            : '(weak topic)',
        tokens: effectiveConstraintParsed.topic.terms,
        ...(effectiveConstraintParsed.topic.embedding
          ? { embedding: effectiveConstraintParsed.topic.embedding }
          : {})
      }
      const topicResult = topicLookup(
        activeConstraintPool,
        topicDescriptor,
        effectiveConstraintParsed.topic.embedding
      )
      if (!topicResult.topicSkipped && topicResult.topicMatches.length > 0) {
        const merged = mergeTopicLookupWithKeywordMatches(constraintMatches, topicResult)
        const sorted = merged.sort((left, right) => {
          const tierLeft = left.deliveryOrderTier
          const tierRight = right.deliveryOrderTier
          if (tierLeft !== undefined && tierRight !== undefined && tierLeft !== tierRight) {
            return tierLeft - tierRight
          }
          if (right.score !== left.score) return right.score - left.score
          return right.item.updatedAt.localeCompare(left.item.updatedAt)
        })
        const collapsed = collapseRecallMatches(sorted, {
          limit: poolLimit + RECALL_COLLAPSE_BACKFILL_EXTRA
        })
        // 约束邻域交付仍过类型代选合格门（书签优先；无合格 → 诚实空）
        const topicDelivered = injectTopic(
          {
            ...buildRecallResult(
              raw,
              collapsed,
              buildConstraintDeliveryOptions(effectiveConstraintParsed, raw)
            ),
            parsed: effectiveConstraintParsed
          },
          effectiveConstraintParsed
        )
        return attachEvidenceToRecallResult(topicDelivered, {
          parsed: effectiveConstraintParsed,
          rawParsedBeforeReopen: parsed,
          nowMs,
          ...(constraintTimeSoftReopen ? { timeSoftReopen: true } : {})
        })
      }
    }
    // I5：有 deliveryOrderTier 时禁止 boost/stale 冲毁对冲类型分层序
    constraintMatches.sort((left, right) => {
      const tierLeft = left.deliveryOrderTier
      const tierRight = right.deliveryOrderTier
      if (tierLeft !== undefined && tierRight !== undefined && tierLeft !== tierRight) {
        return tierLeft - tierRight
      }
      if (right.score !== left.score) {
        return right.score - left.score
      }
      return right.item.updatedAt.localeCompare(left.item.updatedAt)
    })
    const collapsed = collapseRecallMatches(constraintMatches, {
      limit: poolLimit + RECALL_COLLAPSE_BACKFILL_EXTRA
    })
    const delivered = injectTopic(
      {
        ...buildRecallResult(
          raw,
          collapsed,
          buildConstraintDeliveryOptions(effectiveConstraintParsed, raw)
        ),
        parsed: effectiveConstraintParsed
      },
      effectiveConstraintParsed
    )
    return attachEvidenceToRecallResult(delivered, {
      parsed: effectiveConstraintParsed,
      rawParsedBeforeReopen: parsed,
      nowMs,
      ...(constraintTimeSoftReopen ? { timeSoftReopen: true } : {})
    })
  }

  const filterClue = buildFilterClueFromParsed(parsed)

  // Phase 4：Omnibox 档位忽略 noteMatches（纵深防御；主防线是 recallWithClue 的 !isOmniboxEntry 守卫）。
  const effectiveNoteMatches =
    options.behaviorProfile === 'omnibox' ? undefined : options.noteMatches

  const effectiveLinkStatus =
    options.behaviorProfile === 'omnibox' ? undefined : options.linkStatusByItemId

  const preDeliveryCorroboration = corroborationTermsFromParsed(parsed)
  let scored = filterKeywordMatchesBeforeCollapse(items, filterClue, {
    nowMs,
    ...(options.behaviorProfile ? { behaviorProfile: options.behaviorProfile } : {}),
    ...(effectiveNoteMatches ? { noteMatches: effectiveNoteMatches } : {}),
    ...(effectiveLinkStatus ? { linkStatusByItemId: effectiveLinkStatus } : {}),
    ...(preDeliveryCorroboration.bridgeTerms.length > 0
      ? { bridgeTerms: preDeliveryCorroboration.bridgeTerms }
      : {})
  }).map(match => applyParsedClueScoreBoosts(match, parsed, nowMs))
  const effectiveContentForGenericGate = effectiveContentTermsForRecall(parsed)
  if (shouldApplyGenericOnlyHitAgainstSpecificClue(filterClue, effectiveContentForGenericGate)) {
    scored = scored.filter(match => !isGenericOnlyHitAgainstSpecificClue(filterClue, match.item))
  }
  const preDeliveryDf = buildContentTermDocumentFrequency(
    items,
    preDeliveryCorroboration.contentTerms,
    preDeliveryCorroboration.bridgeTerms
  )
  const { matches, effectiveParsed, timeSoftReopen } =
    applyTimeFilterThenContentCorroborationWithSoftReopen(
      scored,
      parsed,
      nowMs,
      effectiveNoteMatches,
      preDeliveryDf
    )

  // soft 回退时用 softParsed 再叠一次时间软加分（窗内 +12）
  let rescored = timeSoftReopen
    ? matches.map(match => applyParsedClueScoreBoosts(match, effectiveParsed, nowMs))
    : matches

  // 类型硬门：属性词弱匹配不得跨类型凑数；空集 → 诚实 no_match；hedged 关硬门
  const typeAnchor = effectiveParsed.typeAnchor ?? parsed.typeAnchor
  const hardGateClue = effectiveParsed.raw || raw
  const applyHardGate = Boolean(
    typeAnchor && shouldApplyTypeHardGate(typeAnchor, hardGateClue, effectiveParsed)
  )
  const firmMediaTypes = firmMediaHardGateTypes(effectiveParsed, hardGateClue)
  rescored = filterMatchesByFirmTypeHardGate(rescored, effectiveParsed, hardGateClue)

  if ((applyHardGate || firmMediaTypes.length > 0) && rescored.length === 0) {
    return injectTopic(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: raw,
        parsed: effectiveParsed,
        emptyKind: 'constrained_none',
        relatedGuess: null
      },
      effectiveParsed
    )
  }

  rescored.sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score
    }
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })

  const deliveryCorroboration = corroborationTermsFromParsed(parsed)
  const deliveryObjectTypeOpts = withObjectTypeCorroborationOptions(
    parsed.objectTypes,
    memoryItemMatchesObjectType
  )
  const deliveryDf = buildContentTermDocumentFrequency(
    items,
    deliveryCorroboration.contentTerms,
    deliveryCorroboration.bridgeTerms
  )
  const collapsed = collapseRecallMatches(rescored, {
    limit: poolLimit + RECALL_COLLAPSE_BACKFILL_EXTRA,
    ...(effectiveNoteMatches ? { noteMatchTerms: retrievalContentTerms(parsed) } : {})
  })
  const result = buildRecallResult(raw, collapsed, {
    contentTerms: deliveryCorroboration.contentTerms,
    ...(deliveryCorroboration.bridgeTerms.length > 0
      ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
      : {}),
    ...(effectiveNoteMatches ? { noteMatches: effectiveNoteMatches } : {}),
    ...(deliveryObjectTypeOpts ?? {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(firmMediaTypes.length > 0 ? { firmMediaTypes } : {}),
    // J6 / 1-102-4：升维或 firm 媒体类型时即使去锚也须透传硬门判定器
    ...(applyHardGate ||
    firmMediaTypes.length > 0 ||
    parsed.dialogOperators?.includes('ascend_widen')
      ? { matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate }
      : {}),
    typeHardGateApplied: applyHardGate,
    ...(parsed.dialogOperators?.includes('ascend_widen') ? { ascendWiden: true } : {}),
    termDocumentFrequency: deliveryDf.termDocumentFrequency,
    corpusDocumentCount: deliveryDf.corpusDocumentCount,
    ...(parsed.noteHint === true ? { noteHint: true } : {})
  })
  const withTopic = injectTopic(result, parsed)
  const resultWithParsed = timeSoftReopen ? { ...withTopic, parsed: effectiveParsed } : withTopic
  return attachEvidenceToRecallResult(resultWithParsed, {
    parsed: effectiveParsed,
    rawParsedBeforeReopen: parsed,
    nowMs,
    timeSoftReopen
  })
}
