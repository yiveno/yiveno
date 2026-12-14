/**
 * 任务三：处境契合 listwise 重排探针。
 * 默认读取 runs/latest-parse-slim.json 的 fitContext；缺失则本脚本内再 parse 一次。
 * 不接生产。
 *
 * bun run fit-context:rank
 * FIT_CTX_LIMIT=5 冒烟
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadProbeEnv, repoRoot } from '../../llm-adjudicate-2b1/lib/load-env.mjs'
import {
  completeJson,
  estimateCostUsd,
  DEFAULT_MODEL
} from '../../llm-adjudicate-2b1/lib/deepseek.mjs'
import { buildFitParseMessages } from '../lib/prompt-parse.mjs'
import { buildFitRankMessages } from '../lib/prompt-rank.mjs'
import { extractJsonObject, validateFitParse, validateFitRank } from '../lib/schema.mjs'
import { computeRankMetrics } from '../lib/metrics.mjs'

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

/**
 * @param {string} category
 */
function defaultObjectTypes(category) {
  if (category === 'song') return ['song']
  if (category === 'article') return ['article']
  if (category === 'video') return ['video']
  if (category === 'command') return ['command']
  if (category === 'quote') return ['quote']
  return []
}

/**
 * @returns {Map<string, { fitContext: string[], softAvoidContext: string[], objectTypes: string[] }>}
 */
function loadParseCache() {
  const path = resolve(runsDir, 'latest-parse-slim.json')
  /** @type {Map<string, { fitContext: string[], softAvoidContext: string[], objectTypes: string[] }>} */
  const map = new Map()
  if (!existsSync(path)) return map
  try {
    const slim = JSON.parse(readFileSync(path, 'utf8'))
    if (!Array.isArray(slim)) return map
    for (const row of slim) {
      if (!row || typeof row.id !== 'string' || row.degraded) continue
      map.set(row.id, {
        fitContext: Array.isArray(row.fitContext) ? row.fitContext : [],
        softAvoidContext: Array.isArray(row.softAvoidContext) ? row.softAvoidContext : [],
        objectTypes: Array.isArray(row.objectTypes) ? row.objectTypes : []
      })
    }
  } catch {
    // ignore
  }
  return map
}

async function main() {
  const startedAt = new Date().toISOString()
  const cases = LIMIT > 0 ? pack.cases.slice(0, LIMIT) : pack.cases
  const parseCache = loadParseCache()
  console.log(
    `[fit-rank] model=${DEFAULT_MODEL} cases=${cases.length}/${pack.cases.length} concurrency=${CONCURRENCY} parseCache=${parseCache.size}`
  )

  /** @type {any[]} */
  const results = new Array(cases.length)
  let networkCalls = 0
  let promptTokens = 0
  let completionTokens = 0
  let parseCalls = 0

  await mapPool(cases, CONCURRENCY, async (c, index) => {
    let fitContext = []
    let softAvoidContext = []
    let objectTypes = defaultObjectTypes(c.category)
    const cached = parseCache.get(c.id)
    if (cached) {
      fitContext = cached.fitContext
      softAvoidContext = cached.softAvoidContext
      if (cached.objectTypes.length) objectTypes = cached.objectTypes
    } else {
      // 缓存缺失：补一次 parse（计入总调用）
      const builtParse = buildFitParseMessages({ clue: c.clue })
      const parseCall = await completeJson(builtParse.messages, {
        timeoutMs: TIMEOUT_MS,
        maxTokens: 500
      })
      networkCalls += 1
      parseCalls += 1
      if (typeof parseCall.promptTokens === 'number') promptTokens += parseCall.promptTokens
      if (typeof parseCall.completionTokens === 'number') {
        completionTokens += parseCall.completionTokens
      }
      if (parseCall.ok && parseCall.text) {
        try {
          const v = validateFitParse(extractJsonObject(parseCall.text))
          if (v.ok) {
            fitContext = v.value.fitContext
            softAvoidContext = v.value.softAvoidContext
            if (v.value.objectTypes.length) objectTypes = v.value.objectTypes
          }
        } catch {
          // keep defaults
        }
      }
    }

    const built = buildFitRankMessages({
      clue: c.clue,
      fitContext,
      softAvoidContext,
      objectTypes,
      candidates: c.candidates
    })
    // Round2：略抬 maxTokens，减轻 12 候选 + evidence 的 json_truncated
    const call = await completeJson(built.messages, { timeoutMs: TIMEOUT_MS, maxTokens: 1600 })
    networkCalls += 1
    if (typeof call.promptTokens === 'number') promptTokens += call.promptTokens
    if (typeof call.completionTokens === 'number') completionTokens += call.completionTokens

    const expectedIds = c.candidates.map(/** @param {{ id: string }} x */ x => x.id)
    const fitIds = Array.isArray(c.fitIds)
      ? c.fitIds
      : (c.candidates || [])
          .filter(/** @param {{ label?: string }} x */ x => x.label === 'fit')
          .map(/** @param {{ id: string }} x */ x => x.id)
    /** @type {any} */
    const row = {
      id: c.id,
      band: c.band,
      category: c.category,
      lang: c.lang,
      allConflict: Boolean(c.allConflict),
      expectedFitTop2: c.expectedFitTop2 ?? [],
      expectedTail: c.expectedTail ?? [],
      fitIds,
      exactTargetId: c.exactTargetId ?? null,
      fitContext,
      softAvoidContext,
      objectTypes,
      nonce: built.nonce,
      latencyMs: call.latencyMs,
      promptTokens: call.promptTokens,
      completionTokens: call.completionTokens,
      degraded: false,
      degradeReason: null,
      orderedIds: null,
      fitVerdict: null,
      evidence: [],
      falseEmptyAbstain: false,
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
      const v = validateFitRank(parsed, expectedIds)
      if (!v.ok) {
        row.degraded = true
        row.degradeReason = v.error
        row.rawTextPreview = call.text.slice(0, 400)
      } else {
        row.orderedIds = v.value.orderedIds
        row.fitVerdict = v.value.fitVerdict
        row.evidence = v.value.evidence
        // 假空弃答：有 fit 期望却判 all_conflict / 或 orderedIds 空（schema 已拦空）
        const hasFitExpectation = (c.expectedFitTop2 ?? []).length > 0 && !c.allConflict
        if (hasFitExpectation && v.value.fitVerdict === 'all_conflict') {
          row.falseEmptyAbstain = true
        }
      }
    } catch (err) {
      row.degraded = true
      row.degradeReason = err instanceof Error ? err.message : String(err)
      row.rawTextPreview = call.text.slice(0, 400)
    }

    results[index] = row
    if ((index + 1) % 10 === 0 || index + 1 === cases.length) {
      console.log(`[fit-rank] ${index + 1}/${cases.length}`)
    }
  })

  const metrics = computeRankMetrics(results)
  const finishedAt = new Date().toISOString()
  const summary = {
    kind: 'fit-context-rank-probe',
    model: DEFAULT_MODEL,
    startedAt,
    finishedAt,
    networkCalls,
    parseCallsInline: parseCalls,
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
    allConflict: r.allConflict,
    degraded: r.degraded,
    degradeReason: r.degradeReason,
    fitVerdict: r.fitVerdict,
    orderedIds: r.orderedIds,
    expectedFitTop2: r.expectedFitTop2,
    expectedTail: r.expectedTail,
    exactTargetId: r.exactTargetId,
    falseEmptyAbstain: r.falseEmptyAbstain,
    latencyMs: r.latencyMs,
    top1: Array.isArray(r.orderedIds) ? r.orderedIds[0] : null
  }))

  writeFileSync(resolve(runsDir, 'latest-rank-summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(resolve(runsDir, 'latest-rank-slim.json'), JSON.stringify(slim, null, 2))
  writeFileSync(
    resolve(runsDir, `rank-${finishedAt.replace(/[:.]/g, '-')}.json`),
    JSON.stringify({ summary, results }, null, 2)
  )

  console.log('[fit-rank] summary', JSON.stringify(summary.metrics, null, 2))
  console.log(
    `[fit-rank] calls=${networkCalls} (inlineParse=${parseCalls}) tokens=${summary.totalTokens} cost≈$${summary.costUsdEstimate?.toFixed?.(4) ?? summary.costUsdEstimate} allPass=${summary.metrics.allPass}`
  )
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
