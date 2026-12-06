/**
 * Arm-RAG-Base：原件字段拼块 + bge-m3 余弦 Top-10；拒答阈值开发集校准。
 * E2 Stage0.4：query embed 计入 latencyMs。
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
  /** 预计算向量（校准阶段）；正式跑时优先用 embedTexts 计入延迟。 */
  queryEmbedding?: number[]
  embedTexts?: (texts: readonly string[], opts?: { bypassCache?: boolean }) => Promise<number[][]>
  /** 查询 embed 后是否全缓存命中（runner 读 embed.state）。 */
  getLastEmbedFullyCached?: () => boolean
  /**
   * E2.1-3：query-only 冷测量——绕过磁盘缓存读路径计时（语料索引仍可暖）。
   * 默认 true。
   */
  queryEmbedBypassCache?: boolean
  abstainThreshold: number
}): Promise<ArmClueOutput> {
  const started = wallClockMs()
  let queryEmbedding = input.queryEmbedding
  let embedCalls = 0
  let cacheHit = false
  const bypass = input.queryEmbedBypassCache !== false
  if (!queryEmbedding) {
    if (!input.embedTexts) throw new Error('rag_base_missing_embed')
    embedCalls = 1
    ;[queryEmbedding] = await input.embedTexts(
      [input.clue.clue],
      bypass ? { bypassCache: true } : undefined
    )
    // bypass 路径视为冷查询（即使写回缓存）
    cacheHit = bypass ? false : input.getLastEmbedFullyCached?.() === true
  } else {
    embedCalls = 1
    cacheHit = input.getLastEmbedFullyCached?.() === true
  }
  const ranked = scoreRagBase(queryEmbedding!, input.docs, 10)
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
    embedCalls,
    error: null,
    cacheHit,
    cacheState: {
      queryEmbedCacheHit: cacheHit,
      parseHostedReuse: 'n/a'
    }
  }
}
