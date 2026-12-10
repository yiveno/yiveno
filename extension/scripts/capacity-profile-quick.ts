/**
 * 短剖析：打印 keyword/cosine/fusion 分段均值。
 * CAPACITY_QUICK_N 默认 20（1k）与 10（design）。
 */

import { generateCapacityClueSet } from '../tests/eval/capacity/clue-generate'
import { generateCapacityCorpus } from '../tests/eval/capacity/corpus-generate'
import {
  buildCapacityLadderIndex,
  runCapacityRecallCase
} from '../tests/eval/capacity/hybrid-runner'
import { capacityLog, capacityStageEnd, capacityStageStart } from '../tests/eval/capacity/progress'
import type { CapacityLadderId } from '../tests/eval/capacity/constants'

function avg(nums: number[]): number {
  if (nums.length === 0) return 0
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

function profileLadder(ladderId: CapacityLadderId, clueN: number): void {
  const started = capacityStageStart(`quick-profile ${ladderId}`)
  const corpus = generateCapacityCorpus({ ladderId })
  const clues = generateCapacityClueSet(corpus).recall.slice(0, clueN)
  const index = buildCapacityLadderIndex(corpus.items)
  const keyword: number[] = []
  const cosine: number[] = []
  const fusion: number[] = []
  const total: number[] = []
  for (let i = 0; i < clues.length; i += 1) {
    const out = runCapacityRecallCase({ clue: clues[i]!, index })
    keyword.push(out.latency.keywordMs)
    cosine.push(out.latency.cosineMs)
    fusion.push(out.latency.fusionMs)
    total.push(out.latency.totalMs)
    if ((i + 1) % 5 === 0 || i + 1 === clues.length) {
      capacityLog(`quick ${ladderId}`, { done: i + 1, total: clues.length })
    }
  }
  capacityLog(`分段均值 · ${ladderId}`, {
    n: clues.length,
    itemCount: corpus.items.length,
    avgTotalMs: Math.round(avg(total) * 10) / 10,
    avgKeywordMs: Math.round(avg(keyword) * 10) / 10,
    avgCosineMs: Math.round(avg(cosine) * 10) / 10,
    avgFusionMs: Math.round(avg(fusion) * 10) / 10,
    keywordShare: Math.round((avg(keyword) / Math.max(1e-9, avg(total))) * 1000) / 1000,
    cosineShare: Math.round((avg(cosine) / Math.max(1e-9, avg(total))) * 1000) / 1000,
    fusionShare: Math.round((avg(fusion) / Math.max(1e-9, avg(total))) * 1000) / 1000
  })
  capacityStageEnd(`quick-profile ${ladderId}`, started)
}

export async function runCapacityProfileQuickCli(): Promise<void> {
  const n1k = Number(process.env.CAPACITY_QUICK_N_1K ?? 20)
  const nDesign = Number(process.env.CAPACITY_QUICK_N_DESIGN ?? 10)
  capacityLog('quick profile 开始', { n1k, nDesign })
  profileLadder('baseline_1k', n1k)
  profileLadder('design', nDesign)
  capacityLog('quick profile 结束')
}
