/**
 * 错误记忆线索：从正例确定性变换（五类齐全）。
 * 参考 clue-chain/stage2 逆向出题气质；不并入 stage2 语料。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { UserSimQuery } from '../user-sim/generate'
import { RAG_MS_FALSE_MEMORY_TRANSFORMS, type RagMsFalseMemoryTransform } from './constants'
import { pickIndex, seededRng } from './rng'

const FAKE_AUTHORS = [
  'Chen Wei',
  'Jordan Hale',
  'Priya Nair',
  'Alex Rivera',
  'Morgan Ellis',
  'Sam Okonkwo'
] as const

const FAKE_SOURCES = [
  'medium.com',
  'substack.com',
  'news.ycombinator.com',
  'arxiv.org',
  'dev.to',
  'notion.so'
] as const

export const FALSE_MEMORY_RULES: Record<RagMsFalseMemoryTransform, string> = {
  author_replace:
    '在正例线索中插入或替换作者名：若线索含 about/by/from 结构则改写为错误作者；否则追加 “by <假作者>”。假作者取自闭集 FAKE_AUTHORS，索引 = hash(源线索id)。',
  source_confuse:
    '把线索中的来源/站点暗示换成错误域名（闭集 FAKE_SOURCES），或追加 “I think from <假域>”。禁止使用目标条目真实 domain。',
  time_shift:
    '改写或追加错误时间窗：把 “weeks ago / last month / recently” 换成偏移后的时间说法（+3 或 +8 周），或追加 “from about N weeks ago”。',
  detail_drop:
    '删除线索中最具区分度的名词/方面词（最长非停用词 token），保留主题骨架；若删后过短则退化为 “that thing I saved about <保留主题词>”。',
  weak_assoc:
    '改写为弱相关联想：用同 persona 语料内另一主题条目的主题词，组成 “reminded me of <邻主题> somehow — the one I saved” 类弱联想，目标仍为源正例（错误记忆救援率用）。'
}

const STOP = new Set([
  'the',
  'a',
  'an',
  'that',
  'this',
  'thing',
  'about',
  'i',
  'saved',
  'from',
  'one',
  'page',
  'excerpt',
  'write',
  'up',
  'covering',
  'in',
  'on',
  'of',
  'to',
  'for',
  'and',
  'or',
  'with',
  'my',
  'it',
  'again',
  'need',
  'weeks',
  'ago',
  'about'
])

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

function distinctiveToken(clue: string): string | null {
  const ranked = tokens(clue)
    .filter(t => !STOP.has(t) && t.length >= 4)
    .sort((a, b) => b.length - a.length)
  return ranked[0] ?? null
}

export type FalseMemoryProduct = {
  transform: RagMsFalseMemoryTransform
  clue: string
  sourceClueId: string
  sourceTargetId: string
  sourceQueryType: UserSimQuery['type']
  note: string
}

export function applyFalseMemoryTransform(input: {
  query: UserSimQuery
  transform: RagMsFalseMemoryTransform
  personaId: string
  corpus: readonly MemoryItem[]
  itemTopics: Record<string, string>
}): FalseMemoryProduct {
  const { query, transform, personaId, corpus, itemTopics } = input
  if (!query.targetId) {
    throw new Error(`false_memory_requires_positive:${query.id}`)
  }
  const rng = seededRng(`fm:${personaId}:${query.id}:${transform}`, 20261204)
  const target = corpus.find(i => i.id === query.targetId)
  const realDomain = target?.clues.domain ?? ''
  let clue = query.clue
  let note = ''

  if (transform === 'author_replace') {
    const author = FAKE_AUTHORS[pickIndex(rng, FAKE_AUTHORS.length)]!
    if (/\bby\b/i.test(clue)) {
      clue = clue.replace(/\bby\b.+$/i, `by ${author}`)
    } else {
      clue = `${clue.replace(/[.?!,]*$/, '')} by ${author}`
    }
    note = `author_replace→${author}`
  } else if (transform === 'source_confuse') {
    const candidates = FAKE_SOURCES.filter(d => d !== realDomain)
    const domain = candidates[pickIndex(rng, candidates.length)]!
    if (/\bfrom\b/i.test(clue)) {
      clue = clue.replace(/\bfrom\b\s+\S+/i, `from ${domain}`)
    } else {
      clue = `${clue.replace(/[.?!,]*$/, '')}, I think from ${domain}`
    }
    note = `source_confuse→${domain}`
  } else if (transform === 'time_shift') {
    const weeks = 3 + pickIndex(rng, 6)
    if (/\b\d+\s+weeks?\s+ago\b/i.test(clue)) {
      clue = clue.replace(/\b\d+\s+weeks?\s+ago\b/i, `${weeks} weeks ago`)
    } else if (/\blast month\b|\brecently\b|\ba while back\b/i.test(clue)) {
      clue = clue.replace(
        /\blast month\b|\brecently\b|\ba while back\b/i,
        `about ${weeks} weeks ago`
      )
    } else {
      clue = `${clue.replace(/[.?!,]*$/, '')} from about ${weeks} weeks ago`
    }
    note = `time_shift→${weeks}w`
  } else if (transform === 'detail_drop') {
    const drop = distinctiveToken(clue)
    if (drop) {
      const stripped = clue
        .replace(new RegExp(`\\b${drop}\\b`, 'ig'), '')
        .replace(/\s{2,}/g, ' ')
        .trim()
      clue =
        tokens(stripped).filter(t => !STOP.has(t)).length >= 2
          ? stripped
          : `that thing I saved about ${tokens(clue).find(t => !STOP.has(t) && t !== drop) ?? 'it'}`
      note = `detail_drop→${drop}`
    } else {
      clue = 'that thing I saved a while back'
      note = 'detail_drop→fallback'
    }
  } else {
    // weak_assoc
    const otherTopics = [
      ...new Set(
        corpus
          .filter(i => i.id !== query.targetId)
          .map(i => itemTopics[i.id])
          .filter((t): t is string => Boolean(t) && t !== itemTopics[query.targetId!])
      )
    ]
    const topic =
      otherTopics.length > 0
        ? otherTopics[pickIndex(rng, otherTopics.length)]!
        : 'something unrelated'
    clue = `reminded me of ${topic.replace(/-/g, ' ')} somehow — the one I saved`
    note = `weak_assoc→${topic}`
  }

  return {
    transform,
    clue,
    sourceClueId: query.id,
    sourceTargetId: query.targetId,
    sourceQueryType: query.type,
    note
  }
}

/** 每 persona 从正例轮转生成五类 false-memory（尽量均衡）。 */
export function generateFalseMemoryForPersona(input: {
  personaId: string
  positives: readonly UserSimQuery[]
  corpus: readonly MemoryItem[]
  itemTopics: Record<string, string>
  /** 每类目标条数 */
  perTransform?: number
}): FalseMemoryProduct[] {
  const per = input.perTransform ?? 4
  const rng = seededRng(`fm-pick:${input.personaId}`, 20261204)
  const pool = shuffleCopy(
    input.positives.filter(q => q.targetId && q.type !== 'negative'),
    rng
  )
  const out: FalseMemoryProduct[] = []
  let cursor = 0
  for (const transform of RAG_MS_FALSE_MEMORY_TRANSFORMS) {
    for (let i = 0; i < per; i += 1) {
      if (pool.length === 0) break
      const query = pool[cursor % pool.length]!
      cursor += 1
      out.push(
        applyFalseMemoryTransform({
          query,
          transform,
          personaId: input.personaId,
          corpus: input.corpus,
          itemTopics: input.itemTopics
        })
      )
    }
  }
  return out
}

function shuffleCopy<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = pickIndex(rng, i + 1)
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}
