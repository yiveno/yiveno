/**
 * 从 MemoryItem 提取倒排文档 token（查询 token 的超集）。
 * 供关键词倒排预过滤；精排仍走 keyword-filter 子串打分。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  collectFilterIndexFields,
  compactRecallText,
  extractOrthographicAcronyms,
  isUsableRecallToken,
  latinInflectionVariants,
  normalizeRecallText,
  splitHyphenUnderscoreVariants,
  tokenizeRecallClueDetailed
} from '@/core/recall/keyword-filter'

/** 单条文档写入 posting 的 token 上限（防长摘录爆表）。 */
export const DOCUMENT_INDEX_TOKEN_CAP = 400

/**
 * 旧实现仅对 compact 前 120 字做稠密 2-gram，其后退化成
 * `tokenizeRecallClueDetailed` 的 24 字块首尾 2-gram（块中部盲区）。
 * 现覆盖窗扩至 600：全程相邻滑窗采样，不再按 24 字块首尾退化。
 */
const CJK_NGRAM_CHAR_CAP = 600

/**
 * 倒排字段写入优先级（数字越小越先；与精排 FIELD_WEIGHTS 无关）。
 * title / pageTitle / note 必须先于长摘录，避免 400 上限饿死。
 */
const INDEX_FIELD_PRIORITY: Readonly<Record<string, number>> = {
  title: 0,
  excerptTitle: 0,
  pageTitle: 1,
  note: 2,
  keywords: 3,
  tags: 4,
  domain: 5,
  url: 6,
  textExcerpt: 7,
  summary: 8,
  excerptContext: 9
}

/**
 * 高优先字段各自配额（在总 400 内分账）。
 * 长摘录不得占满后再轮到 title/note/excerptTitle。
 */
const PRIORITY_FIELD_QUOTA: Readonly<Record<string, number>> = {
  title: 64,
  excerptTitle: 64,
  pageTitle: 64,
  note: 80
}

function indexFieldPriority(field: string): number {
  return INDEX_FIELD_PRIORITY[field] ?? 50
}

function fieldTokenQuota(field: string, remainingGlobal: number): number {
  const reserved = PRIORITY_FIELD_QUOTA[field]
  if (reserved != null) {
    return Math.min(reserved, remainingGlobal)
  }
  return remainingGlobal
}

/**
 * 向 sink 写入 CJK 1-gram / 相邻 2-gram（覆盖窗内全程滑窗，含原 120 字后块中部）。
 */
function addCjkNgramsFromCompact(compact: string, sink: Set<string>): void {
  const chars = Array.from(compact).slice(0, CJK_NGRAM_CHAR_CAP)
  if (chars.length === 0) {
    return
  }

  for (const ch of chars) {
    if (isUsableRecallToken(ch)) {
      sink.add(ch)
    }
  }

  for (let index = 0; index + 1 < chars.length; index += 1) {
    sink.add(`${chars[index]}${chars[index + 1]}`)
  }
}

/**
 * 从一段文本写入倒排用 token。
 * - 拉丁词（小写）
 * - 原文形态缩写（JavaScript→js；React Native→rn）
 * - 紧凑串上的汉字等 1-gram / 2-gram（覆盖窗 + 采样滑窗）
 * - 与查询侧一致的 tokenizeRecallClueDetailed
 */
export function addDocumentIndexTokensFromText(text: string, sink: Set<string>): void {
  const normalized = normalizeRecallText(text)
  if (!normalized) {
    return
  }

  for (const match of normalized.match(/[a-z0-9]+(?:'[a-z0-9]+)*/gi) ?? []) {
    const token = match.toLowerCase()
    if (isUsableRecallToken(token)) {
      sink.add(token)
      for (const variant of latinInflectionVariants(token)) {
        sink.add(variant)
      }
    }
  }

  // Hyphen / underscore 形态变体：让查询「react-native」对齐条目「reactnative」「react native」。
  // 仅 ASCII 词字符之间的连接符；host（含点的段）/CJK 不动。
  for (const match of normalized.match(/[a-z0-9][a-z0-9._:+-]{1,47}/gi) ?? []) {
    const token = match.toLowerCase()
    if (token.length < 2) {
      continue
    }
    for (const variant of splitHyphenUnderscoreVariants(token)) {
      // 「react native」折出 "react" 和 "native" 子串
      for (const part of variant.split(/\s+/)) {
        if (isUsableRecallToken(part)) {
          sink.add(part)
        }
      }
      const compactVariant = compactRecallText(variant)
      if (isUsableRecallToken(compactVariant)) {
        sink.add(compactVariant)
      }
    }
  }

  // 形态缩写：必须用原文（保留大小写），不能只靠小写整词
  for (const acronym of extractOrthographicAcronyms(text)) {
    sink.add(acronym)
  }

  addCjkNgramsFromCompact(compactRecallText(text), sink)

  for (const entry of tokenizeRecallClueDetailed(text)) {
    if (isUsableRecallToken(entry.token)) {
      sink.add(entry.token)
    }
  }
}

/** 可检索字段 → 去重 token 列表（有上限；title/note 优先且分字段配额）。 */
export function extractDocumentIndexTokens(item: MemoryItem): string[] {
  if (item.deletedAt != null) {
    return []
  }

  const fields = [...collectFilterIndexFields(item)].sort(
    (left, right) => indexFieldPriority(left.field) - indexFieldPriority(right.field)
  )

  const sink = new Set<string>()
  for (const field of fields) {
    if (sink.size >= DOCUMENT_INDEX_TOKEN_CAP) {
      break
    }
    const remainingGlobal = DOCUMENT_INDEX_TOKEN_CAP - sink.size
    const quota = fieldTokenQuota(field.field, remainingGlobal)
    if (quota <= 0) {
      continue
    }

    const beforeSize = sink.size
    const local = new Set<string>()
    addDocumentIndexTokensFromText(field.text, local)
    for (const token of local) {
      if (sink.has(token)) {
        continue
      }
      if (sink.size - beforeSize >= quota) {
        break
      }
      if (sink.size >= DOCUMENT_INDEX_TOKEN_CAP) {
        break
      }
      sink.add(token)
    }
  }

  if (sink.size <= DOCUMENT_INDEX_TOKEN_CAP) {
    return [...sink]
  }
  return [...sink].slice(0, DOCUMENT_INDEX_TOKEN_CAP)
}

/**
 * 无空格连续非 ASCII 段（查询侧）：长度 ≥5 时补充内部相邻 2-gram。
 * 仅用于倒排查表，不改精排 tokenizeRecallClueDetailed。
 */
function pushUnspacedLookupBigrams(segment: string, push: (token: string) => void): void {
  const chars = Array.from(segment)
  if (chars.length < 5) {
    return
  }
  for (let index = 0; index + 1 < chars.length; index += 1) {
    push(`${chars[index]}${chars[index + 1]}`)
  }
}

/**
 * 内存近似倒排：按已拆好的 posting tokens 并集 + 稀有度截断（对齐 IDB `lookupCandidateIds`）。
 * 不走 keyword 精排打分。
 */
export function filterItemsByPostingLookupTokens(
  items: readonly MemoryItem[],
  tokens: readonly string[],
  cap: number
): MemoryItem[] {
  if (cap <= 0 || items.length === 0 || tokens.length === 0) {
    return []
  }

  const idToItem = new Map(items.map(item => [item.id, item]))
  const docById = new Map<string, Set<string>>()
  for (const item of items) {
    docById.set(item.id, new Set(extractDocumentIndexTokens(item)))
  }

  const lists: string[][] = []
  for (const token of tokens) {
    const ids: string[] = []
    for (const [id, doc] of docById) {
      if (doc.has(token)) {
        ids.push(id)
      }
    }
    if (ids.length > 0) {
      lists.push(ids)
    }
  }

  return selectPostingCandidateIds(lists, cap)
    .map(id => idToItem.get(id))
    .filter((item): item is MemoryItem => item != null)
}

/**
 * 内存近似倒排：对 clue 字符串分词后再选候选。
 * 若已有 ParsedRecallClue，优先用 `pickPostingLookupTokensFromParsed` +
 * {@link filterItemsByPostingLookupTokens}，避免类型词面拼进同一句改变分词。
 */
export function filterItemsByPostingLookup(
  items: readonly MemoryItem[],
  clue: string,
  cap: number
): MemoryItem[] {
  return filterItemsByPostingLookupTokens(items, pickPostingLookupTokens(clue), cap)
}

/** 查询侧：用于查 posting 的 token（与精排同一分词入口；形态缩写已在建索引时写入）。 */
export function pickPostingLookupTokens(clue: string): string[] {
  const seen = new Set<string>()
  const tokens: string[] = []
  const push = (token: string): void => {
    if (!isUsableRecallToken(token) || seen.has(token)) {
      return
    }
    seen.add(token)
    tokens.push(token)
  }
  for (const entry of tokenizeRecallClueDetailed(clue)) {
    push(entry.token)
    for (const variant of latinInflectionVariants(entry.token)) {
      push(variant)
    }
  }

  // 长无空格 CJK 段：补内部 2-gram 滑窗，对齐索引侧中部覆盖（精排仍只用首尾）
  const compactClue = compactRecallText(clue)
  for (const match of compactClue.match(/[^\s\x00-\x7f]+/g) ?? []) {
    pushUnspacedLookupBigrams(match, push)
  }

  return tokens
}

/** 多个 posting 列表做 OR 并集（保序：先出现的 token 优先）。 */
export function unionPostingItemIds(lists: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of lists) {
    for (const id of list) {
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/**
 * 倒排候选在 cap 内选取：按「命中 token 稀有度」加权，避免常见字/词先塞满而挤掉稀有命中。
 * 分值 = Σ(1 / postingLen)；同分按 id 字典序稳定截断。
 * 未超 cap 时返回全量并集（顺序不保证与 unionPostingItemIds 一致）。
 */
export function selectPostingCandidateIds(
  lists: readonly (readonly string[])[],
  cap: number
): string[] {
  if (cap <= 0) {
    return []
  }

  const scores = new Map<string, number>()
  for (const list of lists) {
    if (list.length === 0) {
      continue
    }
    const rarity = 1 / list.length
    for (const id of list) {
      scores.set(id, (scores.get(id) ?? 0) + rarity)
    }
  }

  if (scores.size === 0) {
    return []
  }
  if (scores.size <= cap) {
    return [...scores.keys()]
  }

  return [...scores.entries()]
    .sort((left, right) => {
      const scoreDelta = right[1] - left[1]
      if (scoreDelta !== 0) {
        return scoreDelta
      }
      return left[0].localeCompare(right[0])
    })
    .slice(0, cap)
    .map(([id]) => id)
}

/** 比较两组 token 是否相同（忽略顺序）。 */
export function sameTokenSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  const rightSet = new Set(right)
  return left.every(token => rightSet.has(token))
}

/** 计算 token 增删（用于倒排增量维护）。 */
export function diffTokenSets(
  previous: readonly string[],
  next: readonly string[]
): { added: string[]; removed: string[] } {
  const prevSet = new Set(previous)
  const nextSet = new Set(next)
  const added: string[] = []
  const removed: string[] = []
  for (const token of nextSet) {
    if (!prevSet.has(token)) {
      added.push(token)
    }
  }
  for (const token of prevSet) {
    if (!nextSet.has(token)) {
      removed.push(token)
    }
  }
  return { added, removed }
}
