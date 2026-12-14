/**
 * 2B-0 任务一：P1 schema/标度 + P3 四象限 / 延迟 / 序列化 A/B。
 * 直调 Worker env.AI.run(@cf/baai/bge-reranker-base)；不接生产管线。
 *
 * bun ./extension/tests/eval/reranker-2b0/scripts/run-probe.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { auroc, percentile, scoreQuantiles } from '../lib/stats.mjs'
import { serializeDoc } from '../lib/serialize.mjs'
import { runReranker, disposeAiEnv, RERANKER_MODEL } from '../lib/ai-client.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const runsDir = resolve(root, 'runs')
mkdirSync(runsDir, { recursive: true })

const fixture = JSON.parse(readFileSync(resolve(root, 'fixtures/probe-quadrants.json'), 'utf8'))
const pairs = fixture.pairs

const TIMEOUT_MS = 12_000
const LATENCY_BURSTS = 12
const K_VALUES = [10, 20, 30]

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms))
}

async function scorePair(pair, mode) {
  const text = serializeDoc(mode, pair.doc)
  const res = await runReranker(pair.query, [text], { topK: 1, timeoutMs: TIMEOUT_MS })
  const score = res.response?.[0]?.score
  return {
    id: pair.id,
    quadrant: pair.quadrant,
    label: pair.label,
    band: pair.band,
    mode,
    score: typeof score === 'number' ? score : null,
    latencyMs: res.latencyMs,
    timedOut: res.timedOut,
    error: res.error ?? null,
    rawResponse: res.response ?? null,
    meta: res.meta ?? null,
    textLen: text.length,
    longExcerpt: pair.meta?.longExcerpt === true,
    theme: pair.meta?.theme ?? null
  }
}

function summarizeScores(rows) {
  const pos = rows.filter(r => r.label === 'pos' && r.score != null).map(r => r.score)
  const neg = rows.filter(r => r.label === 'hard_neg' && r.score != null).map(r => r.score)
  const labeled = rows
    .filter(r => r.score != null)
    .map(r => ({ score: r.score, label: /** @type {0|1} */ (r.label === 'pos' ? 1 : 0) }))
  return {
    auroc: auroc(labeled),
    pos: scoreQuantiles(pos),
    neg: scoreQuantiles(neg),
    nScored: labeled.length,
    nError: rows.filter(r => r.score == null).length
  }
}

async function main() {
  const startedAt = new Date().toISOString()
  console.log(`[probe] model=${RERANKER_MODEL} pairs=${pairs.length} start=${startedAt}`)

  // —— P1 schema 样例（单次）——
  const schemaSample = await runReranker(
    'songs that ease anxiety',
    [
      'Gentle playlist of acoustic songs that ease anxiety.',
      'Neural pressure clinical notes; songs as metaphor only.'
    ],
    { topK: 2, timeoutMs: TIMEOUT_MS }
  )

  const scoreValues = (schemaSample.response ?? [])
    .map(r => r.score)
    .filter(s => typeof s === 'number')
  const scoreScale = {
    observedMin: scoreValues.length ? Math.min(...scoreValues) : null,
    observedMax: scoreValues.length ? Math.max(...scoreValues) : null,
    // CF 文档：可经 sigmoid 映到 [0,1]；实测若已落 [0,1] 则视为已后处理
    inferred:
      scoreValues.length &&
      scoreValues.every(s => s >= 0 && s <= 1) &&
      scoreValues.some(s => s > 0 && s < 1)
        ? 'likely_post_sigmoid_unit_interval'
        : scoreValues.some(s => s < 0 || s > 1)
          ? 'raw_or_unbounded_logit_like'
          : 'unknown',
    inputSchema: {
      query: 'string required',
      contexts: [{ text: 'string' }],
      top_k: 'optional int'
    },
    outputSchema: {
      response: [{ id: 'context index', score: 'number' }],
      meta: 'cost/neurons optional'
    },
    sample: schemaSample
  }
  console.log('[probe] scoreScale', scoreScale.inferred, {
    min: scoreScale.observedMin,
    max: scoreScale.observedMax
  })

  // —— 四象限 × 序列化 A/B ——
  /** @type {Awaited<ReturnType<typeof scorePair>>[]} */
  const scored = []
  for (const mode of /** @type {const} */ (['A', 'B'])) {
    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i]
      const row = await scorePair(pair, mode)
      scored.push(row)
      if ((i + 1) % 20 === 0) {
        console.log(`[probe] mode=${mode} ${i + 1}/${pairs.length}`)
      }
      // 轻限流，避免 Workers AI 打满
      await sleep(40)
    }
  }

  const byModeQuadrant = {}
  for (const mode of ['A', 'B']) {
    byModeQuadrant[mode] = {}
    for (const q of ['en_en', 'zh_zh', 'zh_en', 'mixed']) {
      const rows = scored.filter(r => r.mode === mode && r.quadrant === q)
      byModeQuadrant[mode][q] = summarizeScores(rows)
    }
    byModeQuadrant[mode].all = summarizeScores(scored.filter(r => r.mode === mode))
  }

  // 跨语种漂移：同主题 ZH→EN 正例均分 vs EN→EN / ZH→ZH
  const drift = {}
  for (const mode of ['A', 'B']) {
    const take = (q, label) =>
      scored
        .filter(r => r.mode === mode && r.quadrant === q && r.label === label && r.score != null)
        .map(r => r.score)
    drift[mode] = {
      posMean_en_en: percentile(take('en_en', 'pos'), 50),
      posMean_zh_zh: percentile(take('zh_zh', 'pos'), 50),
      posMean_zh_en: percentile(take('zh_en', 'pos'), 50),
      posMean_mixed: percentile(take('mixed', 'pos'), 50),
      negMean_zh_en: percentile(take('zh_en', 'hard_neg'), 50),
      note: '用 p50 作漂移读数；非因果估计'
    }
  }

  // 心情歌 vs 神经压迫专项
  const moodNeural = scored.filter(
    r => r.theme === 'mood_vs_neural' || (r.id.includes('neg-001') && r.quadrant !== 'mixed')
  )

  // —— 延迟：K=10/20/30 连发 ——
  const latencyTable = {}
  const fillerDocs = pairs.slice(0, 40).map(p => serializeDoc('B', p.doc))
  for (const K of K_VALUES) {
    const latencies = []
    let timeouts = 0
    let errors = 0
    for (let b = 0; b < LATENCY_BURSTS; b++) {
      const texts = []
      for (let i = 0; i < K; i++) {
        texts.push(fillerDocs[(b * K + i) % fillerDocs.length])
      }
      const res = await runReranker(`latency burst K=${K} #${b}`, texts, {
        topK: K,
        timeoutMs: TIMEOUT_MS
      })
      latencies.push(res.latencyMs)
      if (res.timedOut) timeouts += 1
      if (res.error && !res.timedOut) errors += 1
      await sleep(80)
    }
    latencyTable[`K${K}`] = {
      bursts: LATENCY_BURSTS,
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      timeoutRate: timeouts / LATENCY_BURSTS,
      errorRate: errors / LATENCY_BURSTS,
      timeoutMs: TIMEOUT_MS,
      samples: latencies
    }
    console.log(`[probe] latency K=${K}`, latencyTable[`K${K}`])
  }

  const summary = {
    kind: 'reranker-2b0-probe-summary',
    startedAt,
    finishedAt: new Date().toISOString(),
    model: RERANKER_MODEL,
    scoreScale,
    byModeQuadrant,
    crossLingualDrift: drift,
    moodVsNeuralSample: moodNeural.slice(0, 12),
    latency: latencyTable,
    serializationCompare: {
      aurocA: byModeQuadrant.A.all.auroc,
      aurocB: byModeQuadrant.B.all.auroc,
      prefer: (byModeQuadrant.B.all.auroc ?? 0) >= (byModeQuadrant.A.all.auroc ?? 0) ? 'B' : 'A'
    },
    fixtureMeta: fixture.meta
  }

  const stamp = startedAt.replace(/[:.]/g, '-')
  writeFileSync(
    resolve(runsDir, `probe-${stamp}.json`),
    JSON.stringify({ summary, scored }, null, 2)
  )
  writeFileSync(resolve(runsDir, 'latest-probe.json'), JSON.stringify({ summary, scored }, null, 2))
  writeFileSync(resolve(runsDir, 'latest-probe-summary.json'), JSON.stringify(summary, null, 2))
  console.log('[probe] wrote runs/latest-probe-summary.json')
  await disposeAiEnv()
}

main().catch(async err => {
  console.error(err)
  await disposeAiEnv()
  process.exit(1)
})
