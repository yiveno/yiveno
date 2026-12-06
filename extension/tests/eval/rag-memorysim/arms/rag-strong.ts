/**
 * Arm-RAG-Strong：LLM rewrite/expansion + BM25/Dense RRF Top-30 + LLM listwise rerank Top-5。
 * E2：must_terms 接入检索 queryText；normalizeRerank 池外 ID 白名单丢弃并计数。
 */

import { sortIdsByRrf } from '@/core/recall/hybrid-fusion'
import type { MemoryItem } from '@/core/memory/memory-item'
import { bm25Search, buildBm25Index, type Bm25Index } from '../bm25'
import { cosineSimilarity, ragDocumentText } from '../document-text'
import { RAG_STRONG_RERANK_PROMPT, RAG_STRONG_REWRITE_PROMPT } from '../prompts'
import {
  isInsufficientBalanceError,
  RAG_STRONG_CANDIDATE_TEXT_CHARS,
  RAG_STRONG_CONFIG_ID,
  wallClockMs
} from '../strong-config'
import type { DenseDoc } from './rag-base'
import type { ArmClueOutput, FrozenClue } from '../types'

export type RagStrongIndex = {
  docs: DenseDoc[]
  bm25: Bm25Index
  byId: Map<string, DenseDoc>
}

export async function buildRagStrongIndex(
  corpus: readonly MemoryItem[],
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
): Promise<RagStrongIndex> {
  const texts = corpus.map(ragDocumentText)
  const vectors = await embedTexts(texts)
  const docs: DenseDoc[] = corpus.map((item, i) => ({
    id: item.id,
    text: texts[i]!,
    embedding: vectors[i]!
  }))
  return {
    docs,
    bm25: buildBm25Index(docs.map(d => ({ id: d.id, text: d.text }))),
    byId: new Map(docs.map(d => [d.id, d]))
  }
}

type RewriteResult = {
  rewritten: string
  expansions: string[]
  must_terms: string[]
  abstain_hint?: boolean
}

export async function runRagStrongClue(input: {
  clue: FrozenClue
  index: RagStrongIndex
  embedTexts: (texts: readonly string[], opts?: { bypassCache?: boolean }) => Promise<number[][]>
  completeJson: (
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
    taskKind: string
  ) => Promise<unknown>
  /** 本 clue 是否整行来自缓存（由 runner 在调用前后对比 cache 计数）。 */
  cacheHit?: boolean
}): Promise<ArmClueOutput> {
  const started = wallClockMs()
  let llmCalls = 0
  let embedCalls = 0
  try {
    const rewritePrompt = RAG_STRONG_REWRITE_PROMPT.replace('<<<CLUE>>>', input.clue.clue)
    llmCalls += 1
    const rewrittenRaw = await input.completeJson(
      [{ role: 'user', content: rewritePrompt }],
      'rag_strong_rewrite'
    )
    const rewritten = normalizeRewrite(rewrittenRaw, input.clue.clue)

    // E2 Stage0.2：must_terms 接入检索 queryText
    const queryText = [rewritten.rewritten, ...rewritten.expansions, ...rewritten.must_terms]
      .filter(Boolean)
      .join(' \n ')
    embedCalls += 1
    const [qVec] = await input.embedTexts([queryText])
    const dense = input.index.docs
      .map(d => ({ id: d.id, score: cosineSimilarity(qVec!, d.embedding) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 30)
    const sparse = bm25Search(input.index.bm25, queryText, 30)
    const fusedIds = sortIdsByRrf([dense.map(d => d.id), sparse.map(d => d.id)], 60).slice(0, 30)

    // 截断正文仅为塞进上下文窗；检索仍用全文向量/BM25（非弱化基线）
    const candidates = fusedIds.slice(0, 30).map(id => {
      const doc = input.index.byId.get(id)!
      return { id, text: doc.text.slice(0, RAG_STRONG_CANDIDATE_TEXT_CHARS) }
    })
    const candidateIdSet = new Set(candidates.map(c => c.id))
    const rerankPrompt = RAG_STRONG_RERANK_PROMPT.replace('<<<CLUE>>>', input.clue.clue).replace(
      '<<<CANDIDATES>>>',
      JSON.stringify(candidates)
    )
    llmCalls += 1
    const rerankRaw = await input.completeJson(
      [{ role: 'user', content: rerankPrompt }],
      'rag_strong_rerank'
    )
    const parsed = normalizeRerank(rerankRaw, candidateIdSet)
    const ranked = parsed.abstain
      ? []
      : parsed.ranking.slice(0, 5).map(r => ({ id: r.id, score: r.score }))

    return {
      clueId: input.clue.id,
      arm: 'rag_strong',
      personaId: input.clue.personaId,
      ranked,
      abstain: parsed.abstain || ranked.length === 0,
      latencyMs: Math.max(1, wallClockMs() - started),
      llmCalls,
      embedCalls,
      error: null,
      strongConfigId: RAG_STRONG_CONFIG_ID,
      cacheHit: input.cacheHit === true,
      outOfPoolDiscardCount: parsed.outOfPoolDiscardCount
    }
  } catch (error) {
    // 余额不足必须冒泡停跑，禁止写成 clue 级 error 后继续拼表
    if (isInsufficientBalanceError(error)) throw error
    return {
      clueId: input.clue.id,
      arm: 'rag_strong',
      personaId: input.clue.personaId,
      ranked: [],
      abstain: true,
      latencyMs: Math.max(1, wallClockMs() - started),
      llmCalls,
      embedCalls,
      error: error instanceof Error ? error.message : String(error),
      strongConfigId: RAG_STRONG_CONFIG_ID,
      cacheHit: input.cacheHit === true
    }
  }
}

function normalizeRewrite(raw: unknown, fallback: string): RewriteResult {
  if (!raw || typeof raw !== 'object') {
    return { rewritten: fallback, expansions: [], must_terms: [] }
  }
  const obj = raw as Record<string, unknown>
  const rewritten =
    typeof obj.rewritten === 'string' && obj.rewritten.trim() ? obj.rewritten.trim() : fallback
  const expansions = Array.isArray(obj.expansions)
    ? obj.expansions.filter((x): x is string => typeof x === 'string').slice(0, 8)
    : []
  const must_terms = Array.isArray(obj.must_terms)
    ? obj.must_terms
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 5)
    : []
  return {
    rewritten,
    expansions,
    must_terms,
    abstain_hint: obj.abstain_hint === true
  }
}

/** 导出供契约单测：池外 ID 丢弃。 */
export function normalizeRerank(
  raw: unknown,
  candidateIds?: ReadonlySet<string>
): {
  abstain: boolean
  ranking: { id: string; score: number }[]
  outOfPoolDiscardCount: number
} {
  if (!raw || typeof raw !== 'object')
    return { abstain: true, ranking: [], outOfPoolDiscardCount: 0 }
  const obj = raw as Record<string, unknown>
  const abstain = obj.abstain === true
  let outOfPoolDiscardCount = 0
  const ranking = Array.isArray(obj.ranking)
    ? obj.ranking
        .map(row => {
          if (!row || typeof row !== 'object') return null
          const r = row as Record<string, unknown>
          if (typeof r.id !== 'string') return null
          if (candidateIds && !candidateIds.has(r.id)) {
            outOfPoolDiscardCount += 1
            return null
          }
          const score = typeof r.score === 'number' ? r.score : 0
          return { id: r.id, score }
        })
        .filter((x): x is { id: string; score: number } => x != null)
        .sort((a, b) => b.score - a.score)
    : []
  return { abstain, ranking, outOfPoolDiscardCount }
}
