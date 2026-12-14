/**
 * 任务二：fitContext 解析探针（40 处境 + 10 精确反例）。
 * 复用 2B-1 DeepSeek 通道；不接生产。
 *
 * bun run fit-context:parse
 * FIT_CTX_LIMIT=5 冒烟
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadProbeEnv, repoRoot } from '../../llm-adjudicate-2b1/lib/load-env.mjs'
import {
  completeJson,
  estimateCostUsd,
  DEFAULT_MODEL
} from '../../llm-adjudicate-2b1/lib/deepseek.mjs'
import { buildFitParseMessages } from '../lib/prompt-parse.mjs'
import { extractJsonObject, validateFitParse } from '../lib/schema.mjs'
import { computeParseMetrics } from '../lib/metrics.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const runsDir = resolve(root, 'runs')
mkdirSync(runsDir, { recursive: true })

loadProbeEnv()

const packPath = resolve(root, 'fixtures/situational-fit-pack.json')
const pack = JSON.parse(readFileSync(packPath, 'utf8'))

const LIMIT = Number(process.env.FIT_CTX_LIMIT ?? 0) || 0
const CONCURRENCY = Math.max(1, Number(process.env.FIT_CTX_CONCURRENCY ?? 4))
const TIMEOUT_MS = Number(process.env.FIT_CTX_TIMEOUT_MS ?? 45_000)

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
  const cases = LIMIT > 0 ? pack.cases.slice(0, LIMIT) : pack.cases
  console.log(
    `[fit-parse] model=${DEFAULT_MODEL} cases=${cases.length}/${pack.cases.length} concurrency=${CONCURRENCY}`
  )

  /** @type {any[]} */
  const results = new Array(cases.length)
  let networkCalls = 0
  let promptTokens = 0
  let completionTokens = 0

  await mapPool(cases, CONCURRENCY, async (c, index) => {
    const built = buildFitParseMessages({ clue: c.clue })
    const call = await completeJson(built.messages, { timeoutMs: TIMEOUT_MS, maxTokens: 500 })
    networkCalls += 1
    if (typeof call.promptTokens === 'number') promptTokens += call.promptTokens
    if (typeof call.completionTokens === 'number') completionTokens += call.completionTokens

    /** @type {any} */
    const row = {
      id: c.id,
      band: c.band,
      category: c.category,
      lang: c.lang,
      clue: c.clue,
      expectedParse: c.expectedParse,
      nonce: built.nonce,
      latencyMs: call.latencyMs,
      promptTokens: call.promptTokens,
      completionTokens: call.completionTokens,
      degraded: false,
      degradeReason: null,
      parsed: null,
      rawTextPreview: null
    }

    if (!call.ok || !call.text) {
      row.degraded = true
      row.degradeReason = call.error ?? 'call_failed'
      results[index] = row
      return
    }

    try {
      const parsed = extractJsonObject(call.text)
      const v = validateFitParse(parsed)
      if (!v.ok) {
        row.degraded = true
        row.degradeReason = v.error
        row.rawTextPreview = call.text.slice(0, 400)
      } else {
        row.parsed = v.value
      }
    } catch (err) {
      row.degraded = true
      row.degradeReason = err instanceof Error ? err.message : String(err)
      row.rawTextPreview = call.text.slice(0, 400)
    }
    results[index] = row
    if ((index + 1) % 10 === 0 || index + 1 === cases.length) {
      console.log(`[fit-parse] ${index + 1}/${cases.length}`)
    }
  })

  const metrics = computeParseMetrics(results)
  const finishedAt = new Date().toISOString()
  const summary = {
    kind: 'fit-context-parse-probe',
    model: DEFAULT_MODEL,
    startedAt,
    finishedAt,
    networkCalls,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsdEstimate: estimateCostUsd({ promptTokens, completionTokens }),
    pack: { kind: pack.kind, version: pack.version, path: 'fixtures/situational-fit-pack.json' },
    metrics,
    repoRootHint: repoRoot
  }

  const slim = results.map(r => ({
    id: r.id,
    band: r.band,
    degraded: r.degraded,
    degradeReason: r.degradeReason,
    timeLabel: r.parsed?.timeLabel ?? null,
    objectTypes: r.parsed?.objectTypes ?? [],
    contentTerms: r.parsed?.contentTerms ?? [],
    fitContext: r.parsed?.fitContext ?? [],
    softAvoidContext: r.parsed?.softAvoidContext ?? [],
    latencyMs: r.latencyMs
  }))

  writeFileSync(resolve(runsDir, 'latest-parse-summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(resolve(runsDir, 'latest-parse-slim.json'), JSON.stringify(slim, null, 2))
  writeFileSync(
    resolve(runsDir, `parse-${finishedAt.replace(/[:.]/g, '-')}.json`),
    JSON.stringify({ summary, results }, null, 2)
  )

  console.log('[fit-parse] summary', JSON.stringify(summary.metrics, null, 2))
  console.log(
    `[fit-parse] calls=${networkCalls} tokens=${summary.totalTokens} cost≈$${summary.costUsdEstimate?.toFixed?.(4) ?? summary.costUsdEstimate}`
  )
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
