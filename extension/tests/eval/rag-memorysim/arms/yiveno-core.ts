/**
 * 诊断臂 Yiveno-Core：fuseHybridMatches + 规则 parse + 真实 bge-m3（user-sim:real 同核）。
 * 只出指标表，不参与决策门。
 * E2 Stage0.4：query embed 计入 latencyMs。
 */

import { fuseHybridMatches } from '@/application/recall/backends/hybrid-recall-backend'
import type { MemoryItem } from '@/core/memory/memory-item'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { RAG_MS_NOW_MS } from '../constants'
import type { ArmClueOutput, FrozenClue } from '../types'
import { wallClockMs } from '../strong-config'

function rankedFromResult(
  result: {
    topPick: { item: { id: string }; score: number } | null
    alsoPossible: { item: { id: string }; score: number }[]
  } | null
): { id: string; score: number }[] {
  if (!result) return []
  const out: { id: string; score: number }[] = []
  if (result.topPick) out.push({ id: result.topPick.item.id, score: result.topPick.score })
  for (const m of result.alsoPossible) out.push({ id: m.item.id, score: m.score })
  return out.slice(0, 10)
}

export async function runYivenoCoreClue(input: {
  clue: FrozenClue
  corpus: readonly MemoryItem[]
  /** 预计算向量；正式跑时优先 embedTexts 计入延迟。 */
  queryVector?: number[]
  embedTexts?: (texts: readonly string[], opts?: { bypassCache?: boolean }) => Promise<number[][]>
  getLastEmbedFullyCached?: () => boolean
  /** E2.1-3：query-only 冷测量；默认 true。 */
  queryEmbedBypassCache?: boolean
}): Promise<ArmClueOutput> {
  const started = wallClockMs()
  try {
    let queryVector = input.queryVector
    let embedCalls = 0
    let cacheHit = false
    const bypass = input.queryEmbedBypassCache !== false
    if (!queryVector) {
      if (!input.embedTexts) throw new Error('yiveno_core_missing_embed')
      embedCalls = 1
      ;[queryVector] = await input.embedTexts(
        [input.clue.clue],
        bypass ? { bypassCache: true } : undefined
      )
      cacheHit = bypass ? false : input.getLastEmbedFullyCached?.() === true
    } else {
      embedCalls = 1
      cacheHit = input.getLastEmbedFullyCached?.() === true
    }
    const parsed = parseRecallClue(input.clue.clue, { nowMs: RAG_MS_NOW_MS })
    const contentTerms = [...(parsed.contentTerms ?? [])]
    const filterClue = contentTerms.join(' ').trim() || parsed.raw
    const fused = await fuseHybridMatches({
      displayClue: input.clue.clue,
      pairClue: input.clue.clue,
      items: [...input.corpus],
      filterClue,
      parsed,
      clueEmbeddingText: input.clue.clue,
      queryVector: queryVector ?? null,
      trace: () => {}
    })
    const ranked = rankedFromResult(fused?.result ?? null)
    const abstain = ranked.length === 0
    return {
      clueId: input.clue.id,
      arm: 'yiveno_core',
      personaId: input.clue.personaId,
      ranked,
      abstain,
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
  } catch (error) {
    return {
      clueId: input.clue.id,
      arm: 'yiveno_core',
      personaId: input.clue.personaId,
      ranked: [],
      abstain: true,
      latencyMs: Math.max(1, Math.round(wallClockMs() - started)),
      llmCalls: 0,
      embedCalls: 0,
      error: error instanceof Error ? error.message : String(error),
      cacheHit: false,
      cacheState: {
        queryEmbedCacheHit: false,
        parseHostedReuse: 'n/a'
      }
    }
  }
}
