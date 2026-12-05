/**
 * Arm-RAG-Base：原件字段拼块 + bge-m3 余弦 Top-10；拒答阈值开发集校准。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { cosineSimilarity, ragDocumentText } from '../document-text'
import type { FrozenClue, ArmClueOutput } from '../types'
import { wallClockMs } from '../strong-config'

export type DenseDoc = {
  id: string
  text: string
  embedding: number[]
}

export async function buildRagBaseIndex(
  corpus: readonly MemoryItem[],
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
): Promise<DenseDoc[]> {
  const texts = corpus.map(ragDocumentText)
  const vectors = await embedTexts(texts)
  return corpus.map((item, i) => ({
    id: item.id,
    text: texts[i]!,
    embedding: vectors[i]!
  }))
}

export function scoreRagBase(
  queryVec: number[],
  docs: readonly DenseDoc[],
  topK = 10
): { id: string; score: number }[] {
  return docs
    .map(d => ({ id: d.id, score: cosineSimilarity(queryVec, d.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
}

/**
 * 开发集校准拒答阈值：在负例 top1 分位数与正例 top1 分位数之间取 F1 最优切点。
 * 仅用开发集；不得触碰留出集。
 */
export function calibrateRagBaseAbstainThreshold(input: {
  positivesTop1: number[]
  negativesTop1: number[]
}): { threshold: number; method: string; details: unknown } {
  const pos = input.positivesTop1.filter(n => Number.isFinite(n))
  const neg = input.negativesTop1.filter(n => Number.isFinite(n))
  if (pos.length === 0 && neg.length === 0) {
    return { threshold: 0.35, method: 'fallback_default', details: { reason: 'empty_scores' } }
  }
  const candidates = [...new Set([...pos, ...neg].map(v => Math.round(v * 1000) / 1000))].sort(
    (a, b) => a - b
  )
  let best = { threshold: 0.35, f1: -1, tp: 0, fp: 0, fn: 0, tn: 0 }
  for (const thr of candidates) {
    // top1 >= thr → 不弃答；否则弃答
    let tp = 0
    let fp = 0
    let fn = 0
    let tn = 0
    for (const s of pos) {
      if (s >= thr) tp += 1
      else fn += 1
    }
    for (const s of neg) {
      if (s >= thr) fp += 1
      else tn += 1
    }
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp)
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn)
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall)
    if (f1 > best.f1) best = { threshold: thr, f1, tp, fp, fn, tn }
  }
  return {
    threshold: best.threshold,
    method: 'dev_f1_on_top1_cosine_grid',
    details: best
  }
}

export async function runRagBaseClue(input: {
  clue: FrozenClue
  docs: readonly DenseDoc[]
  queryEmbedding: number[]
  abstainThreshold: number
}): Promise<ArmClueOutput> {
  const started = wallClockMs()
  const ranked = scoreRagBase(input.queryEmbedding, input.docs, 10)
  const top1 = ranked[0]?.score ?? 0
  const abstain = ranked.length === 0 || top1 < input.abstainThreshold
  return {
    clueId: input.clue.id,
    arm: 'rag_base',
    personaId: input.clue.personaId,
    ranked: abstain ? [] : ranked,
    abstain,
    // 亚毫秒夹到 1，避免 hrtime 整毫秒下记成 0 被当成 invalid 复用行
    latencyMs: Math.max(1, Math.round(wallClockMs() - started)),
    llmCalls: 0,
    embedCalls: 1,
    error: null
  }
}
