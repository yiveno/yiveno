/**
 * 从校准包 10 候选里用词面重合选出 Top5（模拟检索首屏，再交给 LLM）。
 * 序列化沿用 2B-0 B 方案。
 */

import { serializeDoc } from '../../reranker-2b0/lib/serialize.mjs'

/**
 * @param {string} query
 * @param {{ id: string, doc: object, contentTerms?: string[] }} cand
 */
export function lexicalOverlapScore(query, cand) {
  const q = String(query ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
  const qTokens = new Set(q.split(/\s+/).filter(t => t.length >= 2))
  const text = serializeDoc('B', cand.doc).toLowerCase()
  let score = 0
  for (const t of qTokens) {
    if (text.includes(t)) score += 1
  }
  for (const term of cand.contentTerms ?? []) {
    const t = String(term).toLowerCase()
    if (t && text.includes(t) && q.includes(t)) score += 1.5
  }
  return score
}

/**
 * @param {{ query: string, goldId: string, candidates: any[] }} set
 * @param {number} [k=5]
 */
export function selectTopK(set, k = 5) {
  const ranked = [...set.candidates]
    .map(c => ({
      cand: c,
      score: lexicalOverlapScore(set.query, c)
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return String(a.cand.id).localeCompare(String(b.cand.id))
    })
  const top = ranked.slice(0, k).map(r => r.cand)
  const topIds = new Set(top.map(c => c.id))
  return {
    top,
    rankedScores: ranked.map(r => ({ id: r.cand.id, score: r.score, label: r.cand.label })),
    goldInTopK: topIds.has(set.goldId),
    top1LexicalScore: ranked[0]?.score ?? 0,
    hasStrongLexicalHit: (ranked[0]?.score ?? 0) >= 3
  }
}

/**
 * 顶候选无强词面命中：Top1 词面分 < 3。
 * @param {ReturnType<typeof selectTopK>} sel
 */
export function topLacksStrongLexical(sel) {
  return !sel.hasStrongLexicalHit
}
