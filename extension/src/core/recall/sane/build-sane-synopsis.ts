/**
 * SANE synopsis 规则生成：类型 / 域名 / 日期 / 标题 / 附注 / 查询感知摘录。
 * 不给原生分与 RRF 序；喂 LLM 前由调用方洗牌去锚定。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { RecallMatch } from '@/core/recall/recall-result'
import type { SaneSynopsisCandidate } from '@/core/recall/sane/sane-types'

/** 摘录感知窗口默认字数（与探针一致）。 */
export const SANE_EXCERPT_MAX_CHARS = 120

/** 标题截断。 */
const TITLE_MAX = 160

/** 附注截断。 */
const NOTE_MAX = 120

/** 从 MemoryItem 抽 synopsis 字段。 */
export function extractSaneItemFields(item: MemoryItem): Omit<SaneSynopsisCandidate, 'id'> {
  return {
    type: item.type,
    domain: itemDomain(item),
    date: item.updatedAt.slice(0, 10),
    title: itemTitle(item),
    note: item.clues.note?.trim() ?? '',
    excerpt: itemExcerptText(item)
  }
}

/** RecallMatch 池 → synopsis 候选（保序；调用方再洗牌）。 */
export function matchesToSaneCandidates(matches: readonly RecallMatch[]): SaneSynopsisCandidate[] {
  return matches.map(match => ({
    id: match.item.id,
    ...extractSaneItemFields(match.item)
  }))
}

/**
 * 查询感知摘录：与线索词面重叠最高的一句；无重叠取首句。
 */
export function queryAwareExcerpt(
  clue: string,
  excerpt: string,
  maxChars = SANE_EXCERPT_MAX_CHARS
): string {
  const text = String(excerpt || '')
    .replace(/\s+/g, ' ')
    .trim()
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

/** 单行 synopsis（短序号 1-based）。 */
export function formatSaneSynopsisLine(
  cand: SaneSynopsisCandidate,
  clue: string,
  shortIdx: number
): string {
  const excerpt = queryAwareExcerpt(clue, cand.excerpt, SANE_EXCERPT_MAX_CHARS)
  const note = cand.note.trim()
  const parts = [
    `[${shortIdx}]`,
    `type=${cand.type}`,
    `domain=${cand.domain || '-'}`,
    `date=${cand.date || '-'}`,
    `title=${clip(cand.title || '', TITLE_MAX)}`
  ]
  if (note) parts.push(`note=${clip(note, NOTE_MAX)}`)
  parts.push(`excerpt=${excerpt || '-'}`)
  return parts.join(' | ')
}

/**
 * 构造 hosted LLM messages + 短序号↔真实 id 映射。
 * system 前缀/锚行须与 Worker `hosted-system-prompts` 指纹逐字一致。
 */
export function buildSaneSynopsisMessages(
  clue: string,
  candidates: readonly SaneSynopsisCandidate[]
): {
  messages: Array<{ role: 'system' | 'user'; content: string }>
  idMap: Record<string, string>
  reverseMap: Record<string, string>
  candidateIds: string[]
} {
  const idMap: Record<string, string> = {}
  const reverseMap: Record<string, string> = {}
  const lines = candidates.map((c, i) => {
    const shortIdx = String(i + 1)
    idMap[shortIdx] = c.id
    reverseMap[c.id] = shortIdx
    return formatSaneSynopsisLine(c, clue, i + 1)
  })

  const system = [
    'You are a retrieval reranker for a personal saved-items vault.',
    'Given a user clue and a numbered candidate list (metadata + short excerpts),',
    'select an ordered top-5 of the most relevant candidates, or abstain.',
    'Output STRICT JSON only with this schema:',
    '{"selectedIds":["1","2","3"],"abstain":false} or {"selectedIds":[],"abstain":true}',
    'Rules:',
    '- selectedIds must be candidate numbers from the list only (as strings).',
    '- Prefer items whose title/note/excerpt match the clue intent.',
    '- If nothing is plausibly relevant, set abstain=true and selectedIds=[].',
    '- Do not invent numbers. Do not include scores or explanations.'
  ].join('\n')

  const user = [`Clue: ${clue}`, '', 'Candidates:', ...lines, '', 'Return JSON now.'].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    idMap,
    reverseMap,
    candidateIds: candidates.map(c => c.id)
  }
}

/** Fisher-Yates 洗牌（去锚定呈现；可注入 rng 便于测）。 */
export function shuffleSaneCandidates<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = out[i]!
    out[i] = out[j]!
    out[j] = tmp
  }
  return out
}

function itemTitle(item: MemoryItem): string {
  const fromClues = item.clues.title?.trim()
  if (fromClues) return fromClues
  if (item.type === 'bookmark') return item.payload.title
  return item.payload.pageTitle || ''
}

function itemDomain(item: MemoryItem): string {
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

function itemExcerptText(item: MemoryItem): string {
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

function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?。！？])\s+/)
    .map(s => s.trim())
    .filter(Boolean)
  return parts.length > 0 ? parts : [text]
}

function tokenizeClue(clue: string): string[] {
  return String(clue)
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map(t => t.trim())
    .filter(t => t.length >= 2)
}

function clip(s: string, max: number): string {
  if (s.length <= max) return s
  return `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
