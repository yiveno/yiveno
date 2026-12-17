/**
 * SANE synopsis 探针：从 MemoryItem 抽取 synopsis 字段（规则侧，零 LLM）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

/** 标题：clues.title → pageTitle / bookmark title。 */
export function itemTitle(item: MemoryItem): string {
  const fromClues = item.clues.title?.trim()
  if (fromClues) return fromClues
  if (item.type === 'bookmark') return item.payload.title
  return item.payload.pageTitle || ''
}

/** 域名：payload.domain 或从 URL 派生。 */
export function itemDomain(item: MemoryItem): string {
  if (item.type === 'bookmark') return item.payload.domain
  if (item.payload.domain) return item.payload.domain
  const url = item.payload.sourceUrl
  if (!url) return ''
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/** 日期：优先 updatedAt。 */
export function itemDate(item: MemoryItem): string {
  return item.updatedAt.slice(0, 10)
}

/** 附注。 */
export function itemNote(item: MemoryItem): string {
  return item.clues.note?.trim() ?? ''
}

/** 摘录正文（书签用 title+url 兜底）。 */
export function itemExcerptText(item: MemoryItem): string {
  if (item.type === 'text_excerpt') {
    return (
      item.clues.textExcerpt?.trim() ||
      item.payload.selectedText?.trim() ||
      item.clues.summary?.trim() ||
      ''
    )
  }
  return item.clues.summary?.trim() || item.payload.title || item.payload.url || ''
}

/**
 * 查询感知摘录：与线索词面重叠最高的一句；无重叠取首句；截断 maxChars。
 */
export function queryAwareExcerpt(clue: string, excerpt: string, maxChars = 120): string {
  const text = excerpt.replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const sentences = splitSentences(text)
  const tokens = tokenizeClue(clue)
  if (tokens.length === 0 || sentences.length === 0) {
    return clip(sentences[0] ?? text, maxChars)
  }
  let best = sentences[0]!
  let bestScore = -1
  for (const sentence of sentences) {
    const lower = sentence.toLowerCase()
    let score = 0
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      best = sentence
    }
  }
  return clip(best, maxChars)
}

function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?。！？])\s+/)
    .map(s => s.trim())
    .filter(Boolean)
  return parts.length > 0 ? parts : [text]
}

function tokenizeClue(clue: string): string[] {
  return clue
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map(t => t.trim())
    .filter(t => t.length >= 2)
}

function clip(s: string, max: number): string {
  if (s.length <= max) return s
  return `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
