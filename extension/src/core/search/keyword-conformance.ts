/**
 * Omnibox / Vault 共用的全字符匹配线路（与 Recall 关键词 Filter 完全独立）。
 *
 * 入选：查询每个可用词项都必须在条目可检索字段中以规范化子串实际出现。
 * 排序：短语连贯 → 标题命中词项数 → 保存时间倒序 → id；Omnibox 档可在入选集内再叠加行为信号。
 *
 * **禁止** import Recall 侧模块（keyword-filter / weights / orchestrate / parse / recall-result）。
 */
import { replaceMarkdownImagesWithAlt } from '@/core/excerpt-format/extract-markdown-images'
import { getAliveNoteBodiesOverride } from '@/core/memory/alive-note-bodies-override'
import type { MemoryItem } from '@/core/memory/memory-item'
import { resolveMemoryItemSavedAtMs } from '@/core/memory/memory-item-saved-at'

/** 排序档：两档入选集相同；仅 Omnibox 可再叠行为信号。 */
export type KeywordConformanceRankProfile = 'vault' | 'omnibox'

/** 可检索字段名（入选与 Explain 共用）。 */
export type KeywordConformanceField =
  'title' | 'textExcerpt' | 'pageTitle' | 'domain' | 'url' | 'note' | 'excerptContext'

export interface KeywordConformanceFieldText {
  field: KeywordConformanceField
  /** 已规范化、可供子串匹配的文本 */
  normalized: string
}

export interface KeywordConformanceMatch {
  item: MemoryItem
  /** 排序用分（越高越靠前；由排序键合成，非 Recall 权重） */
  score: number
  /** 至少命中过一个词项的字段 */
  matchedFields: KeywordConformanceField[]
  /** 整句短语是否在任一字段连贯命中 */
  phraseHit: boolean
  /** 标题类字段命中的词项数 */
  titleTermHits: number
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Unicode 小写 + 空白折叠。 */
export function normalizeKeywordText(raw: string): string {
  return raw.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim()
}

/** host 规范化：小写/空白折叠后去掉前导 www. */
export function normalizeKeywordHost(raw: string): string {
  const normalized = normalizeKeywordText(raw)
  return normalized.replace(/^www\./, '')
}

/**
 * 分词：按空白与标点边界切分。
 * - ASCII 单字母 / 单数字丢弃
 * - 非 ASCII 单字保留
 * - 无空格连续段在切分前已是整体；切分后空串丢弃
 *
 * 亦为 Vault 搜索结果高亮的可用词项源（与入选判定同一词项集）。
 */
export function tokenizeKeywordQuery(raw: string): string[] {
  const normalized = normalizeKeywordText(raw)
  if (!normalized) {
    return []
  }
  const parts = normalized.split(/[\s\p{P}\p{S}]+/u).filter(Boolean)
  const terms: string[] = []
  for (const part of parts) {
    if (part.length === 1) {
      // ASCII 单字母/单数字丢弃；非 ASCII 单字保留
      if (/^[a-z0-9]$/i.test(part)) {
        continue
      }
    }
    terms.push(part)
  }
  return terms
}

/** 从 MemoryItem 抽出可检索字段（仅 Normative 列出的字段）。 */
export function collectKeywordSearchableFields(item: MemoryItem): KeywordConformanceFieldText[] {
  const fields: KeywordConformanceFieldText[] = []
  const seen = new Set<string>()

  const push = (field: KeywordConformanceField, text: string | undefined | null): void => {
    if (!text) {
      return
    }
    const normalized = field === 'domain' ? normalizeKeywordHost(text) : normalizeKeywordText(text)
    if (!normalized) {
      return
    }
    const key = `${field}\0${normalized}`
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    fields.push({ field, normalized })
  }

  const { clues } = item
  // Vault 搜索：有时间轴覆盖时用节点正文（与 Filter 同口径、不双计）
  const override = getAliveNoteBodiesOverride(item)
  if (override != null) {
    for (const entry of override) {
      push('note', entry.body)
    }
  } else {
    push('note', clues.note)
  }

  if (item.type === 'bookmark') {
    push('title', clues.title)
    push('title', item.payload.title)
    push('url', item.payload.url)
    push('url', clues.sourceUrl)
    push('domain', item.payload.domain)
    push('domain', clues.domain)
  } else {
    push('pageTitle', clues.title)
    push('pageTitle', item.payload.pageTitle)
    push('pageTitle', item.payload.sourceLabel)
    push(
      'textExcerpt',
      clues.textExcerpt ? replaceMarkdownImagesWithAlt(clues.textExcerpt) : clues.textExcerpt
    )
    push('textExcerpt', replaceMarkdownImagesWithAlt(item.payload.selectedText))
    push('url', item.payload.sourceUrl)
    push('url', clues.sourceUrl)
    push('domain', item.payload.domain)
    push('domain', clues.domain)
    const contextParts = [item.payload.contextBefore, item.payload.contextAfter]
      .map(part => part?.trim())
      .filter((part): part is string => Boolean(part && part.length > 0))
    if (contextParts.length > 0) {
      push('excerptContext', contextParts.join('\n'))
    }
  }

  return fields
}

function isTitleLikeField(field: KeywordConformanceField): boolean {
  return field === 'title' || field === 'pageTitle'
}

/** 词项是否在字段集中以子串出现；返回命中字段。 */
function fieldsContainingTerm(
  fields: readonly KeywordConformanceFieldText[],
  term: string
): KeywordConformanceField[] {
  const hit = new Set<KeywordConformanceField>()
  for (const entry of fields) {
    if (entry.normalized.includes(term)) {
      hit.add(entry.field)
    }
  }
  return [...hit]
}

function phraseAppearsInFields(
  fields: readonly KeywordConformanceFieldText[],
  phrase: string
): boolean {
  if (!phrase) {
    return false
  }
  return fields.some(entry => entry.normalized.includes(phrase))
}

/** Omnibox 档：入选集内行为信号（打开 / 沉淀 / 近因）；不参与入选。 */
function behaviorRankBonus(item: MemoryItem, nowMs: number): number {
  const openCount = item.clues.openCount ?? 0
  const settledCount = item.clues.settledCount ?? 0
  const openBoost = openCount > 0 ? Math.min(6, Math.floor(Math.log2(openCount + 1) * 2.2)) : 0
  const settledBoost =
    settledCount > 0 ? Math.min(8, Math.floor(Math.log2(settledCount + 1) * 3)) : 0
  let recencyBoost = 0
  const lastOpenedAt = item.clues.lastOpenedAt
  if (lastOpenedAt) {
    const openedMs = Date.parse(lastOpenedAt)
    if (!Number.isNaN(openedMs)) {
      const ageMs = nowMs - openedMs
      if (ageMs >= 0 && ageMs <= 7 * DAY_MS) {
        recencyBoost = 5
      } else if (ageMs >= 0 && ageMs <= 30 * DAY_MS) {
        recencyBoost = 3
      }
    }
  }
  return Math.min(12, openBoost + settledBoost + recencyBoost)
}

/**
 * 全字符匹配入选 + 双档排序。
 * @returns 已排序命中；无可用词项或无命中时为空数组
 */
export function rankMemoryItemsByKeywordConformance(
  items: readonly MemoryItem[],
  rawQuery: string,
  options: {
    profile?: KeywordConformanceRankProfile
    nowMs?: number
  } = {}
): KeywordConformanceMatch[] {
  const query = rawQuery.trim()
  if (!query || items.length === 0) {
    return []
  }

  const terms = tokenizeKeywordQuery(query)
  if (terms.length === 0) {
    return []
  }

  const phrase = normalizeKeywordText(query)
  const profile = options.profile ?? 'vault'
  const nowMs = options.nowMs ?? Date.now()

  const selected: KeywordConformanceMatch[] = []

  for (const item of items) {
    const fields = collectKeywordSearchableFields(item)
    if (fields.length === 0) {
      continue
    }

    const matchedFieldSet = new Set<KeywordConformanceField>()
    let titleTermHits = 0
    let allTermsHit = true

    for (const term of terms) {
      const hitFields = fieldsContainingTerm(fields, term)
      if (hitFields.length === 0) {
        allTermsHit = false
        break
      }
      for (const field of hitFields) {
        matchedFieldSet.add(field)
      }
      if (hitFields.some(isTitleLikeField)) {
        titleTermHits += 1
      }
    }

    if (!allTermsHit) {
      continue
    }

    const phraseHit = phraseAppearsInFields(fields, phrase)
    selected.push({
      item,
      score: 0,
      matchedFields: [...matchedFieldSet],
      phraseHit,
      titleTermHits
    })
  }

  selected.sort((a, b) => {
    if (a.phraseHit !== b.phraseHit) {
      return a.phraseHit ? -1 : 1
    }
    if (a.titleTermHits !== b.titleTermHits) {
      return b.titleTermHits - a.titleTermHits
    }
    if (profile === 'omnibox') {
      const behaviorDelta = behaviorRankBonus(b.item, nowMs) - behaviorRankBonus(a.item, nowMs)
      if (behaviorDelta !== 0) {
        return behaviorDelta
      }
    }
    const aSaved = resolveMemoryItemSavedAtMs(a.item) ?? 0
    const bSaved = resolveMemoryItemSavedAtMs(b.item) ?? 0
    if (aSaved !== bSaved) {
      return bSaved - aSaved
    }
    return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0
  })

  // 合成单调 score，便于调用方按分数展示；不回灌 Recall 权重表
  const n = selected.length
  for (let i = 0; i < n; i += 1) {
    const match = selected[i]!
    match.score = n - i
  }

  return selected
}

/**
 * 仅计算入选集（忽略 profile 排序差异）。
 * Vault / Omnibox 入选口径必须一致时用本函数对拍。
 */
export function selectMemoryItemsByKeywordConformance(
  items: readonly MemoryItem[],
  rawQuery: string
): MemoryItem[] {
  return rankMemoryItemsByKeywordConformance(items, rawQuery, { profile: 'vault' }).map(
    match => match.item
  )
}
