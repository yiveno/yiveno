/**
 * 规则解析：用户线索 → 结构化约束（纯规则，无 LLM / embedding）。
 *
 * **定位（ADR-021）：** 闭集槽位接地 + Omnibox 本机快跳 + 无模型/失败/断网时的降级垫片。
 * **不是**口语听懂主引擎，也不是离线主 NLU；主路径听懂见 `understandRecallClue` + LLM。
 */

import { applyRuleExcludeToContentTerms } from '@/core/recall/exclude-content-terms'
import {
  extractExcludeObjectTypes,
  reconcileObjectTypesWithExclude
} from '@/core/recall/exclude-object-types'
import {
  applyRulesHedgeCertainty,
  maskHedgeSurfaces,
  stripHedgeSurfacesFromContentTerms
} from '@/core/recall/hedged-soft-gate'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import {
  applyDialogOperators,
  clueHasAscendWidenOperator,
  maskDialogOperatorSurfaces,
  stripDialogOperatorSurfacesFromContentTerms
} from '@/core/recall/recall-dialog-operators'
import {
  clueHasObjectTypeFormUncertainty,
  dropMisleadingNoteContentTerm,
  shouldSuppressLexiconTimeBindingForStatusFraming
} from '@/core/recall/understand/ground-llm-parse-slots'
import {
  isYearScaleTimeSurfaceBlockedBySeason,
  RECALL_BEHAVIOR_LEXICON,
  RECALL_CHINESE_CONTENT_FRAMING_PREFIXES,
  RECALL_CLUE_FILLER_SURFACES,
  RECALL_NOTE_HINT_LEXICON,
  RECALL_OBJECT_TYPE_LEXICON,
  RECALL_RULES_CONTENT_RESIDUAL_NOISE,
  RECALL_STATUS_EMOTION_SURFACES,
  RECALL_TIME_LEXICON,
  salvageEmotionFitPhrasesFromClue,
  type RecallLexiconEntry,
  type RecallRelativeTimeLabel
} from '@/core/recall/parse-recall-clue-lexicon'

/** 对象类型词面（供 peel 盖掉，与规则路径 lexicon 占位同口径）。 */
const RECALL_OBJECT_TYPE_SURFACES: string[] = RECALL_OBJECT_TYPE_LEXICON.map(entry => entry.surface)
import {
  ParsedRecallClueSchema,
  type ParsedRecallClue,
  type RecallBehaviorHint,
  type RecallClueConfidence,
  type RecallObjectType,
  type RecallTimeConfidence,
  type RecallTimeField,
  type RecallTimeRange
} from '@/core/recall/parse-recall-clue-types'

const DAY_MS = 24 * 60 * 60 * 1000

/** 解析可选时钟（单测固定 now，避免日期漂移）。 */
export interface ParseRecallClueOptions {
  nowMs?: number
  /** IANA 时区；缺省 = 运行时本地时区（取不到再 UTC）。 */
  timeZone?: string
}

/** 相对时间日界选项（T2）。 */
export interface ResolveRelativeTimeRangeOptions {
  /** IANA 时区；缺省 = 运行时本地；再缺省 UTC。 */
  timeZone?: string
}

type MatchedSpan = {
  start: number
  end: number
}

/** 解析日界时区：显式 → 运行时本地 → UTC。 */
export function resolveRecallDayBoundaryTimeZone(timeZone?: string): string {
  if (timeZone && timeZone.trim()) {
    return timeZone.trim()
  }
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (resolved && resolved.trim()) {
      return resolved
    }
  } catch {
    // ignore
  }
  return 'UTC'
}

/**
 * 指定时区当日 00:00:00 的 UTC 瞬时（T2 本地日界）。
 * 用 formatToParts 迭代收敛，覆盖跨时区 / 夏令时边界。
 */
export function startOfZonedDay(ms: number, timeZone?: string): number {
  const tz = resolveRecallDayBoundaryTimeZone(timeZone)
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  })
  const partsOf = (instant: number) => {
    const parts = dtf.formatToParts(new Date(instant))
    const read = (type: Intl.DateTimeFormatPartTypes): number =>
      Number(parts.find(part => part.type === type)?.value ?? NaN)
    return {
      year: read('year'),
      month: read('month'),
      day: read('day'),
      hour: read('hour'),
      minute: read('minute'),
      second: read('second')
    }
  }
  const target = partsOf(ms)
  // 初值：按目标 Y-M-D 的 UTC 午夜估；再按区偏移收敛
  let guess = Date.UTC(target.year, target.month - 1, target.day, 0, 0, 0)
  for (let i = 0; i < 4; i++) {
    const seen = partsOf(guess)
    const seenAsUtc = Date.UTC(
      seen.year,
      seen.month - 1,
      seen.day,
      seen.hour,
      seen.minute,
      seen.second
    )
    const wantAsUtc = Date.UTC(target.year, target.month - 1, target.day, 0, 0, 0)
    const delta = seenAsUtc - wantAsUtc
    if (delta === 0) {
      break
    }
    guess -= delta
  }
  return guess
}

function toIso(ms: number): string {
  return new Date(ms).toISOString()
}

/**
 * 将相对时间标签换成日界闭区间（绝对 from/to ISO）。
 * T2：默认用户本地时区日界；可注入 timeZone。只许首次解析调用（T1）。
 */
export function resolveRelativeTimeRange(
  label: RecallRelativeTimeLabel,
  nowMs: number,
  options: ResolveRelativeTimeRangeOptions = {}
): RecallTimeRange {
  const todayStart = startOfZonedDay(nowMs, options.timeZone)

  switch (label) {
    case 'today':
      return {
        from: toIso(todayStart),
        to: toIso(todayStart + DAY_MS - 1),
        label
      }
    case 'yesterday':
      return {
        from: toIso(todayStart - DAY_MS),
        to: toIso(todayStart - 1),
        label
      }
    case 'day_before_yesterday':
      return {
        from: toIso(todayStart - 2 * DAY_MS),
        to: toIso(todayStart - DAY_MS - 1),
        label
      }
    case 'last_week':
      return {
        from: toIso(todayStart - 7 * DAY_MS),
        to: toIso(todayStart - 1),
        label
      }
    case 'recent':
      return {
        from: toIso(todayStart - 7 * DAY_MS),
        to: toIso(nowMs),
        label
      }
    case 'a_while_ago':
      // 约数周：排除近 3 天，上界约 30 天
      return {
        from: toIso(todayStart - 30 * DAY_MS),
        to: toIso(todayStart - 3 * DAY_MS - 1),
        label
      }
    case 'last_month':
      // 大约一个月前：偏宽窗，避免硬过滤误杀（约 2–6 周）
      return {
        from: toIso(todayStart - 60 * DAY_MS),
        to: toIso(todayStart - 14 * DAY_MS - 1),
        label
      }
    case 'few_months_ago':
      // 几个月前：偏宽窗（约 1.5–6 个月），服务 a few months back 等口语
      return {
        from: toIso(todayStart - 180 * DAY_MS),
        to: toIso(todayStart - 45 * DAY_MS - 1),
        label
      }
    case 'long_ago':
      return {
        from: toIso(todayStart - 365 * DAY_MS),
        to: toIso(todayStart - 30 * DAY_MS - 1),
        label
      }
  }
}

/**
 * 相对时间 label → 硬筛/软排置信（ADR-011 · 确定性闭集）。
 * 日历级 = high；糊远距/模糊近因 = low。
 */
export function timeConfidenceForRelativeLabel(
  label: RecallRelativeTimeLabel | string
): RecallTimeConfidence {
  switch (label) {
    case 'today':
    case 'yesterday':
    case 'day_before_yesterday':
    case 'last_week':
    case 'last_month':
      return 'high'
    case 'recent':
    case 'a_while_ago':
    case 'few_months_ago':
    case 'long_ago':
      return 'low'
    default:
      // 未知 label 保守走软排，避免误硬空
      return 'low'
  }
}

/**
 * 时间约束字段归属（动词明示优先；听过/看过/读过 → saved 行为侧）。
 * 年尺度裸时间 / 裸「那篇」→ ambiguous（不硬门、不静默映射 saved）。
 * 日历级（昨天/上周…）无动词时默认 saved，保留 ADR-011 硬筛。
 */
export function resolveRecallTimeField(clue: string): RecallTimeField {
  const normalized = normalizeRecallText(clue)
  if (!normalized) {
    return 'ambiguous'
  }
  // 发表/发布优先于泛「看过」
  if (
    /发表|发布|刊登|出版/.test(normalized) ||
    /\bpublished\b|\bpublication\b|\breleased\b/.test(normalized)
  ) {
    return 'published'
  }
  if (/划重点|批注|我划的|划的重点|\bhighlight(?:ed|s)?\b/.test(normalized)) {
    return 'highlighted'
  }
  // 保存 / 行为侧（听过/看过/读过 → saved）
  if (
    /存的|保存|收藏|听过|看过|读过|听的|看的|读的|刚存|刚收/.test(normalized) ||
    /\bsaved\b|\bstored\b|\bbookmarked\b|\bwatched\b|\blistened\b|\bread\b/.test(normalized)
  ) {
    return 'saved'
  }
  // 年尺度 / 远距裸时间，或仅指示「那篇」无行为动词 → ambiguous
  if (
    /去年|前年|很久以前|long ago|a long time ago|few months|几个月前|前几个月/.test(normalized) ||
    /(?:^|[，,\s])(?:那篇|这篇)(?:$|[，,\s])/.test(normalized)
  ) {
    return 'ambiguous'
  }
  // 日历级无动词：默认保存侧（ADR-011 硬筛可继续）
  return 'saved'
}

/**
 * 字段层是否允许时间硬筛。
 * - undefined：兼容旧路径（无 field 标记不拦截硬筛）
 * - published/highlighted 无可靠存储 → 永不硬筛
 * - ambiguous 不硬门
 * - saved → 允许硬筛
 */
export function timeFieldAllowsHardFilter(field: RecallTimeField | undefined): boolean {
  if (field === undefined) {
    return true
  }
  if (field === 'ambiguous' || field === 'published' || field === 'highlighted') {
    return false
  }
  return field === 'saved'
}

function sortLexiconBySurfaceLengthDesc<T extends string>(
  entries: RecallLexiconEntry<T>[]
): RecallLexiconEntry<T>[] {
  return [...entries].sort((left, right) => right.surface.length - left.surface.length)
}

function isAsciiWordChar(char: string | undefined): boolean {
  return Boolean(char && /[a-z0-9]/.test(char))
}

/** ASCII 词典命中须近似词边界，避免 bookmark 吞掉 bookmarked。 */
function canMatchLexiconAt(text: string, index: number, needle: string): boolean {
  const isAsciiNeedle = /^[a-z0-9 ]+$/.test(needle)
  if (!isAsciiNeedle) {
    return true
  }

  const before = index > 0 ? text[index - 1] : undefined
  const after = index + needle.length < text.length ? text[index + needle.length] : undefined
  return !isAsciiWordChar(before) && !isAsciiWordChar(after)
}

/**
 * 在 haystack 中找所有不重叠的词典命中（更长 surface 优先）。
 * haystack 应为已 normalize 的小写文本；occupied 可跨词典共享。
 */
function collectLexiconHits<T extends string>(
  haystack: string,
  lexicon: RecallLexiconEntry<T>[],
  occupied: boolean[]
): { values: T[]; spans: MatchedSpan[] } {
  const values: T[] = []
  const spans: MatchedSpan[] = []
  const ordered = sortLexiconBySurfaceLengthDesc(lexicon)

  for (const entry of ordered) {
    const needle = normalizeRecallText(entry.surface)
    if (!needle) {
      continue
    }

    let fromIndex = 0
    while (fromIndex < haystack.length) {
      const index = haystack.indexOf(needle, fromIndex)
      if (index < 0) {
        break
      }
      const end = index + needle.length
      const overlaps = occupied.slice(index, end).some(Boolean)
      if (!overlaps && canMatchLexiconAt(haystack, index, needle)) {
        for (let i = index; i < end; i += 1) {
          occupied[i] = true
        }
        if (!values.includes(entry.value)) {
          values.push(entry.value)
        }
        spans.push({ start: index, end })
      }
      fromIndex = index + 1
    }
  }

  return { values, spans }
}

/** 用空格盖住已消费区间，便于抽 contentTerms。 */
function maskSpans(text: string, spans: MatchedSpan[]): string {
  if (spans.length === 0) {
    return text
  }
  const chars = [...text]
  for (const span of spans) {
    for (let i = span.start; i < span.end && i < chars.length; i += 1) {
      chars[i] = ' '
    }
  }
  return chars.join('')
}

/**
 * 按 surface 列表把命中区间盖成空格（更长优先；ASCII 近似词边界）。
 * filler / 状态情绪闭集共用，避免两套扫描分叉。
 */
function maskSurfaceList(text: string, surfaces: readonly string[]): string {
  let masked = text
  const ordered = [...surfaces].sort((a, b) => b.length - a.length)
  for (const surface of ordered) {
    const needle = normalizeRecallText(surface)
    if (!needle) {
      continue
    }
    let next = ''
    let cursor = 0
    while (cursor < masked.length) {
      const index = masked.indexOf(needle, cursor)
      if (index < 0) {
        next += masked.slice(cursor)
        break
      }
      if (!canMatchLexiconAt(masked, index, needle)) {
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
  return masked
}

function maskFillerSurfaces(text: string): string {
  return maskSurfaceList(text, RECALL_CLUE_FILLER_SURFACES)
}

/** 状态/情绪词盖掉，避免进 contentTerms 硬佐证（规则降级垫片）。 */
function maskStatusEmotionSurfaces(text: string): string {
  return maskSurfaceList(text, RECALL_STATUS_EMOTION_SURFACES)
}

/**
 * 对象类型词面盖掉（视频/电影/video…），与规则路径 lexicon 占位同口径。
 * LLM 常把整句（含类型词）塞进单一 contentTerm；不盖则粘成「数学的视频」「漫威电影」，
 * 佐证要求整块 ⊆ 标题 → 标题只含主题词时整类空。
 * 整段恰为单一类型词面时不盖：objectTypes 校验丢弃后 contentTerms 可能只剩 `poem` 等，须保留。
 */
function maskObjectTypeSurfaces(text: string): string {
  const folded = normalizeRecallText(text).trim()
  if (
    folded.length > 0 &&
    RECALL_OBJECT_TYPE_SURFACES.some(surface => normalizeRecallText(surface) === folded)
  ) {
    return text
  }
  return maskSurfaceList(text, RECALL_OBJECT_TYPE_SURFACES)
}

/**
 * 剥类型词面 / filler / 状态情绪后抽 contentTerms（再框前缀 + 整词剔残噪声）。
 * 供 LLM 落地：模型把纯中文 how-to / 视频泛找整句塞进单一 contentTerm 时，与规则路径同口径切开。
 */
export function extractContentTermsAfterCluePeel(text: string): string[] {
  const normalized = normalizeRecallText(text)
  if (!normalized.trim()) {
    return []
  }
  // 顺序对齐规则路径：类型 → filler → 算子 → 状态 → 抽词 + 框前缀
  return normalizeRulesContentTerms(
    stripDialogOperatorSurfacesFromContentTerms(
      extractContentTerms(
        maskStatusEmotionSurfaces(
          maskDialogOperatorSurfaces(maskFillerSurfaces(maskObjectTypeSurfaces(normalized)))
        )
      ),
      { stripAscendFragments: clueHasAscendWidenOperator(text) }
    )
  )
}

const RULES_CONTENT_RESIDUAL_NOISE = new Set(
  RECALL_RULES_CONTENT_RESIDUAL_NOISE.map(term => normalizeRecallText(term)).filter(Boolean)
)

const CHINESE_CONTENT_FRAMING_PREFIXES = [...RECALL_CHINESE_CONTENT_FRAMING_PREFIXES].sort(
  (left, right) => right.length - left.length
)

/**
 * 剥中文「主题+会+谓词残块」粘合（晨昏线会移动 → 晨昏线）。
 * 仅当右侧整段 ∈ 残噪声闭集时才剥，避免误伤「机会成本」等。
 */
export function peelChinesePredicateGlue(term: string): string {
  const current = normalizeRecallText(term)
  if (!current || !/[\u3400-\u9fff]/.test(current)) {
    return current
  }
  const match = /^(.+)会(.+)$/u.exec(current)
  if (!match) {
    return current
  }
  const head = match[1] ?? ''
  const tail = match[2] ?? ''
  if (!head || !tail || !RULES_CONTENT_RESIDUAL_NOISE.has(normalizeRecallText(tail))) {
    return current
  }
  return head
}

/**
 * 剥中文内容词上的观看/讲解框前缀与尾「的」。
 * 单字「讲」仅当剥后剩余 ≥2 字（防「讲座」→「座」）。
 */
export function peelChineseContentTermFraming(term: string): string {
  let current = normalizeRecallText(term)
  if (!current || !/[\u3400-\u9fff]/.test(current)) {
    return current
  }
  let changed = true
  while (changed) {
    changed = false
    for (const prefix of CHINESE_CONTENT_FRAMING_PREFIXES) {
      if (!current.startsWith(prefix) || current.length <= prefix.length) {
        continue
      }
      const rest = current.slice(prefix.length)
      // 单字「讲」/「找」：剩余须 ≥2，避免剖短实体（讲座）
      if (prefix.length === 1 && rest.length < 2) {
        continue
      }
      current = rest
      changed = true
      break
    }
  }
  while (current.endsWith('的') && current.length > 1) {
    current = current.slice(0, -1)
  }
  return peelChinesePredicateGlue(current)
}

/** 框前缀剥离 + 整词剔残噪声；规则与 LLM peel 同口径。 */
function normalizeRulesContentTerms(terms: string[]): string[] {
  const peeled: string[] = []
  const seen = new Set<string>()
  for (const term of terms) {
    const next = peelChineseContentTermFraming(term)
    if (!next || seen.has(next)) {
      continue
    }
    seen.add(next)
    peeled.push(next)
  }
  return stripRulesContentResidualNoise(peeled)
}

/** 整词剔除规则路径残片（找/现在/need…）；不子串，保实体块。 */
function stripRulesContentResidualNoise(terms: string[]): string[] {
  return terms.filter(term => {
    const folded = normalizeRecallText(term)
    return Boolean(folded) && !RULES_CONTENT_RESIDUAL_NOISE.has(folded)
  })
}

/**
 * Latin 字母与 CJK 边界插入空格，便于切分「APA格式」→ apa + 格式。
 * 数字与 CJK 不切（保「2024年3月」整块）；不碰 C++ / C# / R&D / react-native / v2.0。
 * 「b站」会被切成 b + 站，由 {@link preservePlatformChannelTerms} 按渠道表面保回。
 */
function insertLatinDigitCjkBoundarySeparators(text: string): string {
  return text
    .replace(/([A-Za-z])([\u3400-\u9fff])/gu, '$1 $2')
    .replace(/([\u3400-\u9fff])([A-Za-z])/gu, '$1 $2')
}

/**
 * 从残留文本抽出内容词：拉丁词 + 连续汉字块（长度 ≥ 1）。
 * 不做 ngram，避免把「李白」拆成噪声。
 */
export function extractContentTerms(residue: string): string[] {
  const normalized = insertLatinDigitCjkBoundarySeparators(normalizeRecallText(residue))
  if (!normalized.trim()) {
    return []
  }

  const terms: string[] = []
  const seen = new Set<string>()
  // 延续类含 +#&：保留 C++ / C# / R&D 等词面；首字符仍须字母或数字（#tag → tag）
  const pattern = /[\p{L}\p{N}][\p{L}\p{N}._/+#&-]*/gu
  let match: RegExpExecArray | null
  while ((match = pattern.exec(normalized)) !== null) {
    const token = match[0]
    if (!token || seen.has(token)) {
      continue
    }
    seen.add(token)
    terms.push(token)
  }
  return terms
}

function countSignalCategories(input: {
  hasTime: boolean
  hasObject: boolean
  hasBehavior: boolean
  hasNote: boolean
  hasContent: boolean
}): number {
  return [
    input.hasTime,
    input.hasObject,
    input.hasBehavior,
    input.hasNote,
    input.hasContent
  ].filter(Boolean).length
}

/** 按信号类别数计算置信度（规则与 LLM 后处理共用）。 */
export function resolveRecallClueConfidence(input: {
  hasTime: boolean
  hasObject: boolean
  hasBehavior: boolean
  hasNote: boolean
  hasContent: boolean
}): RecallClueConfidence {
  const { hasTime, hasObject, hasNote, hasContent } = input
  if (
    (hasTime && hasObject && hasContent) ||
    (hasNote && hasContent) ||
    (hasTime && hasContent && hasNote)
  ) {
    return 'high'
  }
  if (countSignalCategories(input) >= 2) {
    return 'medium'
  }
  return 'low'
}

/**
 * 规则路径解析口语线索为结构化约束。
 * 不产 `bridgeTerms`（跨语言桥接仅 LLM 路径；规则降级行为不变）。
 */
export function parseRecallClue(
  clue: string,
  options: ParseRecallClueOptions = {}
): ParsedRecallClue {
  const raw = clue.trim()
  if (!raw) {
    return ParsedRecallClueSchema.parse({
      raw: '',
      contentTerms: [],
      confidence: 'low'
    })
  }

  const nowMs = options.nowMs ?? Date.now()
  const timeZone = options.timeZone
  const normalized = normalizeRecallText(raw)

  // 各类词典共用占用表，按 surface 长度优先，避免交叉重叠误吞
  const occupied = new Array<boolean>(normalized.length).fill(false)
  const timeLexicon = RECALL_TIME_LEXICON.filter(
    entry => !isYearScaleTimeSurfaceBlockedBySeason(entry.surface, normalized)
  )
  const timeHits = collectLexiconHits(normalized, timeLexicon, occupied)
  const objectHits = collectLexiconHits(normalized, RECALL_OBJECT_TYPE_LEXICON, occupied)
  const behaviorHits = collectLexiconHits(normalized, RECALL_BEHAVIOR_LEXICON, occupied)
  const noteHits = collectLexiconHits(normalized, RECALL_NOTE_HINT_LEXICON, occupied)

  const allSpans = [
    ...timeHits.spans,
    ...objectHits.spans,
    ...behaviorHits.spans,
    ...noteHits.spans
  ]

  // filler → 算子/话语 → 对冲 → 状态/情绪：抽 contentTerms 前盖掉，避免算子残片误触佐证
  const residue = maskStatusEmotionSurfaces(
    maskHedgeSurfaces(
      maskDialogOperatorSurfaces(maskFillerSurfaces(maskSpans(normalized, allSpans)))
    )
  )
  const rawContentTerms = normalizeRulesContentTerms(
    stripDialogOperatorSurfacesFromContentTerms(
      stripHedgeSurfacesFromContentTerms(extractContentTerms(residue)),
      { stripAscendFragments: clueHasAscendWidenOperator(raw) }
    )
  )

  const timeLabel = timeHits.values[0]
  let objectTypes = objectHits.values as RecallObjectType[]
  let behaviorHints = behaviorHits.values as RecallBehaviorHint[]
  const noteHint = noteHits.values.length > 0 ? true : undefined

  // page：资产 kind（网页/页面）保留；英文弱 page/site/link 只剥词不进硬门
  objectTypes = dropWeakPageObjectType(normalized, objectTypes)
  // 「just bookmarked」整句先被行为词典占满时，仍补上 bookmark 类型意图
  objectTypes = reinforceBookmarkObjectType(normalized, objectTypes)
  // 「缓解心情的歌」等：量词/的+歌 作类型锚（词典已登记；再兜底一次）
  objectTypes = reinforceSongObjectType(normalized, objectTypes)
  // code docs / 代码文档：code 优先，摘掉伴随的 article（禁 docs→article 抢锚）
  if (objectTypes.includes('code') && objectTypes.includes('article')) {
    objectTypes = objectTypes.filter(type => type !== 'article')
  }
  // 「recently collected」若时间词先占 recently，仍补 recently_saved
  behaviorHints = reinforceRecentlySavedBehavior(normalized, behaviorHints)

  // 形式不确定套话：与 LLM grounding 同规，不堆叠 objectTypes / typeAnchor
  if (clueHasObjectTypeFormUncertainty(raw)) {
    objectTypes = []
  }

  // 否定+类型表面 → excludeObjectTypes；与正向冲突时排除优先并摘除锚
  const excludeObjectTypesRaw = extractExcludeObjectTypes(normalized)
  const headObjectType = objectTypes[0]
  const reconciledObjectTypes = reconcileObjectTypesWithExclude({
    objectTypes,
    excludeObjectTypes: excludeObjectTypesRaw,
    ...(headObjectType ? { typeAnchor: headObjectType } : {})
  })
  objectTypes = reconciledObjectTypes.objectTypes
  const excludeObjectTypes = reconciledObjectTypes.excludeObjectTypes

  // 明确排除跨度 → excludeContentTerms；否则仅剥孤立否定标记，不猜排除范围
  const { contentTerms: excludedTerms, excludeContentTerms } = applyRuleExcludeToContentTerms(
    normalized,
    rawContentTerms
  )
  // 排除侧也可能沾状态词残片；正词再走框前缀 + 残噪声
  let contentTerms = normalizeRulesContentTerms(excludedTerms)
  // 曲目复合表面已消费为 song：从规则 contentTerms 剥离（与 ground strip 同口径）
  if (clueImpliesSongObjectType(normalized)) {
    const compounds = new Set(songObjectTypeCompoundSurfacesInClue(normalized))
    if (compounds.size > 0) {
      contentTerms = contentTerms.filter(term => !compounds.has(normalizeRecallText(term)))
    }
  }
  contentTerms = dropMisleadingNoteContentTerm(normalized, contentTerms)

  let timeLabelForSuppress = timeLabel
  if (
    timeLabelForSuppress &&
    shouldSuppressLexiconTimeBindingForStatusFraming(raw, timeLabelForSuppress)
  ) {
    timeLabelForSuppress = undefined
  }
  const timeField = timeLabelForSuppress ? resolveRecallTimeField(raw) : undefined
  const baseTimeRange = timeLabelForSuppress
    ? resolveRelativeTimeRange(timeLabelForSuppress, nowMs, {
        ...(timeZone ? { timeZone } : {})
      })
    : undefined
  const effectiveTimeRange =
    baseTimeRange && timeField ? { ...baseTimeRange, field: timeField } : baseTimeRange
  // published/highlighted/ambiguous：降软，禁止静默按保存时间硬筛
  const labelConfidence = timeLabelForSuppress
    ? timeConfidenceForRelativeLabel(timeLabelForSuppress)
    : undefined
  const effectiveTimeConfidence =
    timeField && !timeFieldAllowsHardFilter(timeField) ? 'low' : labelConfidence

  const hasTime = Boolean(effectiveTimeRange)
  const hasObject = objectTypes.length > 0
  const hasBehavior = behaviorHints.length > 0
  const hasNote = noteHint === true
  const hasContent = contentTerms.length > 0
  const typeAnchor = reconciledObjectTypes.typeAnchor
  const fitContext = contentTerms.length === 0 ? salvageEmotionFitPhrasesFromClue(raw) : []

  const parsed: ParsedRecallClue = {
    raw,
    contentTerms,
    confidence: resolveRecallClueConfidence({
      hasTime,
      hasObject,
      hasBehavior,
      hasNote,
      hasContent
    }),
    ...(effectiveTimeRange ? { timeRange: effectiveTimeRange } : {}),
    ...(effectiveTimeConfidence ? { timeConfidence: effectiveTimeConfidence } : {}),
    ...(hasObject ? { objectTypes } : {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(hasBehavior ? { behaviorHints } : {}),
    ...(noteHint ? { noteHint } : {}),
    ...(excludeContentTerms.length > 0 ? { excludeContentTerms } : {}),
    ...(excludeObjectTypes.length > 0 ? { excludeObjectTypes } : {}),
    ...(fitContext.length > 0 ? { fitContext } : {})
  }

  // 对冲词面 → certainty hedge；再落对话算子（升维/坚定/对冲类型替代残片剥离）
  return applyDialogOperators(
    raw,
    applyRulesHedgeCertainty(raw, ParsedRecallClueSchema.parse(parsed)),
    null
  )
}

/** 线索明示 bookmark(s)/bookmarked 时补上 objectType（行为长句可能先占满 span）。 */
export function reinforceBookmarkObjectType(
  normalizedClue: string,
  objectTypes: RecallObjectType[]
): RecallObjectType[] {
  if (objectTypes.includes('bookmark')) {
    return objectTypes
  }
  if (/\bbookmarks?\b/.test(normalizedClue) || /\bbookmarked\b/.test(normalizedClue)) {
    return [...objectTypes, 'bookmark']
  }
  return objectTypes
}

/**
 * 曲目复合表面（已消费为 song typeAnchor，不得残留 contentTerms）。
 * 与 {@link clueImpliesSongObjectType} 同口径；非开放同义词典。
 */
export const SONG_OBJECT_TYPE_COMPOUND_SURFACES = [
  '情歌',
  '老歌',
  '新歌',
  '民歌',
  '儿歌',
  '金曲',
  '单曲'
] as const

/** 线索中已出现的曲目复合表面（归一化后子串命中）。 */
export function songObjectTypeCompoundSurfacesInClue(normalizedClue: string): string[] {
  const out: string[] = []
  for (const surface of SONG_OBJECT_TYPE_COMPOUND_SURFACES) {
    const needle = normalizeRecallText(surface)
    if (needle && normalizedClue.includes(needle)) {
      out.push(needle)
    }
  }
  return out
}

/**
 * 线索是否隐含 song 类型（量词跨修饰 / 曲目复合词）。
 * 排除诗歌/歌手/歌剧/歌颂，以及显式载体词文章/笔记/摘录。
 */
export function clueImpliesSongObjectType(normalizedClue: string): boolean {
  if (/(?:文章|笔记|摘录)/.test(normalizedClue)) {
    return false
  }
  if (/(?:诗歌|歌手|歌剧|歌颂)/.test(normalizedClue)) {
    return false
  }
  // 曲目复合：情歌/老歌/新歌/民歌/儿歌/金曲/单曲
  if (songObjectTypeCompoundSurfacesInClue(normalizedClue).length > 0) {
    return true
  }
  // 量词或「找首」跨修饰语到「歌」；后接颂/剧/手/功/咏 不是歌曲
  if (/(?:找)?一?[首个].{0,16}歌(?![颂剧手功咏])/.test(normalizedClue)) {
    return true
  }
  if (/的歌(?![颂剧手功咏])/.test(normalizedClue)) {
    return true
  }
  return false
}

/**
 * 中文「…的歌 / 一首歌 / 情歌」等作 song 类型锚。
 * 禁止裸「歌」：避免歌颂/歌剧/歌手误钉。
 */
export function reinforceSongObjectType(
  normalizedClue: string,
  objectTypes: RecallObjectType[]
): RecallObjectType[] {
  if (objectTypes.includes('song')) {
    return objectTypes
  }
  if (clueImpliesSongObjectType(normalizedClue)) {
    return [...objectTypes, 'song']
  }
  return objectTypes
}

/** 始终够强的 page 表面（网站/website…）。 */
const STRONG_PAGE_SURFACES = ['网站', 'website', 'webpage', 'web page'] as const

/**
 * 网页/页面：须搭配资产 framing 才撑 objectTypes（I3 type-only）；
 * 否则「前端页面性能」「网页里的内容」会误钉 page。
 */
const KIND_PAGE_SURFACES = ['网页', '页面'] as const
const PAGE_ASSET_FRAMING_SURFACES = [
  '我存的',
  '我存过',
  '存过的',
  '存的',
  '存过',
  '收藏的',
  '收藏过',
  '书签',
  'saved',
  'bookmarked',
  'collected',
  'pages i saved',
  'webpages i',
  'webpage i'
] as const

/** 线索是否具备 page 资产 kind 证据（供 dropWeak / grounding 共用）。 */
export function hasAssetPageObjectTypeEvidence(normalizedClue: string): boolean {
  if (
    STRONG_PAGE_SURFACES.some(surface => {
      const needle = normalizeRecallText(surface)
      return Boolean(needle) && normalizedClue.includes(needle)
    })
  ) {
    return true
  }
  const hasKind = KIND_PAGE_SURFACES.some(surface => {
    const needle = normalizeRecallText(surface)
    return Boolean(needle) && normalizedClue.includes(needle)
  })
  if (!hasKind) {
    return false
  }
  return PAGE_ASSET_FRAMING_SURFACES.some(surface => {
    const needle = normalizeRecallText(surface)
    return Boolean(needle) && normalizedClue.includes(needle)
  })
}

/**
 * 弱 page 表面不撑 typeAnchor / objectTypes；
 * 网站/website 或「存的网页」类资产 framing 保留。
 */
export function dropWeakPageObjectType(
  normalizedClue: string,
  objectTypes: RecallObjectType[]
): RecallObjectType[] {
  if (!objectTypes.includes('page')) {
    return objectTypes
  }
  if (hasAssetPageObjectTypeEvidence(normalizedClue)) {
    return objectTypes
  }
  return objectTypes.filter(type => type !== 'page')
}

/**
 * 近期副词 × 保存动词（组合生成，不再逐条枚举副词+动词；须相邻，避免 just 作填充词时误触发）。
 * 两个表各自是小闭类，组合数 = 5 × 6，新副词/动词只加一个词，不加 N 条组合。
 */
const RECENTLY_SAVED_PATTERN =
  /\b(recently|just|newly|freshly|lately)\s+(saved|stored|collected|bookmarked|archived|kept)\b/

/** 时间词先占 recently 时，仍识别 collected/just saved 等为 recently_saved。 */
export function reinforceRecentlySavedBehavior(
  normalizedClue: string,
  behaviorHints: RecallBehaviorHint[]
): RecallBehaviorHint[] {
  if (behaviorHints.includes('recently_saved')) {
    return behaviorHints
  }
  if (
    RECENTLY_SAVED_PATTERN.test(normalizedClue) ||
    (/\bcollected\b/.test(normalizedClue) && /\bbookmarks?\b/.test(normalizedClue))
  ) {
    return [...behaviorHints, 'recently_saved']
  }
  return behaviorHints
}
