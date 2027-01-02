import {
  clueExcludesObjectType,
  extractExcludeObjectTypes
} from '@/core/recall/exclude-object-types'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import {
  clueImpliesSongObjectType,
  songObjectTypeCompoundSurfacesInClue
} from '@/core/recall/parse-recall-clue'
import {
  isChineseYearSeasonCompound,
  isYearScaleTimeSurfaceBlockedBySeason,
  RECALL_BEHAVIOR_LEXICON,
  RECALL_OBJECT_TYPE_LEXICON,
  RECALL_TIME_LEXICON,
  salvageEmotionFitPhrasesFromClue,
  type RecallRelativeTimeLabel
} from '@/core/recall/parse-recall-clue-lexicon'
import type { RecallBehaviorHint, RecallObjectType } from '@/core/recall/parse-recall-clue-types'

/**
 * 槽位门禁只认 `parse-recall-clue-lexicon` 闭集 surface（产品语言 → 枚举）。
 * **禁止**再维护第二套 LLM 影子别名表（2026-10-30 已并入主词典）。
 */

function isAsciiWordChar(char: string | undefined): boolean {
  return Boolean(char && /[a-z0-9]/.test(char))
}

/** ASCII surface 须词边界，避免 bookmark⊂bookmarked。 */
function clueHasSurface(normalizedClue: string, surface: string): boolean {
  const needle = normalizeRecallText(surface)
  if (!needle) {
    return false
  }
  const isAsciiNeedle = /^[a-z0-9 ]+$/.test(needle)
  if (!isAsciiNeedle) {
    return normalizedClue.includes(needle)
  }

  let fromIndex = 0
  while (fromIndex < normalizedClue.length) {
    const index = normalizedClue.indexOf(needle, fromIndex)
    if (index < 0) {
      return false
    }
    const before = index > 0 ? normalizedClue[index - 1] : undefined
    const after =
      index + needle.length < normalizedClue.length
        ? normalizedClue[index + needle.length]
        : undefined
    if (!isAsciiWordChar(before) && !isAsciiWordChar(after)) {
      return true
    }
    fromIndex = index + 1
  }
  return false
}

/** 保留有词面支撑的行为；线索命中词典时即使模型漏提也补上。 */
export function groundBehaviorHints(
  clue: string,
  hints: RecallBehaviorHint[] | undefined
): RecallBehaviorHint[] | undefined {
  const normalized = normalizeRecallText(clue)
  const kept = new Set<RecallBehaviorHint>()

  for (const hint of hints ?? []) {
    const lexiconHit = RECALL_BEHAVIOR_LEXICON.some(
      entry => entry.value === hint && clueHasSurface(normalized, entry.surface)
    )
    if (lexiconHit) {
      kept.add(hint)
    }
  }

  // 规则词典词面命中也补上（模型漏提 recently_saved / half_read 时）
  for (const entry of RECALL_BEHAVIOR_LEXICON) {
    if (clueHasSurface(normalized, entry.surface)) {
      kept.add(entry.value)
    }
  }

  return kept.size > 0 ? [...kept] : undefined
}

/** 货币单位（闭类）+ bank（bank note 固定词）。 */
const CURRENCY_NOTE_PRECEDING_WORDS = [
  'pound',
  'pounds',
  'dollar',
  'dollars',
  'euro',
  'euros',
  'yen',
  'yuan',
  'franc',
  'francs',
  'rupee',
  'rupees',
  'won',
  'peso',
  'pesos',
  'bank' // bank note（纸币）固定词
] as const

/** 货币名词里的 note（如 five pound note / dollar note）不是检索词，避免误命中 NotebookLM。 */
export function dropMisleadingNoteContentTerm(normalizedClue: string, terms: string[]): string[] {
  if (!terms.includes('note')) {
    return terms
  }
  const tokens = normalizedClue.split(/[^a-z0-9]+/)
  const noteIndex = tokens.indexOf('note')
  if (noteIndex > 0) {
    const prev = tokens[noteIndex - 1]
    if (
      typeof prev === 'string' &&
      ((CURRENCY_NOTE_PRECEDING_WORDS as readonly string[]).includes(prev) || /^\d+$/.test(prev))
    ) {
      return terms.filter(term => term !== 'note')
    }
  }
  return terms
}

/** 线索中的四位公历年份 token（1900–2099），作内容词而非「我何时保存」。 */
function extractCalendarYearTokens(normalizedClue: string): string[] {
  return normalizedClue.split(/[^\p{L}\p{N}]+/u).filter(token => /^(19|20)\d{2}$/.test(token))
}

/**
 * 软年龄形容词（old / ancient）：口语修饰内容，不是相对时间窗词面。
 * 无 yesterday/recent/long ago 等词典命中时，不得采纳模型 timeLabel（否则会硬过滤掉「很久以前存的论文」）。
 */
const SOFT_AGE_ADJECTIVE_SURFACES = ['ancient', 'older', 'old'] as const

function clueHasSoftAgeAdjectiveOnly(normalizedClue: string): boolean {
  return SOFT_AGE_ADJECTIVE_SURFACES.some(surface => clueHasSurface(normalizedClue, surface))
}

/**
 * 模型常把电影/书名年份（如 1954）误映射为 long_ago；无相对时间词面时不得采纳。
 * 同样拒纳仅靠 soft「old」臆造的 a_while_ago / long_ago。
 */
function shouldRejectProposedTimeLabelWithoutLexicon(
  normalizedClue: string,
  proposed: RecallRelativeTimeLabel | null | undefined
): boolean {
  if (!proposed) {
    return false
  }
  if (extractCalendarYearTokens(normalizedClue).length > 0) {
    return true
  }
  return clueHasSoftAgeAdjectiveOnly(normalizedClue)
}

/**
 * 确定性中文糊时间兜底：词典未命中且模型未给 label 时补槽。
 * 之前/以前/上次 → a_while_ago；去年/前年/去年或前年 → long_ago（季节复合除外）。
 */
function groundFuzzyChineseTimeFallback(
  normalizedClue: string
): RecallRelativeTimeLabel | undefined {
  if (/去年或前年/.test(normalizedClue) && !isChineseYearSeasonCompound(normalizedClue)) {
    return 'long_ago'
  }
  if (
    /前年/.test(normalizedClue) &&
    !/(?:前年)(?:春天|夏天|秋天|冬天|[春夏秋冬])/.test(normalizedClue)
  ) {
    return 'long_ago'
  }
  if (
    /去年/.test(normalizedClue) &&
    !/(?:去年)(?:春天|夏天|秋天|冬天|[春夏秋冬])/.test(normalizedClue)
  ) {
    return 'long_ago'
  }
  if (/之前|以前|上次/.test(normalizedClue)) {
    return 'a_while_ago'
  }
  return undefined
}

/**
 * 时间标签：若线索命中词典词面，优先用最长 surface 对应 label（纠偏 LLM 的 recent/a_while_ago 混淆）。
 * 无线索词面时才回退模型提议；再无则中文糊时间兜底。
 * 仅有公历年份或 soft「old」、无相对时间词面时，丢弃模型 timeLabel。
 */
/** 相对时间词与入库/收藏动词同现 → 「今天存的」类锚，不是处境框里的「今天心情」。 */
const VAULT_RELATIVE_TIME_ANCHOR_PATTERNS: readonly RegExp[] = [
  /(?:今天|今日)(?:存|保存|收藏|刚存|刚保存)/,
  /(?:昨天|前天|上周|last week|yesterday).{0,12}(?:存|保存|收藏)/,
  /\b(?:saved|stored|bookmarked|collected)\b/i,
  /(?:存|保存|收藏)过/
]

/**
 * 规则 / 接地共用：线索含处境情绪且仅有「今天」类状态框时，不得把 today 当地入库硬筛。
 * 与 map 层「fitContext 非空且模型 timeLabel 空 → 不覆写词典时间」同口径（规则路径无 fitContext 时用 salvage 判定）。
 */
export function shouldSuppressLexiconTimeBindingForStatusFraming(
  clue: string,
  timeLabel: RecallRelativeTimeLabel | undefined
): boolean {
  if (timeLabel !== 'today') {
    return false
  }
  if (salvageEmotionFitPhrasesFromClue(clue).length === 0) {
    return false
  }
  const normalized = normalizeRecallText(clue)
  return !VAULT_RELATIVE_TIME_ANCHOR_PATTERNS.some(pattern => pattern.test(normalized))
}

export function groundTimeLabel(
  clue: string,
  proposed: RecallRelativeTimeLabel | null | undefined
): RecallRelativeTimeLabel | undefined {
  const normalized = normalizeRecallText(clue)
  const hits = RECALL_TIME_LEXICON.filter(
    entry =>
      clueHasSurface(normalized, entry.surface) &&
      !isYearScaleTimeSurfaceBlockedBySeason(entry.surface, normalized)
  ).sort((a, b) => b.surface.length - a.surface.length)
  if (hits[0]) {
    return hits[0].value
  }
  if (shouldRejectProposedTimeLabelWithoutLexicon(normalized, proposed)) {
    return undefined
  }
  if (proposed) {
    return proposed
  }
  return groundFuzzyChineseTimeFallback(normalized)
}

/**
 * 形式不确定套话：用户明示「可能是 A 也可能是 B / 视频还是文章」等 → 不标 objectTypes。
 * 整类机制；命中后清空提议与词典补全。
 */
const OBJECT_TYPE_FORM_UNCERTAINTY_PATTERNS: readonly RegExp[] = [
  /可能是.{0,16}也可能是/,
  /也许是.{0,16}(也许是|或者是|还是)/,
  /不知道是.{0,12}还是/,
  /视频还是文章|文章还是视频|视频或者文章|文章或者视频/,
  /具体形式(不明|不清楚|不确定)?/,
  /什么形式/,
  /maybe (?:a |an )?(?:video|article|song|post).{0,24}(?:or|maybe)/i,
  /(?:video|article|song).{0,16}(?:or|\/).{0,8}(?:video|article|song)/i
]

/** 始终够强的 page 表面（与 parse-recall-clue 同闭集）。 */
const STRONG_PAGE_SURFACES = ['网站', 'website', 'webpage', 'web page'] as const
/** 网页/页面须搭配资产 framing（防「前端页面」误钉）。 */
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
  'collected'
] as const

/** 线索是否明示对象形态不确定。 */
export function clueHasObjectTypeFormUncertainty(clue: string): boolean {
  const normalized = normalizeRecallText(clue)
  return OBJECT_TYPE_FORM_UNCERTAINTY_PATTERNS.some(pattern => pattern.test(normalized))
}

/** page 是否有足够资产 kind 证据（网站 或 存的网页；英文弱 page/site/link 不够）。 */
function hasStrongPageEvidence(normalizedClue: string): boolean {
  if (STRONG_PAGE_SURFACES.some(surface => clueHasSurface(normalizedClue, surface))) {
    return true
  }
  if (!KIND_PAGE_SURFACES.some(surface => clueHasSurface(normalizedClue, surface))) {
    return false
  }
  return PAGE_ASSET_FRAMING_SURFACES.some(surface => clueHasSurface(normalizedClue, surface))
}

/** 某类型在线索中是否有非 clueOnly 词面支撑（page 另走资产 kind 证据）。 */
function hasObjectTypeSurfaceEvidence(normalizedClue: string, type: RecallObjectType): boolean {
  if (type === 'page') {
    return hasStrongPageEvidence(normalizedClue)
  }
  return RECALL_OBJECT_TYPE_LEXICON.some(
    entry =>
      entry.value === type && !entry.clueOnly && clueHasSurface(normalizedClue, entry.surface)
  )
}

/** 线索是否点名 video 子体裁（电影/纪录片…；含 clueOnly documentary，供 ground 落地 video）。 */
function clueHasVideoGenreSurface(normalizedClue: string): boolean {
  return VIDEO_GENRE_CONTENT_SURFACES.some(surface => clueHasSurface(normalizedClue, surface))
}

/**
 * 产品格式口语（docs/documentation/tutorial/readme）：clueOnly 只挡条目 enrichment；
 * 线索侧仍撑 article（1-102-3；与规则 collectLexiconHits / 「我存的docs」同口径）。
 */
function clueHasArticleFormatSurface(normalizedClue: string): boolean {
  return RECALL_OBJECT_TYPE_LEXICON.some(
    entry =>
      entry.value === 'article' &&
      entry.clueOnly === true &&
      clueHasSurface(normalizedClue, entry.surface)
  )
}

/** 媒体类型（song/video）在线索中是否有任意词典表面命中（含 clueOnly，如 music/音乐/歌曲/track/clip/documentary）。 */
function clueHasMediaObjectTypeSurface(normalizedClue: string, type: 'song' | 'video'): boolean {
  return RECALL_OBJECT_TYPE_LEXICON.some(
    entry => entry.value === type && clueHasSurface(normalizedClue, entry.surface)
  )
}

/**
 * 只保留线索中确有词典词面支撑的对象类型；词面命中时可补全模型漏提的类型。
 * - 形式不确定套话 → 整槽留空（不猜、不堆叠）
 * - page 认资产 kind（网站/网页/页面/website/webpage）；英文弱 page/site/link 不撑类型
 * - song：仅 clueOnly 歧义词且无强曲目表面时拒绝 LLM 提议（纠错十九 · S3）；隐式曲目仍放行
 * - video：子体裁（电影/纪录片/documentary…）允许落地，即使 documentary 为 clueOnly
 * - article：产品格式口语（docs/tutorial/readme…）允许落地，即使表面 clueOnly（1-102-3）
 */
export function groundObjectTypes(
  clue: string,
  types: RecallObjectType[] | undefined
): RecallObjectType[] | undefined {
  const normalized = normalizeRecallText(clue)
  if (clueHasObjectTypeFormUncertainty(normalized)) {
    return undefined
  }

  // 否定+类型 → 不得进正向 objectTypes（与规则路径同口径）
  const excluded = new Set(extractExcludeObjectTypes(normalized))

  const kept = new Set<RecallObjectType>()
  const strongSongSurface = clueImpliesSongObjectType(normalized)
  const mediaSongSurface = clueHasMediaObjectTypeSurface(normalized, 'song')
  const mediaVideoSurface = clueHasMediaObjectTypeSurface(normalized, 'video')
  const videoGenreSurface = clueHasVideoGenreSurface(normalized)
  const articleFormatSurface = clueHasArticleFormatSurface(normalized)

  for (const type of types ?? []) {
    if (excluded.has(type)) {
      continue
    }
    if (type === 'song') {
      if (hasObjectTypeSurfaceEvidence(normalized, type) || strongSongSurface || mediaSongSurface) {
        kept.add(type)
      }
      continue
    }
    if (type === 'video') {
      if (
        hasObjectTypeSurfaceEvidence(normalized, type) ||
        videoGenreSurface ||
        mediaVideoSurface
      ) {
        kept.add(type)
      }
      continue
    }
    if (type === 'article') {
      if (hasObjectTypeSurfaceEvidence(normalized, type) || articleFormatSurface) {
        kept.add(type)
      }
      continue
    }
    if (hasObjectTypeSurfaceEvidence(normalized, type)) {
      kept.add(type)
    }
  }

  // 规则词典词面命中也补上（模型漏提 bookmark / article 时）；page 弱表面 / clueOnly 不走此路
  for (const entry of RECALL_OBJECT_TYPE_LEXICON) {
    if (entry.value === 'page' || entry.clueOnly) {
      continue
    }
    if (excluded.has(entry.value)) {
      continue
    }
    // 否定辖域内的类型表面不补正向
    if (clueExcludesObjectType(normalized, entry.value)) {
      continue
    }
    if (clueHasSurface(normalized, entry.surface)) {
      kept.add(entry.value)
    }
  }

  // page：资产 kind 表面可自动补；英文弱 page/site/link 不够
  if (!excluded.has('page') && hasStrongPageEvidence(normalized)) {
    kept.add('page')
  }

  // 1-102-4：媒体类型（song/video）词典表面（含 clueOnly，如 music/音乐/歌曲/track/clip）命中且无否定 → 确定性保留 firm objectTypes
  for (const mediaType of ['song', 'video'] as const) {
    if (
      !excluded.has(mediaType) &&
      !clueExcludesObjectType(normalized, mediaType) &&
      clueHasMediaObjectTypeSurface(normalized, mediaType)
    ) {
      kept.add(mediaType)
    }
  }

  // 隐式 song 表面：词典未列「情歌」等时仍补全（与 reinforce 同口径）
  if (!excluded.has('song') && strongSongSurface) {
    kept.add('song')
  }

  // video 子体裁（含 clueOnly 纪录片/documentary）：线索点名即落地
  if (!excluded.has('video') && videoGenreSurface) {
    kept.add('video')
  }

  // article 产品格式口语（含 clueOnly docs/tutorial…）：线索点名即落地（对齐规则路径）
  if (!excluded.has('article') && articleFormatSurface) {
    kept.add('article')
  }

  // code docs：code 优先于伴随 article
  if (kept.has('code') && kept.has('article')) {
    kept.delete('article')
  }

  return kept.size > 0 ? [...kept] : undefined
}

/**
 * 闭集平台/渠道词面（来源实体，非内容同义灰名单）。
 * clue 中出现则须稳定保留进 contentTerms，避免被主题词挤掉。
 * 表面即 token；中英并列只为同一渠道的常见写法，不做开放同义扩词。
 */
export const RECALL_PLATFORM_CHANNEL_SURFACES = [
  '公众号',
  '微信公众号',
  '抖音',
  'douyin',
  'tiktok',
  '小红书',
  'xiaohongshu',
  'b站',
  'bilibili',
  '哔哩哔哩',
  '知乎',
  'zhihu',
  'youtube',
  '微博',
  'weibo'
] as const

/**
 * 把 clue 中已出现的平台/渠道表面补进 contentTerms（模型漏抽时确定性补回）。
 * 不发明线索里没有的渠道名。
 */
export function preservePlatformChannelTerms(clue: string, terms: string[]): string[] {
  const normalized = normalizeRecallText(clue)
  const out = [...terms]
  const seen = new Set(out)
  // 长表面优先，避免「微信公众号」只留下更短残片策略不一致
  const surfaces = [...RECALL_PLATFORM_CHANNEL_SURFACES].sort((a, b) => b.length - a.length)
  for (const surface of surfaces) {
    if (!clueHasSurface(normalized, surface)) {
      continue
    }
    const token = normalizeRecallText(surface)
    if (!token || seen.has(token)) {
      continue
    }
    // 若更长表面已写入（微信公众号），跳过被其包含的短表面重复（公众号仍可单独命中 clue）
    seen.add(token)
    out.push(token)
  }
  return out
}

/**
 * 意图动词 filler：恒禁从 bridge 升 content / 留 bridge（与 strip 对齐）。
 */
const BRIDGE_PROMOTE_INTENT_VERB_BLOCKLIST = new Set([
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
  'saved',
  'save',
  'collected',
  'collect',
  'stored',
  'store',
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

/** video 子体裁表面：线索点名电影/纪录片/movie/film/documentary 时保留进 content（不进 strip 黑名单终点）。 */
export const VIDEO_GENRE_CONTENT_SURFACES = [
  '电影',
  '影片',
  '纪录片',
  'movie',
  'movies',
  'film',
  'films',
  'documentary',
  'documentaries'
] as const

const VIDEO_GENRE_CONTENT_SURFACE_SET = new Set(
  VIDEO_GENRE_CONTENT_SURFACES.map(surface => normalizeRecallText(surface)).filter(Boolean)
)

/**
 * 类型表面（直接派生自单源 RECALL_OBJECT_TYPE_LEXICON，不复制词表）：
 * 仅当本轮已消费对应 objectTypes 时丢弃（不升 content、不留 bridge）。
 * 未消费类型表面留 bridgeTerms、不升 content；video 子体裁词由 {@link preserveVideoGenreContentTerms} 单独保留。
 */
const BRIDGE_PROMOTE_TYPE_SURFACES_BY_OBJECT_TYPE: ReadonlyMap<
  RecallObjectType,
  ReadonlySet<string>
> = (() => {
  const byType = new Map<RecallObjectType, Set<string>>()
  for (const entry of RECALL_OBJECT_TYPE_LEXICON) {
    const normalized = normalizeRecallText(entry.surface)
    if (!normalized || VIDEO_GENRE_CONTENT_SURFACE_SET.has(normalized)) {
      continue
    }
    let bucket = byType.get(entry.value)
    if (!bucket) {
      bucket = new Set<string>()
      byType.set(entry.value, bucket)
    }
    bucket.add(normalized)
  }
  return byType
})()

const ALL_BRIDGE_PROMOTE_TYPE_SURFACES = new Set<string>(
  [...BRIDGE_PROMOTE_TYPE_SURFACES_BY_OBJECT_TYPE.values()].flatMap(set => [...set])
)

/** 类型表面是否对应本轮已消费 objectTypes。 */
function isConsumedObjectTypeSurface(
  normalizedTerm: string,
  consumedObjectTypes: readonly RecallObjectType[] | undefined
): boolean {
  if (!consumedObjectTypes || consumedObjectTypes.length === 0) {
    return false
  }
  for (const type of consumedObjectTypes) {
    if (BRIDGE_PROMOTE_TYPE_SURFACES_BY_OBJECT_TYPE.get(type)?.has(normalizedTerm)) {
      return true
    }
  }
  return false
}

/**
 * objectTypes 含 video 且线索含电影/纪录片类子体裁词时：
 * - 已有非子体裁主题词 → 剥除体裁词（不补回；「超级英雄那部电影」只留超级英雄）
 * - 非子体裁为空（动词对偶 / 纯体裁）→ 从线索补回体裁词，防剥光落入脏约束邻域
 */
export function preserveVideoGenreContentTerms(
  clue: string,
  objectTypes: readonly RecallObjectType[] | undefined,
  terms: readonly string[]
): string[] {
  if (!objectTypes?.includes('video')) {
    return [...terms]
  }
  const genreSet = new Set(
    VIDEO_GENRE_CONTENT_SURFACES.map(surface => normalizeRecallText(surface)).filter(Boolean)
  )
  const nonGenre = terms
    .map(term => normalizeRecallText(term))
    .filter((token): token is string => Boolean(token) && !genreSet.has(token))
  // 有主题词：正常剥除电影/纪录片类词
  if (nonGenre.length > 0) {
    return nonGenre
  }
  // 空：从线索补回体裁（动词对偶无内容词仍保留电影/纪录片）
  const normalizedClue = normalizeRecallText(clue)
  const out: string[] = []
  const seen = new Set<string>()
  for (const surface of VIDEO_GENRE_CONTENT_SURFACES) {
    if (!clueHasSurface(normalizedClue, surface)) {
      continue
    }
    const token = normalizeRecallText(surface)
    if (!token || seen.has(token)) {
      continue
    }
    seen.add(token)
    out.push(token)
  }
  return out
}

/**
 * 线索原文已出现的桥接词 → 升为 contentTerms（离开 bridge）。
 *
 * 动机：LLM 常把英文放 content、把用户写过的中文主题放 bridge；
 * 单桥接过不了佐证门 → 中文库标题对得上却整类空。用户字面是主题佐证，不是跨语言猜词。
 * **不**升线索里没有的 bridge（假 cognate / NEG-05 仍挡）。
 * **分层：** 意图动词 filler 恒丢弃；类型表面仅丢弃本轮已消费 objectTypes 对应词；
 * 未消费的 music/code 等留 bridge、不升 content。
 * 子体裁词（电影/纪录片/movie/documentary…）允许升/留——与 {@link preserveVideoGenreContentTerms} 对齐。
 */
export function promoteClueSurfaceBridgeTermsToContent(
  clue: string,
  contentTerms: readonly string[],
  bridgeTerms: readonly string[],
  options?: {
    /** 已消费曲目复合 / fitContext 等：禁止升 content、不留 bridge（防理解层回灌）。 */
    additionalPromoteBlocklist?: ReadonlySet<string>
    /** 本轮已消费 objectTypes：仅禁对应类型表面（公式侧只透传，不改佐证判定）。 */
    consumedObjectTypes?: readonly RecallObjectType[]
  }
): { contentTerms: string[]; bridgeTerms: string[] } {
  const normalizedClue = normalizeRecallText(clue)
  const extraBlock = options?.additionalPromoteBlocklist ?? new Set<string>()
  const consumedObjectTypes = options?.consumedObjectTypes
  const contentOut: string[] = []
  const contentSeen = new Set<string>()
  for (const term of contentTerms) {
    const normalized = normalizeRecallText(term)
    if (!normalized || contentSeen.has(normalized)) {
      continue
    }
    contentSeen.add(normalized)
    contentOut.push(normalized)
  }
  const bridgeOut: string[] = []
  const bridgeSeen = new Set<string>()
  const genreAllow = new Set(
    VIDEO_GENRE_CONTENT_SURFACES.map(s => normalizeRecallText(s)).filter(Boolean)
  )
  const hasNonGenreContent = contentOut.some(term => !genreAllow.has(term))
  for (const term of bridgeTerms) {
    const normalized = normalizeRecallText(term)
    if (!normalized || bridgeSeen.has(normalized) || contentSeen.has(normalized)) {
      continue
    }
    if (extraBlock.has(normalized)) {
      continue
    }
    if (BRIDGE_PROMOTE_INTENT_VERB_BLOCKLIST.has(normalized)) {
      // 意图动词 filler：恒丢弃
      continue
    }
    const isTypeSurface =
      ALL_BRIDGE_PROMOTE_TYPE_SURFACES.has(normalized) && !genreAllow.has(normalized)
    if (isTypeSurface) {
      if (isConsumedObjectTypeSurface(normalized, consumedObjectTypes)) {
        // 已消费类型表面：丢弃
        continue
      }
      // 未消费类型表面（如 music/code）：留 bridge，不升 content
      bridgeSeen.add(normalized)
      bridgeOut.push(normalized)
      continue
    }
    if (normalizedClue && clueHasSurface(normalizedClue, normalized)) {
      // 已有主题词 → 子体裁（电影/纪录片）禁止从 bridge 升回 content（纠错八 · X-07）
      if (genreAllow.has(normalized) && hasNonGenreContent) {
        bridgeSeen.add(normalized)
        bridgeOut.push(normalized)
        continue
      }
      contentSeen.add(normalized)
      contentOut.push(normalized)
      continue
    }
    bridgeSeen.add(normalized)
    bridgeOut.push(normalized)
  }
  return { contentTerms: contentOut, bridgeTerms: bridgeOut }
}

/** 从 contentTerms 去掉已用于时间/类型/行为的词面 token，减少 verse/from 等泄漏。 */
export function stripGroundedSurfacesFromTerms(
  clue: string,
  terms: string[],
  input: {
    timeLabel?: RecallRelativeTimeLabel
    objectTypes?: RecallObjectType[]
    behaviorHints?: RecallBehaviorHint[]
  }
): string[] {
  const normalizedClue = normalizeRecallText(clue)
  const blocklist = new Set<string>()

  const addSurfaceTokens = (surface: string) => {
    const tokens = normalizeRecallText(surface)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
    for (const token of tokens) {
      blocklist.add(token)
    }
  }

  if (input.timeLabel) {
    for (const entry of RECALL_TIME_LEXICON) {
      if (entry.value === input.timeLabel && clueHasSurface(normalizedClue, entry.surface)) {
        addSurfaceTokens(entry.surface)
      }
    }
  }

  if (input.objectTypes) {
    for (const type of input.objectTypes) {
      const stripAllMediaSurfaces = type === 'song' || type === 'video'
      for (const entry of RECALL_OBJECT_TYPE_LEXICON) {
        if (
          entry.value === type &&
          (stripAllMediaSurfaces || clueHasSurface(normalizedClue, entry.surface))
        ) {
          addSurfaceTokens(entry.surface)
        }
      }
    }
  }

  if (input.behaviorHints) {
    for (const hint of input.behaviorHints) {
      for (const entry of RECALL_BEHAVIOR_LEXICON) {
        if (entry.value === hint && clueHasSurface(normalizedClue, entry.surface)) {
          addSurfaceTokens(entry.surface)
        }
      }
    }
  }

  // 曲目复合表面已消费为 song 锚：从 contentTerms 剥离（情歌/老歌…）
  if (clueImpliesSongObjectType(normalizedClue)) {
    for (const surface of songObjectTypeCompoundSurfacesInClue(normalizedClue)) {
      addSurfaceTokens(surface)
    }
  }

  // video 子体裁（电影/纪录片/movie/documentary…）：已点名时不进 strip 黑名单——
  // 由 preserveVideoGenreContentTerms 保留；此处从 blocklist 去掉以免误杀
  if (input.objectTypes?.includes('video')) {
    for (const surface of VIDEO_GENRE_CONTENT_SURFACES) {
      if (clueHasSurface(normalizedClue, surface)) {
        const tokens = normalizeRecallText(surface)
          .split(/[^\p{L}\p{N}]+/u)
          .filter(Boolean)
        for (const token of tokens) {
          blocklist.delete(token)
        }
      }
    }
  }

  // 常见虚词（与规则 filler 对齐的一小撮），防 from/at/the / 中文指示词残留
  // 含个人金库意图动词（看/收藏/存/读）：不进硬佐证
  for (const filler of [
    'from',
    'at',
    'the',
    'a',
    'an',
    'about',
    'that',
    'this',
    'with',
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
    'saved',
    'save',
    'collected',
    'collect',
    'stored',
    'store',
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
    '听过',
    '那个',
    '这个',
    '帮我找',
    '找一下',
    '我想找',
    '找找'
  ]) {
    blocklist.add(filler)
  }

  return terms.filter(term => !blocklist.has(term))
}
