/**
 * 裁决候选序列化（对齐 2B-0/2B-1 方案 B）：标题 + 命中滑窗 + 附注，合计约 450 字。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { formatSavedTitleForUserDisplay } from '@/core/recall/clue-plain-url'
import type { RecallMatch } from '@/core/recall/recall-result'

const SERIALIZE_CAP = 450
const HIT_FALLBACK_LEN = 280
const HIT_WINDOW_RADIUS = 110

/** 从线索抽 ≥2 字 token（词面重合计分与滑窗共用）。 */
export function tokenizeClueForLexical(clue: string): string[] {
  const normalized = String(clue ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
  return [...new Set(normalized.split(/\s+/).filter(t => t.length >= 2))]
}

/** 在正文中围绕首个命中 token 取滑窗；无命中则截前缀。 */
export function extractHitWindow(body: string, clueTokens: readonly string[]): string {
  const text = String(body ?? '')
  if (!text.trim()) {
    return ''
  }
  const lower = text.toLowerCase()
  let hitAt = -1
  for (const token of clueTokens) {
    const idx = lower.indexOf(token)
    if (idx >= 0 && (hitAt < 0 || idx < hitAt)) {
      hitAt = idx
    }
  }
  if (hitAt < 0) {
    return text.slice(0, HIT_FALLBACK_LEN)
  }
  const start = Math.max(0, hitAt - HIT_WINDOW_RADIUS)
  const end = Math.min(text.length, hitAt + HIT_WINDOW_RADIUS + 20)
  return text.slice(start, end)
}

/** MemoryItem → 裁决用标题 / 正文 / 附注。 */
export function extractAdjudicateDocFields(item: MemoryItem): {
  title: string
  body: string
  note: string
} {
  const note = item.clues.note?.trim() ?? ''
  if (item.type === 'bookmark') {
    return {
      title: formatSavedTitleForUserDisplay(item.payload.title, item.payload.url),
      body: [item.payload.title, item.payload.url, item.payload.domain].filter(Boolean).join(' '),
      note
    }
  }
  const title = (item.clues.title ?? item.payload.pageTitle ?? '').trim()
  const body = (item.clues.textExcerpt ?? item.payload.selectedText ?? '').trim()
  return { title, body, note }
}

/**
 * 方案 B 序列化：Title / Hit / Note 行，截到 450 字。
 */
export function serializeAdjudicateCandidateText(
  item: MemoryItem,
  clueTokens: readonly string[]
): string {
  const fields = extractAdjudicateDocFields(item)
  const hit = extractHitWindow(fields.body, clueTokens) || fields.body.slice(0, HIT_FALLBACK_LEN)
  const parts: string[] = []
  if (fields.title) {
    parts.push(`Title: ${fields.title}`)
  }
  if (hit) {
    parts.push(`Hit: ${hit}`)
  }
  if (fields.note) {
    parts.push(`Note: ${fields.note}`)
  }
  return parts.join('\n').slice(0, SERIALIZE_CAP)
}

/** 契合重排紧凑序列化：Title / Snippet / Note，截到 280 字（Top12 窗口）。 */
const FIT_SERIALIZE_CAP = 280
const FIT_SNIPPET_LEN = 160

export function serializeFitCandidateText(item: MemoryItem): string {
  const fields = extractAdjudicateDocFields(item)
  // summary 置顶 + domain；避免 title+长 URL 挤占 160 字截成空（纠错八）
  const summary = item.type === 'bookmark' ? (item.clues.summary?.trim() ?? '') : ''
  const snippetSource = summary
    ? [summary, item.type === 'bookmark' ? String(item.payload.domain ?? '').trim() : '']
        .filter(Boolean)
        .join(' ')
    : fields.body
  const snippet = snippetSource.slice(0, FIT_SNIPPET_LEN)
  const parts: string[] = []
  if (fields.title) {
    parts.push(`Title: ${fields.title}`)
  }
  if (snippet) {
    parts.push(`Snippet: ${snippet}`)
  }
  if (fields.note) {
    parts.push(`Note: ${fields.note}`)
  }
  return parts.join('\n').slice(0, FIT_SERIALIZE_CAP)
}

/** Top1 相对线索的词面命中数（token 出现在序列化正文中计 1）。 */
export function countTop1LexicalHits(clue: string, topMatch: RecallMatch | null): number {
  if (!topMatch) {
    return 0
  }
  const tokens = tokenizeClueForLexical(clue)
  if (tokens.length === 0) {
    return 0
  }
  const text = serializeAdjudicateCandidateText(topMatch.item, tokens).toLowerCase()
  let score = 0
  for (const token of tokens) {
    if (text.includes(token)) {
      score += 1
    }
  }
  return score
}

/** 强词面门槛：Top1 词面命中 ≥ 3。 */
export const STRONG_LEXICAL_HIT_MIN = 3
