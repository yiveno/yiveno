/**
 * 2B-1：条件 LLM 裁决离线探针（校准包 200 候选集 × Top5）。
 * 不接生产；不碰冻结集 validation-2026-12-07-v2 / E3 holdout。
 *
 * bun ./extension/tests/eval/llm-adjudicate-2b1/scripts/run-adjudicate.mjs
 * LLM_ADJ_2B1_LIMIT=5 冒烟；LLM_ADJ_2B1_CONCURRENCY=4 并发。
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadProbeEnv, repoRoot } from '../lib/load-env.mjs'
import { buildAdjudicationMessages } from '../lib/prompt.mjs'
import { extractJsonObject, validateAdjudication } from '../lib/schema.mjs'
import { completeJson, estimateCostUsd, DEFAULT_MODEL } from '../lib/deepseek.mjs'
import { selectTopK } from '../lib/select-top5.mjs'
import { computeMetrics } from '../lib/metrics.mjs'
import { simulateConditionalTrigger, shouldTrigger } from '../lib/trigger-sim.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const runsDir = resolve(root, 'runs')
mkdirSync(runsDir, { recursive: true })

loadProbeEnv()

const packPath = resolve(
  repoRoot,
  'extension/tests/eval/reranker-2b0/fixtures/calibration-pack.json'
)
const pack = JSON.parse(readFileSync(packPath, 'utf8'))

const LIMIT = Number(process.env.LLM_ADJ_2B1_LIMIT ?? 0) || 0
const CONCURRENCY = Math.max(1, Number(process.env.LLM_ADJ_2B1_CONCURRENCY ?? 4))
const TOP_K = 5
const TIMEOUT_MS = Number(process.env.LLM_ADJ_2B1_TIMEOUT_MS ?? 45_000)

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms))
}

/**
 * @template T
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<void>} worker
 */
async function mapPool(items, concurrency, worker) {
  let next = 0
  async function run() {
    while (next < items.length) {
      const i = next
      next += 1
      await worker(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()))
}

async function main() {
  const startedAt = new Date().toISOString()
  const sets = LIMIT > 0 ? pack.candidateSets.slice(0, LIMIT) : pack.candidateSets
  console.log(
    `[2b1] model=${DEFAULT_MODEL} sets=${sets.length}/${pack.candidateSets.length} topK=${TOP_K} concurrency=${CONCURRENCY}`
  )

  /** @type {any[]} */
  const results = new Array(sets.length)
  let networkCalls = 0
  let promptTokens = 0
  let completionTokens = 0

  await mapPool(sets, CONCURRENCY, async (set, index) => {
    const sel = selectTopK(set, TOP_K)
    const built = buildAdjudicationMessages({
      clue: set.query,
      candidates: sel.top
    })
    const labels = Object.fromEntries(sel.top.map(c => [c.id, c.label]))
    const call = await completeJson(built.messages, { timeoutMs: TIMEOUT_MS })
    networkCalls += 1
    if (typeof call.promptTokens === 'number') promptTokens += call.promptTokens
    if (typeof call.completionTokens === 'number') completionTokens += call.completionTokens

    /** @type {any} */
    const row = {
      clueId: set.clueId,
      band: set.band,
      goldId: set.goldId,
      goldInTopK: sel.goldInTopK,
      topIds: sel.top.map(c => c.id),
      top1LexicalScore: sel.top1LexicalScore,
      hasStrongLexicalHit: sel.hasStrongLexicalHit,
      triggerPreview: shouldTrigger(set),
      nonce: built.nonce,
      latencyMs: call.latencyMs,
      promptTokens: call.promptTokens,
      completionTokens: call.completionTokens,
      model: call.model,
      degraded: false,
      degradeReason: null,
      verdict: null,
      judgments: {},
      labels,
      verdictConsistent: null,
      rawTextPreview: null
    }

    if (!call.ok || !call.text) {
      row.degraded = true
      row.degradeReason = call.error ?? 'call_failed'
      results[index] = row
      if ((index + 1) % 20 === 0 || index + 1 === sets.length) {
        console.log(`[2b1] ${index + 1}/${sets.length} (degraded=${row.degradeReason})`)
      }
      return
    }

    try {
      const parsed = extractJsonObject(call.text)
      const validated = validateAdjudication(parsed, built.candidateIds)
      if (!validated.ok) {
        row.degraded = true
        row.degradeReason = validated.error
        row.rawTextPreview = call.text.slice(0, 400)
      } else {
        row.verdict = validated.value.verdict
        row.verdictConsistent = validated.value.verdictConsistent
        row.judgments = Object.fromEntries(validated.value.candidates.map(c => [c.id, c.judgment]))
        row.reasons = Object.fromEntries(validated.value.candidates.map(c => [c.id, c.reason]))
      }
    } catch (err) {
      row.degraded = true
      row.degradeReason = err instanceof Error ? err.message : String(err)
      row.rawTextPreview = call.text.slice(0, 400)
    }

    results[index] = row
    if ((index + 1) % 20 === 0 || index + 1 === sets.length) {
      console.log(
        `[2b1] ${index + 1}/${sets.length} verdict=${row.verdict ?? 'degraded'} latencyMs=${row.latencyMs}`
      )
    }
    // 轻微让步，降低突发限流
    await sleep(40)
  })

  /** @type {import('../lib/metrics.mjs').AdjudicatedSet[]} */
  const metricRows = results.map(r => ({
    clueId: r.clueId,
    band: r.band,
    goldId: r.goldId,
    goldInTopK: r.goldInTopK,
    degraded: r.degraded,
    verdict: r.verdict,
    judgments: r.judgments,
    labels: r.labels,
    latencyMs: r.latencyMs
  }))

  const metrics = computeMetrics(metricRows, {
    exactKillMax: pack.meta?.acceptanceGates?.exactKillMax ?? 0.01,
    hardNegAbstainMin: pack.meta?.acceptanceGates?.hardNegAbstainMin ?? 0.65,
    vagueFmRetainMin: 0.98
  })

  const triggerSim = simulateConditionalTrigger(metricRows, sets)
  const costUsd = estimateCostUsd({ promptTokens, completionTokens })

  const finishedAt = new Date().toISOString()
  const summary = {
    kind: 'llm-adjudicate-2b1-summary',
    startedAt,
    finishedAt,
    model: DEFAULT_MODEL,
    serialMode: 'B',
    topK: TOP_K,
    setCount: sets.length,
    limit: LIMIT || null,
    frozenSetsUntouched: ['validation-2026-12-07-v2', 'E3-holdout'],
    usage: {
      networkCalls,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      costUsdEstimate: Number(costUsd.toFixed(6)),
      priceNote: 'approx deepseek chat public rates; flash may be lower'
    },
    metrics,
    triggerSim: {
      triggerRate: triggerSim.triggerRate,
      triggerCount: triggerSim.triggerCount,
      total: triggerSim.total,
      triggeredLatency: triggerSim.triggeredLatency,
      alwaysOnGates: triggerSim.alwaysOn.gateCheck,
      conditionalGates: triggerSim.conditional.gateCheck,
      alwaysOn: {
        hardNegAbstainRate: triggerSim.alwaysOn.hardNegAbstainRate,
        exactKillRate: triggerSim.alwaysOn.exactKillRate,
        vagueRetain: triggerSim.alwaysOn.vagueRetain,
        fmRetain: triggerSim.alwaysOn.fmRetain,
        noneFalseRateOnGoldInTop: triggerSim.alwaysOn.noneFalseRateOnGoldInTop
      },
      conditional: {
        hardNegAbstainRate: triggerSim.conditional.hardNegAbstainRate,
        exactKillRate: triggerSim.conditional.exactKillRate,
        vagueRetain: triggerSim.conditional.vagueRetain,
        fmRetain: triggerSim.conditional.fmRetain,
        noneFalseRateOnGoldInTop: triggerSim.conditional.noneFalseRateOnGoldInTop
      },
      recommended: triggerSim.recommended
    },
    decisionHint: null,
    fixtureMeta: {
      kind: pack.meta?.kind,
      seed: pack.meta?.seed,
      acceptanceGates: pack.meta?.acceptanceGates,
      distributionGap: pack.meta?.distributionGap
    }
  }

  // 三选一草稿（最终以实测门为准，写进审计）
  const g = metrics.gateCheck
  if (g.allPass || (g.exactKill && g.hardNegAbstain && g.vagueRetain && g.fmRetain)) {
    summary.decisionHint = 'wire_conditional_to_prod'
  } else if ((metrics.hardNegAbstainRate ?? 0) >= 0.5 && (metrics.exactKillRate ?? 1) <= 0.05) {
    summary.decisionHint = 'retune_prompt_or_k_and_reprobe'
  } else {
    summary.decisionHint = 'abandon_llm_adjudicate_soft_present'
  }

  const stamp = startedAt.replace(/[:.]/g, '-')
  const payload = { summary, results }
  // 完整 dump 仅本地（常 >2MiB，pre-commit 拒收）；入库用 summary + slim
  writeFileSync(resolve(runsDir, `adjudicate-${stamp}.json`), JSON.stringify(payload, null, 2))
  writeFileSync(resolve(runsDir, 'latest-adjudicate.json'), JSON.stringify(payload, null, 2))
  writeFileSync(
    resolve(runsDir, 'latest-adjudicate-summary.json'),
    JSON.stringify(summary, null, 2)
  )
  const slim = {
    summary,
    results: results.map(r => ({
      clueId: r.clueId,
      band: r.band,
      goldId: r.goldId,
      goldInTopK: r.goldInTopK,
      topIds: r.topIds,
      top1LexicalScore: r.top1LexicalScore,
      hasStrongLexicalHit: r.hasStrongLexicalHit,
      latencyMs: r.latencyMs,
      promptTokens: r.promptTokens,
      completionTokens: r.completionTokens,
      degraded: r.degraded,
      degradeReason: r.degradeReason,
      verdict: r.verdict,
      judgments: r.judgments,
      labels: r.labels,
      verdictConsistent: r.verdictConsistent
    }))
  }
  writeFileSync(resolve(runsDir, 'latest-adjudicate-slim.json'), JSON.stringify(slim, null, 2))

  console.log('[2b1] metrics', JSON.stringify(metrics, null, 2))
  console.log('[2b1] trigger', JSON.stringify(summary.triggerSim, null, 2))
  console.log('[2b1] usage', summary.usage)
  console.log('[2b1] decisionHint', summary.decisionHint)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
