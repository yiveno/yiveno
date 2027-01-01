/**
 * Capture-time 规则 enrichment：从标题/正文/附注推断 tags / keywords。
 * 无 LLM；与 parse-recall-clue 对象类型 slug 对齐。
 * **禁止**内容/专名硬编码别名表、高频站 host→类型表（ADR-005）；实体留给 LLM enrichment / 用户附注 / 字面线索。
 * 见产品文档 §0.1.1「市场语言与 Recall Language Strategy」与 AGENTS「全量用户能力」。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { scrubRetiredEnrichmentSeedTokens } from '@/core/memory/retired-enrichment-seeds'
import { normalizeRecallText } from '@/core/recall/keyword-filter'
import {
  RECALL_OBJECT_TYPE_CANONICAL_SURFACES,
  RECALL_OBJECT_TYPE_LEXICON
} from '@/core/recall/parse-recall-clue-lexicon'
import type { RecallObjectType } from '@/core/recall/parse-recall-clue-types'

/** enrichment 产物（写入 clues 扩展位）。 */
export type MemoryClueEnrichment = {
  tags: string[]
  keywords: string[]
  entities: string[]
}

export type EnrichMemoryCluesInput = {
  title?: string
  text?: string
  note?: string
  url?: string
  domain?: string
}

/** 闭集 objectType slug（用于 scrub 存量 host 钉的 tag）。 */
const OBJECT_TYPE_TAG_SET = new Set<string>(
  Object.keys(RECALL_OBJECT_TYPE_CANONICAL_SURFACES).map(key => key.toLowerCase())
)

/** 互斥消解时媒体 slug；enrichment 未主张时不盲取末位媒体 tag（纠错十 · v12）。 */
const MUTEX_MEDIA_OBJECT_TYPE_TAGS = new Set(['song', 'video', 'poem'])

/** 条目是否已有 LLM / 存量 enrichment 痕迹（规则层不得再追加媒体闭集 tag · 纠错十一）。 */
function itemHasLlmEnrichmentTrace(item: MemoryItem): boolean {
  if (item.clues.summary?.trim()) {
    return true
  }
  const tags = item.clues.tags.map(tag => tag.trim().toLowerCase()).filter(Boolean)
  if (tags.some(tag => !OBJECT_TYPE_TAG_SET.has(tag))) {
    return true
  }
  return tags.some(tag => OBJECT_TYPE_TAG_SET.has(tag) && tag !== 'bookmark')
}

/** 规则层在已有 enrichment 痕迹时剔除媒体闭集 tag / canonical keyword。 */
function guardRuleEnrichmentWhenTraced(
  item: MemoryItem,
  enrichment: MemoryClueEnrichment
): MemoryClueEnrichment {
  if (!itemHasLlmEnrichmentTrace(item)) {
    return enrichment
  }
  const blocked = MUTEX_MEDIA_OBJECT_TYPE_TAGS
  const blockedKeywords = new Set(
    [...blocked].map(slug => RECALL_OBJECT_TYPE_CANONICAL_SURFACES[slug as RecallObjectType])
  )
  return {
    tags: enrichment.tags.filter(tag => !blocked.has(tag.trim().toLowerCase())),
    keywords: enrichment.keywords.filter(token => {
      const key = token.trim().toLowerCase()
      return !blocked.has(key) && !blockedKeywords.has(key)
    }),
    entities: enrichment.entities
  }
}

function buildEnrichmentScrubEvidenceBlob(input: {
  title?: string | undefined
  summary?: string | undefined
  note?: string | undefined
}): string {
  const parts = [input.title, input.summary, input.note].filter((value): value is string =>
    Boolean(value?.trim())
  )
  return normalizeRecallText(parts.join(' '))
}

/** 实证 blob 上仍成立的媒体类型（clueOnly 表面不计 · 与 detectObjectTypesFromText 同源）。 */
function empiricalMediaObjectTypes(blob: string): Set<string> {
  const detected = detectObjectTypesFromText(blob)
  const out = new Set<string>()
  for (const type of detected) {
    if (MUTEX_MEDIA_OBJECT_TYPE_TAGS.has(type)) {
      out.add(type)
    }
  }
  return out
}

/**
 * 从 URL pathname 切出小写 token（camelCase / 连字符 / 下划线 / 点号）。
 * 只看 pathname，忽略 host / query / hash；解析失败或空 URL → 空序列。
 * 点号：使 `/video.html`、`/movie.html`、`/watch.html`、`/clip.mp4` 尾斜杠形态成立；
 * 子串规则不变（`videographer` 仍整段、不拆出 `video`）。
 */
export function pathnameTokensFromUrl(rawUrl: string): string[] {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return []
  }
  try {
    const pathname = new URL(trimmed).pathname
    const tokens: string[] = []
    for (const segment of pathname.split('/')) {
      if (!segment) {
        continue
      }
      let decoded = segment
      try {
        decoded = decodeURIComponent(segment)
      } catch {
        // 非法百分号编码：保留原段继续拆
      }
      const camelBroken = decoded.replace(/([a-z0-9])([A-Z])/g, '$1\0$2')
      for (const part of camelBroken.split(/[-_.\0]+/)) {
        const token = part.trim().toLowerCase()
        if (token) {
          tokens.push(token)
        }
      }
    }
    return tokens
  } catch {
    return []
  }
}

/** pathname token 精确等于 song/songs → song 实证（无 host 名单）。 */
function empiricalSongFromUrlPath(rawUrl: string): boolean {
  return pathnameTokensFromUrl(rawUrl).some(token => token === 'song' || token === 'songs')
}

/** video URL 路径形态：pathname token / watch+v / 媒体后缀 / v_<opaque>.html（无 host 名单）。 */
const VIDEO_PATHNAME_TOKENS = new Set(['video', 'videos', 'movie', 'movies', 'film', 'films'])
const VIDEO_FILE_EXT_RE = /\.(?:mp4|webm|mov|m4v|m3u8)$/i
const OPAQUE_VIDEO_PAGE_RE = /^v_([a-z0-9]{6,})\.html$/i

function empiricalVideoFromUrlPath(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return false
  }
  try {
    const url = new URL(trimmed)
    const tokens = pathnameTokensFromUrl(trimmed)
    if (tokens.some(token => VIDEO_PATHNAME_TOKENS.has(token))) {
      return true
    }
    const hasWatchToken = tokens.includes('watch')
    const vParam = url.searchParams.get('v')
    if (hasWatchToken && vParam !== null && vParam.trim().length > 0) {
      return true
    }
    // 尾斜杠：/clip.mp4/ 仍认媒体后缀（与 token 点号切分互补）
    const pathnameForExt = url.pathname.toLowerCase().replace(/\/+$/, '')
    if (VIDEO_FILE_EXT_RE.test(pathnameForExt)) {
      return true
    }
    const segments = url.pathname.split('/').filter(Boolean)
    const lastRaw = segments[segments.length - 1] ?? ''
    let last = lastRaw
    try {
      last = decodeURIComponent(lastRaw)
    } catch {
      // 非法百分号编码：保留原末段
    }
    const opaqueMatch = OPAQUE_VIDEO_PAGE_RE.exec(last)
    if (!opaqueMatch) {
      return false
    }
    const opaque = opaqueMatch[1]!.toLowerCase()
    // ≥6 位小写字母数字混合（须同时含字母与数字）
    return /[a-z]/.test(opaque) && /[0-9]/.test(opaque)
  } catch {
    return false
  }
}

/** 书签 payload.url；摘录 payload.sourceUrl + clues.sourceUrl。 */
function memoryItemEvidenceUrls(item: MemoryItem): string[] {
  const urls: string[] = []
  if (item.type === 'bookmark') {
    const url = item.payload.url.trim()
    if (url) {
      urls.push(url)
    }
    return urls
  }
  const payloadUrl = item.payload.sourceUrl?.trim()
  if (payloadUrl) {
    urls.push(payloadUrl)
  }
  const clueUrl = item.clues.sourceUrl?.trim()
  if (clueUrl) {
    urls.push(clueUrl)
  }
  return urls
}

/** URL 路径形态贡献的媒体实证（与 blob 判定并集）。 */
function empiricalMediaObjectTypesFromItemUrls(item: MemoryItem): Set<string> {
  const out = new Set<string>()
  for (const url of memoryItemEvidenceUrls(item)) {
    if (empiricalSongFromUrlPath(url)) {
      out.add('song')
    }
    if (empiricalVideoFromUrlPath(url)) {
      out.add('video')
    }
  }
  return out
}

function resolveObjectTypeMutexWinner(
  mutexInOrder: string[],
  enrichmentTags: string[]
): string | null {
  if (mutexInOrder.length === 0) {
    return null
  }
  if (mutexInOrder.length === 1) {
    return mutexInOrder[0]!
  }
  const enrichmentClaims = new Set(
    enrichmentTags.map(tag => tag.trim().toLowerCase()).filter(Boolean)
  )
  const enrichmentClaimsMedia = [...MUTEX_MEDIA_OBJECT_TYPE_TAGS].some(tag =>
    enrichmentClaims.has(tag)
  )
  if (!enrichmentClaimsMedia) {
    const nonMedia = mutexInOrder.filter(key => !MUTEX_MEDIA_OBJECT_TYPE_TAGS.has(key))
    if (nonMedia.length > 0) {
      return nonMedia[nonMedia.length - 1]!
    }
  }
  return mutexInOrder[mutexInOrder.length - 1]!
}

/** 合并去重（保序）。 */
export function mergeUniqueStrings(...lists: Array<string[] | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of lists) {
    for (const raw of list ?? []) {
      const value = raw.trim()
      if (!value) {
        continue
      }
      const key = value.toLowerCase()
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      out.push(value)
    }
  }
  return out
}

/** ASCII 词字符（与线索/条目类型词面边界同口径）。 */
function isAsciiWordChar(char: string | undefined): boolean {
  return Boolean(char && /[a-z0-9]/.test(char))
}

/**
 * 从正文词面推断对象类型（复用线索词典 surface；无 host 表）。
 * ASCII surface 须词边界（防 tracking⊂track→song）；CJK 仍子串。
 * 导出供 Narrow 举例等同源使用。
 */
export function detectObjectTypesFromText(blob: string): RecallObjectType[] {
  const normalized = normalizeRecallText(blob)
  if (!normalized) {
    return []
  }

  const ordered = [...RECALL_OBJECT_TYPE_LEXICON].sort(
    (left, right) => right.surface.length - left.surface.length
  )
  const occupied = new Array<boolean>(normalized.length).fill(false)
  const types: RecallObjectType[] = []

  for (const entry of ordered) {
    // 过泛的「页面/网页」不从正文自动打标，避免几乎全库都是 page
    // bookmark 由 MemoryItem.type 在召回侧对齐，勿因标题含 bookmark 误打
    // clueOnly（如 clip→video、track→song）仅线索解析，正文打标会假阳性
    if (entry.value === 'page' || entry.value === 'bookmark' || entry.clueOnly) {
      continue
    }
    const needle = normalizeRecallText(entry.surface)
    if (needle.length < 1) {
      continue
    }
    const isAsciiNeedle = /^[a-z0-9 ]+$/.test(needle)
    let from = 0
    while (from < normalized.length) {
      const index = normalized.indexOf(needle, from)
      if (index < 0) {
        break
      }
      const end = index + needle.length
      const before = index > 0 ? normalized[index - 1] : undefined
      const after = end < normalized.length ? normalized[end] : undefined
      const boundaryOk = !isAsciiNeedle || (!isAsciiWordChar(before) && !isAsciiWordChar(after))
      if (boundaryOk && !occupied.slice(index, end).some(Boolean)) {
        for (let i = index; i < end; i += 1) {
          occupied[i] = true
        }
        if (!types.includes(entry.value)) {
          types.push(entry.value)
        }
        break
      }
      from = index + 1
    }
  }

  return types
}

/** 类型 → 仅写入 canonical 槽位词面（一首一义；无同义扩词）。 */
function appendCanonicalKeywordsForTypes(
  keywords: string[],
  objectTypes: RecallObjectType[]
): void {
  for (const type of objectTypes) {
    const surface = RECALL_OBJECT_TYPE_CANONICAL_SURFACES[type]
    if (surface) {
      keywords.push(surface)
    }
  }
}

/**
 * 根据原始字段推断 enrichment。
 * 调用方负责与已有 clues 合并。
 * **objectType 打标：** title + note 词面，外加 input.url 的 video 结构形态（与 empirical 同源）；
 * **不含** `text`（摘录 selectedText）——防正文偶发「歌曲/视频」污染 tags，冒充实 capture 类型证据。
 */
export function enrichMemoryClues(input: EnrichMemoryCluesInput): MemoryClueEnrichment {
  const typeBlob = [input.title, input.note].filter(Boolean).join('\n')
  const objectTypes = [...detectObjectTypesFromText(typeBlob)]
  if (input.url?.trim() && empiricalVideoFromUrlPath(input.url) && !objectTypes.includes('video')) {
    objectTypes.push('video')
  }
  const keywords: string[] = []
  appendCanonicalKeywordsForTypes(keywords, objectTypes)

  // 规则层不写 entities：禁止专名 allowlist；实体由 LLM enrichment / 用户附注承接
  return {
    tags: mergeUniqueStrings(objectTypes),
    keywords: mergeUniqueStrings(keywords),
    entities: []
  }
}

/** 从 MemoryItem 抽出 enrichment 输入字段。 */
export function enrichInputFromMemoryItem(item: MemoryItem): EnrichMemoryCluesInput {
  if (item.type === 'bookmark') {
    return {
      title: item.payload.title,
      url: item.payload.url,
      domain: item.payload.domain,
      ...(item.clues.note?.trim() ? { note: item.clues.note } : {})
    }
  }

  return {
    text: item.payload.selectedText,
    // 纠错十四-H1：摘录 song/video 实证不消费 pageTitle（页名易冒充曲目/视频页）
    ...(item.clues.note?.trim() ? { note: item.clues.note } : {}),
    ...(item.payload.sourceUrl ? { url: item.payload.sourceUrl } : {}),
    ...(item.payload.domain ? { domain: item.payload.domain } : {})
  }
}

function sameStringListIgnoreCase(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  const normalize = (list: string[]): string[] =>
    list.map(entry => entry.trim().toLowerCase()).sort()
  const a = normalize(left)
  const b = normalize(right)
  return a.every((value, index) => value === b[index])
}

/**
 * 曾随 video 类型/域名规则写入的同义 keywords（已停灌）。
 * 仅供 scrub 清存量；**不得**再作 enrichment 写入源。
 */
const RETIRED_VIDEO_ENRICHMENT_KEYWORDS = ['video', 'youtube', 'watch', 'clip'] as const

const VIDEO_RECALL_KEYWORD_SET = new Set(
  RETIRED_VIDEO_ENRICHMENT_KEYWORDS.map(token => token.toLowerCase())
)

/**
 * 去掉 keywords 中已不在最终 tags 的闭集 objectType slug（存量脏 keywords 同步清）。
 */
function scrubStaleObjectTypeKeywords(tags: readonly string[], keywords: string[]): string[] {
  const tagSet = new Set(tags.map(tag => tag.trim().toLowerCase()).filter(Boolean))
  return keywords.filter(token => {
    const key = token.trim().toLowerCase()
    if (!key || !OBJECT_TYPE_TAG_SET.has(key)) {
      return true
    }
    return tagSet.has(key)
  })
}

/**
 * 去掉「仅因旧版 clip 正文打标 / 旧 host 表」留下的 video tag/keywords。
 * 合并后 tags 已含 video（含 LLM/summary 主张）时不再二次扒；规则 enrichment 未主张时才 scrub。
 */
function scrubStaleVideoEnrichment(input: {
  tags: string[]
  keywords: string[]
  enrichmentTags: string[]
}): { tags: string[]; keywords: string[] } {
  const mergedHasVideo = input.tags.some(tag => tag.trim().toLowerCase() === 'video')
  const enrichmentHasVideo = input.enrichmentTags.some(tag => tag.trim().toLowerCase() === 'video')
  const keywordsAfterSlugScrub = scrubStaleObjectTypeKeywords(input.tags, input.keywords)
  if (mergedHasVideo || enrichmentHasVideo) {
    return { tags: input.tags, keywords: keywordsAfterSlugScrub }
  }

  const tags = input.tags.filter(tag => tag.trim().toLowerCase() !== 'video')
  const keywords = keywordsAfterSlugScrub.filter(
    token => !VIDEO_RECALL_KEYWORD_SET.has(token.trim().toLowerCase())
  )
  return { tags, keywords: scrubStaleObjectTypeKeywords(tags, keywords) }
}

/**
 * 闭集 objectType tag：仅保留当前 enrichment 仍主张的（+ 书签 bookmark）。
 * 清掉旧高频站 host→类型残留。
 * 互斥消解：纠错十一 · v13 双媒体实证 / 主题+末尾 song / 单闭集+summary 保护。
 */
function scrubStaleObjectTypeTags(input: {
  tags: string[]
  enrichmentTags: string[]
  isBookmark: boolean
  hasSummary?: boolean
  /** 与 memoryItemEmpiricalMediaObjectTypes 同源（blob ∪ URL 路径形态）。 */
  empiricalMedia: Set<string>
}): string[] {
  const keep = new Set(input.enrichmentTags.map(tag => tag.trim().toLowerCase()).filter(Boolean))
  if (input.isBookmark) {
    keep.add('bookmark')
  }
  const mutexInOrder = input.tags
    .map(tag => tag.trim().toLowerCase())
    .filter(key => OBJECT_TYPE_TAG_SET.has(key) && key !== 'bookmark')
  const mediaInOrder = mutexInOrder.filter(key => MUTEX_MEDIA_OBJECT_TYPE_TAGS.has(key))
  const dualMedia = mediaInOrder.length >= 2
  const empiricalMedia = input.empiricalMedia
  const hasThemeTags = input.tags.some(tag => {
    const key = tag.trim().toLowerCase()
    return Boolean(key) && !OBJECT_TYPE_TAG_SET.has(key)
  })

  const loneClosed = mutexInOrder.length === 1 ? mutexInOrder[0]! : null
  const singleClosedWithSummary =
    input.hasSummary &&
    loneClosed &&
    (!MUTEX_MEDIA_OBJECT_TYPE_TAGS.has(loneClosed) || empiricalMedia.has(loneClosed)) &&
    !(hasThemeTags && loneClosed === 'song' && !empiricalMedia.has('song'))
      ? loneClosed
      : null

  const mutexWinner =
    mutexInOrder.length >= 2 && !dualMedia
      ? resolveObjectTypeMutexWinner(mutexInOrder, input.enrichmentTags)
      : null

  return input.tags.filter(tag => {
    const key = tag.trim().toLowerCase()
    if (!OBJECT_TYPE_TAG_SET.has(key)) {
      return true
    }
    if (key === 'bookmark' && input.isBookmark) {
      return true
    }
    // R1b+：song 无媒体实证（title/summary/note 词面 ∪ URL 路径 song/songs token）→ 清掉；幂等
    if (key === 'song' && !empiricalMedia.has('song')) {
      return false
    }
    if (keep.has(key)) {
      return true
    }
    if (singleClosedWithSummary && key === singleClosedWithSummary) {
      return true
    }
    if (dualMedia && MUTEX_MEDIA_OBJECT_TYPE_TAGS.has(key)) {
      return empiricalMedia.has(key)
    }
    if (mutexWinner && key === mutexWinner) {
      return true
    }
    if (MUTEX_MEDIA_OBJECT_TYPE_TAGS.has(key) && empiricalMedia.has(key)) {
      return true
    }
    return false
  })
}

/**
 * 将规则 enrichment 合并进已有 MemoryItem（不改 createdAt/updatedAt）。
 * 合并后剔除已退役主题/实体 seed（存量 scrub）；并 scrub 旧 host 钉类型与 clip→video 误标。
 * LLM 提议请用 mergeMemoryClueEnrichment 后再写回。
 */
export function mergeEnrichmentIntoMemoryItem(item: MemoryItem): {
  item: MemoryItem
  changed: boolean
} {
  const enrichInput = enrichInputFromMemoryItem(item)
  const enrichment = guardRuleEnrichmentWhenTraced(item, enrichMemoryClues(enrichInput))
  const mergedTags = scrubStaleObjectTypeTags({
    tags: mergeUniqueStrings(
      item.clues.tags,
      enrichment.tags,
      // 书签语料始终带 bookmark tag，便于类型词面路径与约束邻域一致
      item.type === 'bookmark' ? ['bookmark'] : []
    ),
    enrichmentTags: enrichment.tags,
    isBookmark: item.type === 'bookmark',
    hasSummary: Boolean(item.clues.summary?.trim()),
    empiricalMedia: memoryItemEmpiricalMediaObjectTypes(item)
  })
  const mergedKeywords = scrubRetiredEnrichmentSeedTokens(
    mergeUniqueStrings(item.clues.keywords, enrichment.keywords)
  )
  const scrubbed = scrubStaleVideoEnrichment({
    tags: mergedTags,
    keywords: mergedKeywords,
    enrichmentTags: enrichment.tags
  })
  const tags = scrubbed.tags
  const keywords = scrubbed.keywords
  const entities = scrubRetiredEnrichmentSeedTokens(
    mergeUniqueStrings(item.clues.entities, enrichment.entities)
  )

  const changed =
    !sameStringListIgnoreCase(tags, item.clues.tags) ||
    !sameStringListIgnoreCase(keywords, item.clues.keywords) ||
    !sameStringListIgnoreCase(entities, item.clues.entities)

  if (!changed) {
    return { item, changed: false }
  }

  return {
    changed: true,
    item: {
      ...item,
      clues: {
        ...item.clues,
        tags,
        keywords,
        entities
      }
    }
  }
}

/** 标题 / summary / 附注拼出的类型实证 blob（与 scrub 同源）。 */
export function buildMemoryItemEnrichmentScrubBlob(item: MemoryItem): string {
  // 书签认 payload.title；摘录认 clues.title（页面标题派生），与规则打标同源
  const titleForScrub = item.type === 'bookmark' ? item.payload.title : item.clues.title
  return buildEnrichmentScrubEvidenceBlob({
    title: titleForScrub,
    summary: item.clues.summary,
    note: item.clues.note
  })
}

/**
 * 创建路径轻量 scrub：仅去掉无媒体实证的 song tag（不跑全量 merge，避免误伤刚打上的 poem 等）。
 */
export function dropSongTagsWithoutEmpiricalEvidence<T extends MemoryItem>(item: T): T {
  const hasSongTag = item.clues.tags.some(tag => tag.trim().toLowerCase() === 'song')
  if (!hasSongTag) {
    return item
  }
  if (memoryItemEmpiricalMediaObjectTypes(item).has('song')) {
    return item
  }
  return {
    ...item,
    clues: {
      ...item.clues,
      tags: item.clues.tags.filter(tag => tag.trim().toLowerCase() !== 'song')
    }
  }
}

/**
 * 条目仍成立的互斥媒体类型（song/video/poem）：
 * title/summary/note 实证 blob ∪ URL 结构形态（song pathname token；video pathname/watch+v/后缀/opaque 页）。
 * 无 host 名单。video 读侧硬门 / scrub / 解释徽标均经此单源。
 */
export function memoryItemEmpiricalMediaObjectTypes(item: MemoryItem): Set<string> {
  const out = empiricalMediaObjectTypes(buildMemoryItemEnrichmentScrubBlob(item))
  for (const type of empiricalMediaObjectTypesFromItemUrls(item)) {
    out.add(type)
  }
  return out
}

/** 云 pull / 本机写 IDB 前统一规则 merge+scrub，避免陈旧 clues.tags 绕过回填复活。 */
export function scrubMemoryItemsForPersist(items: readonly MemoryItem[]): MemoryItem[] {
  return items.map(item => mergeEnrichmentIntoMemoryItem(item).item)
}
