/**
 * 2B-0 任务二：校准包打分 → ROC / 双阈值灵敏度 / 候选集 R@5 代理。
 * 不碰冻结集 validation-2026-12-07-v2 / E3 holdout。
 *
 * bun ./extension/tests/eval/reranker-2b0/scripts/run-calibration.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  auroc,
  rocCurve,
  scoreQuantiles,
  searchDualThresholds,
  dualThresholdMetrics
} from '../lib/stats.mjs'
import { serializeDoc } from '../lib/serialize.mjs'
import { runReranker, disposeAiEnv, RERANKER_MODEL } from '../lib/ai-client.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const runsDir = resolve(root, 'runs')
mkdirSync(runsDir, { recursive: true })

const pack = JSON.parse(readFileSync(resolve(root, 'fixtures/calibration-pack.json'), 'utf8'))
const SERIAL_MODE = 'B' // 探针若 B 更优则用 B；可被 env 覆盖
const mode = process.env.RERANKER_2B0_SERIAL === 'A' ? 'A' : SERIAL_MODE
const TIMEOUT_MS = 12_000

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms))
}

/**
 * 在候选集上算 R@5 / fmRescue（阈值过滤前后）。
 * @param {{ clueId: string, query: string, band: string|null, goldId: string, candidates: any[] }[]} sets
 * @param {Map<string, number>} scoreByKey queryId::candId → score
 * @param {number | null} tauLow
 */
function candidateMetrics(sets, scoreByKey, tauLow) {
  let hit5 = 0
  let fmHit = 0
  let fmTotal = 0
  let exactKill = 0
  let exactTotal = 0
  let posFalseAbs = 0
  let posTotal = 0

  for (const set of sets) {
    posTotal += 1
    const ranked = set.candidates
      .map(c => {
        const key = `${set.clueId}::${c.id}`
        return { id: c.id, label: c.label, score: scoreByKey.get(key) ?? -Infinity }
      })
      .filter(c => (tauLow == null ? true : c.score >= tauLow))
      .sort((a, b) => b.score - a.score)

    const goldScore = scoreByKey.get(`${set.clueId}::${set.goldId}`)
    const goldDropped = tauLow != null && (goldScore == null || goldScore < tauLow)
    if (goldDropped) posFalseAbs += 1

    if (set.band === 'exact') {
      exactTotal += 1
      if (goldDropped) exactKill += 1
    }
    if (set.band === 'false_memory') {
      fmTotal += 1
      if (!goldDropped && ranked.slice(0, 5).some(r => r.id === set.goldId)) fmHit += 1
    }

    if (!goldDropped && ranked.slice(0, 5).some(r => r.id === set.goldId)) hit5 += 1
  }

  return {
    rAt5: posTotal === 0 ? null : hit5 / posTotal,
    fmRescue: fmTotal === 0 ? null : fmHit / fmTotal,
    exactKillRate: exactTotal === 0 ? null : exactKill / exactTotal,
    posFalseAbsRate: posTotal === 0 ? null : posFalseAbs / posTotal,
    posTotal,
    exactTotal,
    fmTotal
  }
}

async function main() {
  const startedAt = new Date().toISOString()
  console.log(
    `[cal] model=${RERANKER_MODEL} pairs=${pack.pairs.length} sets=${pack.candidateSets.length} serial=${mode}`
  )

  /** 成对打分 */
  /** @type {{ id: string, label: string, band: string|null, score: number|null, latencyMs: number, error: string|null }[]} */
  const pairScores = []
  for (let i = 0; i < pack.pairs.length; i++) {
    const p = pack.pairs[i]
    const text = serializeDoc(mode, p.doc)
    const res = await runReranker(p.query, [text], { topK: 1, timeoutMs: TIMEOUT_MS })
    const score = res.response?.[0]?.score
    pairScores.push({
      id: p.id,
      label: p.label,
      band: p.band,
      quadrant: p.quadrant,
      score: typeof score === 'number' ? score : null,
      latencyMs: res.latencyMs,
      error: res.error ?? null
    })
    if ((i + 1) % 25 === 0) console.log(`[cal] pairs ${i + 1}/${pack.pairs.length}`)
    await sleep(35)
  }

  const labeled = pairScores
    .filter(r => r.score != null)
    .map(r => ({
      score: /** @type {number} */ (r.score),
      label: /** @type {0|1} */ (r.label === 'pos' ? 1 : 0),
      band: r.band
    }))

  const roc = rocCurve(labeled)
  const search = searchDualThresholds(labeled, pack.meta.acceptanceGates)

  // —— 候选集批量 rerank ——
  /** @type {Map<string, number>} */
  const scoreByKey = new Map()
  const sets = pack.candidateSets
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i]
    const texts = set.candidates.map(c => serializeDoc(mode, c.doc))
    const res = await runReranker(set.query, texts, {
      topK: texts.length,
      timeoutMs: TIMEOUT_MS
    })
    for (const row of res.response ?? []) {
      const cand = set.candidates[row.id ?? -1]
      if (!cand || typeof row.score !== 'number') continue
      scoreByKey.set(`${set.clueId}::${cand.id}`, row.score)
    }
    if ((i + 1) % 20 === 0) console.log(`[cal] candidateSets ${i + 1}/${sets.length}`)
    await sleep(50)
  }

  const baselineCand = candidateMetrics(sets, scoreByKey, null)
  const tauLow = search.bestEffort?.tauLow ?? 0.5
  const tauHigh = search.bestEffort?.tauHigh ?? Math.max(tauLow, 0.7)
  const afterCand = candidateMetrics(sets, scoreByKey, tauLow)

  const deltaRAt5Pp =
    baselineCand.rAt5 != null && afterCand.rAt5 != null
      ? (afterCand.rAt5 - baselineCand.rAt5) * 100
      : null
  const deltaPosFalseAbsPp =
    baselineCand.posFalseAbsRate != null && afterCand.posFalseAbsRate != null
      ? (afterCand.posFalseAbsRate - baselineCand.posFalseAbsRate) * 100
      : null
  const fmRescueDropPp =
    baselineCand.fmRescue != null && afterCand.fmRescue != null
      ? (baselineCand.fmRescue - afterCand.fmRescue) * 100
      : null

  const hardNeg = labeled.filter(r => r.label === 0)
  const hardNegAbstainRate =
    hardNeg.length === 0 ? null : hardNeg.filter(r => r.score < tauLow).length / hardNeg.length

  const gates = pack.meta.acceptanceGates
  const gateCheck = {
    exactKill:
      afterCand.exactKillRate == null ? null : afterCand.exactKillRate <= gates.exactKillMax,
    deltaPosFalseAbs:
      deltaPosFalseAbsPp == null ? null : deltaPosFalseAbsPp <= gates.deltaPosFalseAbsMaxPp,
    deltaRAt5: deltaRAt5Pp == null ? null : deltaRAt5Pp >= gates.deltaRAt5MinPp,
    fmRescueDrop: fmRescueDropPp == null ? null : fmRescueDropPp <= gates.fmRescueDropMaxPp,
    hardNegAbstain:
      hardNegAbstainRate == null ? null : hardNegAbstainRate >= gates.hardNegAbstainMin
  }
  const allPass = Object.values(gateCheck).every(v => v === true || v === null)

  // 额外：在候选指标上再扫几个 tau 附近点
  const neighborTaus = [tauLow * 0.8, tauLow, tauLow * 1.1, tauLow * 1.25]
    .filter(t => t > 0 && t < 1)
    .map(t => {
      const m = candidateMetrics(sets, scoreByKey, t)
      const pairM = dualThresholdMetrics(labeled, t, Math.max(t, tauHigh))
      return { tauLow: t, candidate: m, pair: pairM }
    })

  const summary = {
    kind: 'reranker-2b0-calibration-summary',
    startedAt,
    finishedAt: new Date().toISOString(),
    model: RERANKER_MODEL,
    serialMode: mode,
    pairAuroc: auroc(labeled),
    pairQuantiles: {
      pos: scoreQuantiles(labeled.filter(r => r.label === 1).map(r => r.score)),
      neg: scoreQuantiles(labeled.filter(r => r.label === 0).map(r => r.score))
    },
    rocPoints: roc.slice(0, 40),
    dualThresholdSearch: {
      passingCount: search.passingCount,
      gridSize: search.gridSize,
      bestPassing: search.bestPassing,
      bestEffort: search.bestEffort
    },
    candidateBaseline: baselineCand,
    candidateAfter: afterCand,
    recommended: {
      tau_low: tauLow,
      tau_high: tauHigh,
      exactKillRate: afterCand.exactKillRate,
      deltaPosFalseAbsPp,
      deltaRAt5Pp,
      fmRescueDropPp,
      hardNegAbstainRate,
      gateCheck,
      allPass
    },
    neighborTaus,
    fixtureMeta: pack.meta
  }

  const stamp = startedAt.replace(/[:.]/g, '-')
  writeFileSync(
    resolve(runsDir, `calibration-${stamp}.json`),
    JSON.stringify({ summary, pairScores }, null, 2)
  )
  writeFileSync(
    resolve(runsDir, 'latest-calibration.json'),
    JSON.stringify({ summary, pairScores }, null, 2)
  )
  writeFileSync(
    resolve(runsDir, 'latest-calibration-summary.json'),
    JSON.stringify(summary, null, 2)
  )
  console.log('[cal] recommended', summary.recommended)
  await disposeAiEnv()
}

main().catch(async err => {
  console.error(err)
  await disposeAiEnv()
  process.exit(1)
})
