/**
 * Arm-Yiveno-Current：内存仓储 stub + HybridRecallBackend.recallWithClue 全管线。
 * 理解层真实 hosted；embedding 真实 bge-m3；framing polish 经 alias 排除。
 * E2 Stage0.4：记录真实 llmCalls 与 understandSource。
 */

import { HybridRecallBackend } from '@/application/recall/backends/hybrid-recall-backend'
import {
  setClueLlmCompleter,
  setClueLlmCompleterDetailed
} from '@/application/recall/clue-llm-completer-registry'
import { createHostedClueUnderstandApiCompleter } from '@/infrastructure/ai/hosted-clue-understand-api-client'
import type { MemoryItem } from '@/core/memory/memory-item'
import { setEvalCorpus } from '../stubs/eval-corpus-store'
import { getEvalRuntime } from '../stubs/eval-runtime'
import type { ArmClueOutput, FrozenClue } from '../types'
import { wallClockMs } from '../strong-config'

const backend = new HybridRecallBackend()

export function installYivenoCurrentCompleter(): void {
  const rt = getEvalRuntime()
  const complete = createHostedClueUnderstandApiCompleter(async () => rt.accessToken, rt.apiBase)
  // 理解层需要 completer；detailed 不注册，减少 framing/计量旁路
  setClueLlmCompleter(complete)
  setClueLlmCompleterDetailed(null)
}

function llmCallsFromUnderstandSource(source: string | undefined): number {
  // llm / rules_fallback：理解层走过 hosted LLM（后者为失败降级）
  if (source === 'llm' || source === 'rules_fallback') return 1
  return 0
}

export async function runYivenoCurrentClue(input: {
  clue: FrozenClue
  corpus: readonly MemoryItem[]
  cacheHit?: boolean
}): Promise<ArmClueOutput> {
  const started = wallClockMs()
  const rt = getEvalRuntime()
  const embedBefore = rt.embedCallCount
  setEvalCorpus(input.corpus)
  try {
    const result = await backend.recallWithClue(input.clue.clue, { entry: 'sidepanel' })
    const ranked: { id: string; score: number }[] = []
    if (result.topPick) {
      ranked.push({ id: result.topPick.item.id, score: result.topPick.score })
    }
    for (const m of result.alsoPossible) {
      ranked.push({ id: m.item.id, score: m.score })
    }
    const sliced = ranked.slice(0, 10)
    const abstain =
      result.outcome === 'no_match' ||
      sliced.length === 0 ||
      result.emptyKind === 'rejected_noise' ||
      result.emptyKind === 'missing_topic' ||
      result.emptyKind === 'vault_empty'

    const understandSource =
      result.pipelineTiming?.understandSource ?? result.understandSource ?? 'unknown'
    const llmCalls = llmCallsFromUnderstandSource(understandSource)

    return {
      clueId: input.clue.id,
      arm: 'yiveno_current',
      personaId: input.clue.personaId,
      ranked: abstain ? [] : sliced,
      abstain,
      latencyMs: Math.max(1, Math.round(wallClockMs() - started)),
      llmCalls,
      embedCalls: Math.max(0, rt.embedCallCount - embedBefore),
      error: null,
      cacheHit: input.cacheHit === true,
      understandSource
    }
  } catch (error) {
    return {
      clueId: input.clue.id,
      arm: 'yiveno_current',
      personaId: input.clue.personaId,
      ranked: [],
      abstain: true,
      latencyMs: Math.max(1, Math.round(wallClockMs() - started)),
      llmCalls: 0,
      embedCalls: Math.max(0, rt.embedCallCount - embedBefore),
      error: error instanceof Error ? error.message : String(error),
      cacheHit: input.cacheHit === true
    }
  }
}
