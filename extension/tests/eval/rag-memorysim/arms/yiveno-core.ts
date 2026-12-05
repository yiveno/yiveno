/**
 * 诊断臂 Yiveno-Core：fuseHybridMatches + 规则 parse + 真实 bge-m3（user-sim:real 同核）。
 * 只出指标表，不参与决策门。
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
  queryVector: number[]
}): Promise<ArmClueOutput> {
  const started = wallClockMs()
  try {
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
      queryVector: input.queryVector,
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
      embedCalls: 1,
      error: null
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
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
