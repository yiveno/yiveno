/**
 * SANE synopsis Phase 1：LLM synopsis 先选（A1）+ 领先者护栏（A2）。
 * 依赖 Phase 0 frozen-candidates.json。
 *
 * bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs
 * SANE_PHASE1_LIMIT=3 冒烟；SANE_PHASE1_CONCURRENCY=4 并发；SANE_PHASE1_RUNS=3。
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { loadProbeEnv, repoRoot } from '../lib/load-env.mjs'
import { completeJson, estimateCostUsd, DEFAULT_MODEL } from '../lib/deepseek.mjs'
import { buildSynopsisPrompt, parseTopSelection, applyLeaderGuard } from '../lib/synopsis.mjs'
import { sampleSalvageableByType, sampleWithoutReplacement, mulberry32 } from '../lib/sample.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const probeRoot = resolve(__dirname, '..')
const runsDir = resolve(probeRoot, 'runs')
mkdirSync(runsDir, { recursive: true })

loadProbeEnv()

const SAMPLE_SEED = 42
const RUNS = Math.max(1, Number(process.env.SANE_PHASE1_RUNS ?? 3))
const CONCURRENCY = Math.max(1, Number(process.env.SANE_PHASE1_CONCURRENCY ?? 4))
const LIMIT = Number(process.env.SANE_PHASE1_LIMIT ?? 0) || 0
const TIMEOUT_MS = Number(process.env.SANE_PHASE1_TIMEOUT_MS ?? 45_000)
const SALVAGE_CAP = 200
const CONCRETE_CTRL = 100
const PARSE_RETRY = 1

function resolveGitHead() {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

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

function hitAt(rank, k) {
  return rank !== null && rank <= k
}

function mrrOf(rank) {
  return rank === null ? 0 : 1 / rank
}

function rankOf(ids, goldId) {
  if (!goldId) return null
  const idx = ids.indexOf(goldId)
  return idx < 0 ? null : idx + 1
}

function adjustedRank(ids, goldId, goldSiblingKey, candidates) {
  if (!goldId) return null
  const byId = new Map(candidates.map(c => [c.id, c]))
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i]
    if (id === goldId) return i + 1
    const c = byId.get(id)
    if (goldSiblingKey && c && c.siblingKey === goldSiblingKey) return i + 1
  }
  return null
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

function isSalvageable(c) {
  if (!c.goldId) return false
  if (!c.goldInUnion) return false
  return c.fullRankStrict === null || c.fullRankStrict > 5
}

/**
 * @param {any} frozenCase
 * @param {string[]} rankedIds
 * @param {boolean} abstain
 */
function metricsForArm(frozenCase, rankedIds, abstain) {
  const isNeg = !frozenCase.goldId || frozenCase.clueType === 'negative'
  if (isNeg) {
    const falseHit = !abstain && rankedIds.length > 0
    return {
      isNegative: true,
      falseHit,
      r1: false,
      r5: false,
      mrr: 0,
      r1Adj: false,
      r5Adj: false,
      mrrAdj: 0,
      rank: null,
      rankAdj: null
    }
  }
  if (abstain || rankedIds.length === 0) {
    return {
      isNegative: false,
      falseHit: false,
      r1: false,
      r5: false,
      mrr: 0,
      r1Adj: false,
      r5Adj: false,
      mrrAdj: 0,
      rank: null,
      rankAdj: null
    }
  }
  const rank = rankOf(rankedIds, frozenCase.goldId)
  const rankAdj = adjustedRank(
    rankedIds,
    frozenCase.goldId,
    frozenCase.goldSiblingKey,
    frozenCase.candidates
  )
  return {
    isNegative: false,
    falseHit: false,
    r1: hitAt(rank, 1),
    r5: hitAt(rank, 5),
    mrr: mrrOf(rank),
    r1Adj: hitAt(rankAdj, 1),
    r5Adj: hitAt(rankAdj, 5),
    mrrAdj: mrrOf(rankAdj),
    rank,
    rankAdj
  }
}

async function callWithParseRetry(messages, idMap) {
  let last = null
  for (let attempt = 0; attempt <= PARSE_RETRY; attempt += 1) {
    const call = await completeJson(messages, { timeoutMs: TIMEOUT_MS, temperature: 0 })
    last = { call, attempt }
    if (!call.ok || !call.text) {
      const err = call.error ?? 'call_failed'
      const retryable = /empty_response|fetch failed|certificate|timeout|ECONNRESET|network/i.test(
        err
      )
      last = {
        call,
        attempt,
        parsed: {
          ok: false,
          abstain: false,
          shortIds: [],
          realIds: [],
          parseError: err
        }
      }
      if (retryable && attempt < PARSE_RETRY) {
        await sleep(200 + attempt * 300)
        continue
      }
      return last
    }
    const parsed = parseTopSelection(call.text, idMap)
    if (parsed.ok) {
      return { call, attempt, parsed }
    }
    last = { call, attempt, parsed }
    // 解析失败可再试 1 次
    if (attempt < PARSE_RETRY) await sleep(150)
  }
  return last
}

async function main() {
  const freezePath = resolve(runsDir, 'frozen-candidates.json')
  const phase0Path = resolve(runsDir, 'phase0-summary.json')
  if (!existsSync(freezePath) || !existsSync(phase0Path)) {
    throw new Error('缺少 Phase 0 产物：先跑 run-phase0.mjs')
  }

  const freeze = JSON.parse(readFileSync(freezePath, 'utf8'))
  const phase0 = JSON.parse(readFileSync(phase0Path, 'utf8'))
  if (!phase0.phase0Gate?.pass) {
    throw new Error('Phase 0 门未过，禁止跑 Phase 1')
  }

  const head = resolveGitHead()
  const startedAt = new Date()
  const runDate = startedAt.toISOString().slice(0, 10)
  const allCases = freeze.cases

  const salvageable = allCases.filter(isSalvageable)
  const concretePool = allCases.filter(c => c.clueType === 'concrete' && c.goldId)
  const negatives = allCases.filter(c => !c.goldId || c.clueType === 'negative')

  const salvSample = sampleSalvageableByType(salvageable, SALVAGE_CAP, SAMPLE_SEED)
  const rng = mulberry32(SAMPLE_SEED + 7)
  const concreteSelected =
    concretePool.length <= CONCRETE_CTRL
      ? [...concretePool]
      : sampleWithoutReplacement(concretePool, CONCRETE_CTRL, rng)

  /** @type {Array<{ band: string, case: any }>} */
  let work = [
    ...salvSample.selected.map(c => ({ band: 'salvageable', case: c })),
    ...concreteSelected.map(c => ({ band: 'concrete_ctrl', case: c })),
    ...negatives.map(c => ({ band: 'negative', case: c }))
  ]

  // 去重：同一 taskId 只保留首次 band（可救优先于 concrete）
  const seen = new Set()
  work = work.filter(w => {
    if (seen.has(w.case.taskId)) return false
    seen.add(w.case.taskId)
    return true
  })

  if (LIMIT > 0) work = work.slice(0, LIMIT)

  console.log(
    `[phase1] model=${DEFAULT_MODEL} date=${runDate} cases=${work.length} runs=${RUNS} concurrency=${CONCURRENCY}`
  )
  console.log(
    `[phase1] sample: salvageable=${salvSample.selected.length}/${salvageable.length} sampled=${salvSample.sampled} concrete=${concreteSelected.length} neg=${negatives.length}`
  )

  /** @type {any[]} */
  const caseDetails = []

  // 展平为 job：每案 × RUNS
  /** @type {Array<{ workIdx: number, runIdx: number, band: string, frozen: any }>} */
  const jobs = []
  for (let wi = 0; wi < work.length; wi += 1) {
    for (let ri = 0; ri < RUNS; ri += 1) {
      jobs.push({ workIdx: wi, runIdx: ri, band: work[wi].band, frozen: work[wi].case })
    }
  }

  /** @type {Map<string, any[]>} taskId → run rows */
  const runsByTask = new Map()

  let done = 0
  let promptTokens = 0
  let completionTokens = 0
  const latencies = []

  await mapPool(jobs, CONCURRENCY, async job => {
    const frozen = job.frozen
    const built = buildSynopsisPrompt(frozen.clue, frozen.candidates)
    const result = await callWithParseRetry(built.messages, built.idMap)
    const call = result.call
    const parsed = result.parsed

    if (typeof call.promptTokens === 'number') promptTokens += call.promptTokens
    if (typeof call.completionTokens === 'number') completionTokens += call.completionTokens
    if (typeof call.latencyMs === 'number') latencies.push(call.latencyMs)

    const a1Ids = parsed.ok && !parsed.abstain ? parsed.realIds : []
    const abstain = Boolean(parsed.ok && parsed.abstain)
    const a2Ids = applyLeaderGuard(a1Ids, frozen.keywordLeader, abstain)

    const a0Ids = frozen.fullRankedIds.slice(0, 5)
    const s5Ids = frozen.ftsRankedIds.slice(0, 5)

    const row = {
      taskId: frozen.taskId,
      personaId: frozen.personaId,
      band: job.band,
      clueType: frozen.clueType,
      runIdx: job.runIdx,
      model: call.model,
      latencyMs: call.latencyMs,
      promptTokens: call.promptTokens,
      completionTokens: call.completionTokens,
      parseOk: parsed.ok,
      parseError: parsed.parseError ?? null,
      parseAttempts: result.attempt + 1,
      abstain,
      citationResolvable: parsed.ok,
      idMap: built.idMap,
      a0Top5: a0Ids,
      s5Top5: s5Ids,
      a1Top5: a1Ids,
      a2Top5: a2Ids,
      a0: metricsForArm(frozen, a0Ids, a0Ids.length === 0),
      s5: metricsForArm(frozen, s5Ids, s5Ids.length === 0),
      a1: metricsForArm(frozen, a1Ids, abstain),
      a2: metricsForArm(frozen, a2Ids, abstain && a2Ids.length === 0)
    }

    const key = frozen.taskId
    if (!runsByTask.has(key)) runsByTask.set(key, [])
    runsByTask.get(key).push(row)

    done += 1
    if (done % 25 === 0 || done === jobs.length) {
      console.log(`[phase1] ${done}/${jobs.length} last=${frozen.taskId} run=${job.runIdx}`)
    }
    await sleep(30)
  })

  // 逐案聚合 per-run / any-run / every-run
  for (const w of work) {
    const frozen = w.case
    const runs = (runsByTask.get(frozen.taskId) || []).sort((a, b) => a.runIdx - b.runIdx)
    const arms = ['a0', 's5', 'a1', 'a2']
    /** @type {any} */
    const agg = {
      taskId: frozen.taskId,
      personaId: frozen.personaId,
      band: w.band,
      clueType: frozen.clueType,
      goldId: frozen.goldId,
      fullRankStrict: frozen.fullRankStrict,
      goldInUnion: frozen.goldInUnion,
      keywordLeader: frozen.keywordLeader,
      runs,
      perRun: {},
      anyRun: {},
      everyRun: {}
    }

    for (const arm of arms) {
      const per = runs.map(r => r[arm])
      agg.perRun[arm] = per
      if (frozen.goldId) {
        agg.anyRun[arm] = {
          r1: per.some(m => m.r1),
          r5: per.some(m => m.r5),
          r1Adj: per.some(m => m.r1Adj),
          r5Adj: per.some(m => m.r5Adj)
        }
        agg.everyRun[arm] = {
          r1: per.length > 0 && per.every(m => m.r1),
          r5: per.length > 0 && per.every(m => m.r5),
          r1Adj: per.length > 0 && per.every(m => m.r1Adj),
          r5Adj: per.length > 0 && per.every(m => m.r5Adj)
        }
      } else {
        agg.anyRun[arm] = { falseHit: per.some(m => m.falseHit) }
        agg.everyRun[arm] = {
          falseHit: per.length > 0 && per.every(m => m.falseHit)
        }
      }
    }

    // repair/breakage vs A0（逐 run 再平均；主表用 run0 + any/every）
    agg.pairwiseVsA0 = {}
    for (const arm of ['a1', 'a2']) {
      const layers = { at1: { repair: 0, breakage: 0 }, at5: { repair: 0, breakage: 0 } }
      for (const r of runs) {
        const a0 = r.a0
        const ax = r[arm]
        if (a0.isNegative) continue
        if (ax.r1 && !a0.r1) layers.at1.repair += 1
        if (a0.r1 && !ax.r1) layers.at1.breakage += 1
        if (ax.r5 && !a0.r5) layers.at5.repair += 1
        if (a0.r5 && !ax.r5) layers.at5.breakage += 1
      }
      agg.pairwiseVsA0[arm] = layers
    }

    caseDetails.push(agg)
  }

  function bandOf(band) {
    return caseDetails.filter(c => c.band === band)
  }

  function summarizeArm(cases, arm, mode) {
    const pos = cases.filter(c => c.goldId)
    const neg = cases.filter(c => !c.goldId)
    let r1 = 0
    let r5 = 0
    let mrr = 0
    let r1Adj = 0
    let r5Adj = 0
    let mrrAdj = 0
    let negFH = 0
    let abstain = 0
    let parseOk = 0
    let runCount = 0

    for (const c of pos) {
      if (mode === 'per_run_mean') {
        const per = c.perRun[arm]
        runCount += per.length
        for (const m of per) {
          if (m.r1) r1 += 1
          if (m.r5) r5 += 1
          mrr += m.mrr
          if (m.r1Adj) r1Adj += 1
          if (m.r5Adj) r5Adj += 1
          mrrAdj += m.mrrAdj
        }
      } else if (mode === 'any_run') {
        const a = c.anyRun[arm]
        if (a.r1) r1 += 1
        if (a.r5) r5 += 1
        if (a.r1Adj) r1Adj += 1
        if (a.r5Adj) r5Adj += 1
        // MRR：取各 run 最大
        const best = Math.max(...c.perRun[arm].map(m => m.mrr), 0)
        const bestAdj = Math.max(...c.perRun[arm].map(m => m.mrrAdj), 0)
        mrr += best
        mrrAdj += bestAdj
      } else if (mode === 'every_run') {
        const e = c.everyRun[arm]
        if (e.r1) r1 += 1
        if (e.r5) r5 += 1
        if (e.r1Adj) r1Adj += 1
        if (e.r5Adj) r5Adj += 1
        const mrrs = c.perRun[arm].map(m => m.mrr)
        const mrrsAdj = c.perRun[arm].map(m => m.mrrAdj)
        mrr += mrrs.length ? Math.min(...mrrs) : 0
        mrrAdj += mrrsAdj.length ? Math.min(...mrrsAdj) : 0
      }
    }

    for (const c of neg) {
      if (mode === 'per_run_mean') {
        for (const m of c.perRun[arm]) {
          if (m.falseHit) negFH += 1
          runCount += 1
        }
      } else if (mode === 'any_run') {
        if (c.anyRun[arm].falseHit) negFH += 1
      } else if (mode === 'every_run') {
        if (c.everyRun[arm].falseHit) negFH += 1
      }
    }

    // abstain / citation：只对 a1（a0/s5 无 LLM）
    if (arm === 'a1' || arm === 'a2') {
      for (const c of cases) {
        for (const r of c.runs) {
          if (r.abstain) abstain += 1
          if (r.citationResolvable) parseOk += 1
        }
      }
    }

    const posDenom =
      mode === 'per_run_mean' ? Math.max(pos.length * RUNS, 1) : Math.max(pos.length, 1)
    const negDenom =
      mode === 'per_run_mean' ? Math.max(neg.length * RUNS, 1) : Math.max(neg.length, 1)
    const llmCalls = cases.reduce((n, c) => n + c.runs.length, 0)

    return {
      mode,
      arm,
      positiveCases: pos.length,
      negativeCases: neg.length,
      rAt1Strict: r1 / posDenom,
      rAt5Strict: r5 / posDenom,
      mrrStrict: mrr / posDenom,
      rAt1Adjusted: r1Adj / posDenom,
      rAt5Adjusted: r5Adj / posDenom,
      mrrAdjusted: mrrAdj / posDenom,
      rAt1Count: r1,
      rAt5Count: r5,
      negFH: mode === 'per_run_mean' ? negFH / Math.max(RUNS, 1) : negFH,
      negFHRaw: negFH,
      negDenom: neg.length,
      abstainRate: arm === 'a1' || arm === 'a2' ? abstain / Math.max(llmCalls, 1) : null,
      citationResolvableRate: arm === 'a1' || arm === 'a2' ? parseOk / Math.max(llmCalls, 1) : null
    }
  }

  function pairwiseNet(cases, arm, layer) {
    let repair = 0
    let breakage = 0
    for (const c of cases) {
      if (!c.goldId) continue
      const p = c.pairwiseVsA0[arm][layer]
      repair += p.repair
      breakage += p.breakage
    }
    // 各案累加的是 RUNS 次；换成案级：用 any/every 另报；这里报 per-run 总和与案均
    const caseCount = cases.filter(c => c.goldId).length
    const perCaseNet = caseCount > 0 ? (repair - breakage) / (caseCount * RUNS) : 0
    return {
      repair,
      breakage,
      net: repair - breakage,
      netPpApprox: perCaseNet * 100,
      positiveCases: caseCount,
      runs: RUNS
    }
  }

  // 案级配对：every-run / any-run 翻转
  function pairwiseCaseLevel(cases, arm, atK, mode) {
    let repair = 0
    let breakage = 0
    for (const c of cases) {
      if (!c.goldId) continue
      const a0 = mode === 'every_run' ? c.everyRun.a0 : c.anyRun.a0
      const ax = mode === 'every_run' ? c.everyRun[arm] : c.anyRun[arm]
      const key = atK === 1 ? 'r1' : 'r5'
      if (ax[key] && !a0[key]) repair += 1
      if (a0[key] && !ax[key]) breakage += 1
    }
    const n = cases.filter(c => c.goldId).length
    return {
      repair,
      breakage,
      net: repair - breakage,
      netPp: n > 0 ? ((repair - breakage) / n) * 100 : 0,
      positiveCases: n
    }
  }

  const evalCases = caseDetails
  const salvCases = bandOf('salvageable')
  const concreteCases = bandOf('concrete_ctrl')
  const negCases = bandOf('negative')

  const modes = ['per_run_mean', 'any_run', 'every_run']
  const armSummaries = {}
  for (const mode of modes) {
    armSummaries[mode] = {
      all_sampled: {
        A0: summarizeArm(evalCases, 'a0', mode),
        S5: summarizeArm(evalCases, 's5', mode),
        A1: summarizeArm(evalCases, 'a1', mode),
        A2: summarizeArm(evalCases, 'a2', mode)
      },
      salvageable: {
        A0: summarizeArm(salvCases, 'a0', mode),
        A1: summarizeArm(salvCases, 'a1', mode),
        A2: summarizeArm(salvCases, 'a2', mode)
      },
      concrete_ctrl: {
        A0: summarizeArm(concreteCases, 'a0', mode),
        A1: summarizeArm(concreteCases, 'a1', mode),
        A2: summarizeArm(concreteCases, 'a2', mode)
      },
      negative: {
        A0: summarizeArm(negCases, 'a0', mode),
        A1: summarizeArm(negCases, 'a1', mode),
        A2: summarizeArm(negCases, 'a2', mode)
      }
    }
  }

  const pairwise = {
    per_run_sum: {
      A1_at1: pairwiseNet(evalCases, 'a1', 'at1'),
      A1_at5: pairwiseNet(evalCases, 'a1', 'at5'),
      A2_at1: pairwiseNet(evalCases, 'a2', 'at1'),
      A2_at5: pairwiseNet(evalCases, 'a2', 'at5')
    },
    any_run: {
      A1_at1: pairwiseCaseLevel(evalCases, 'a1', 1, 'any_run'),
      A1_at5: pairwiseCaseLevel(evalCases, 'a1', 5, 'any_run'),
      A2_at1: pairwiseCaseLevel(evalCases, 'a2', 1, 'any_run'),
      A2_at5: pairwiseCaseLevel(evalCases, 'a2', 5, 'any_run')
    },
    every_run: {
      A1_at1: pairwiseCaseLevel(evalCases, 'a1', 1, 'every_run'),
      A1_at5: pairwiseCaseLevel(evalCases, 'a1', 5, 'every_run'),
      A2_at1: pairwiseCaseLevel(evalCases, 'a2', 1, 'every_run'),
      A2_at5: pairwiseCaseLevel(evalCases, 'a2', 5, 'every_run')
    },
    salvageable_any_run: {
      A1_at5: pairwiseCaseLevel(salvCases, 'a1', 5, 'any_run'),
      A2_at5: pairwiseCaseLevel(salvCases, 'a2', 5, 'any_run')
    },
    salvageable_every_run: {
      A1_at5: pairwiseCaseLevel(salvCases, 'a1', 5, 'every_run'),
      A2_at5: pairwiseCaseLevel(salvCases, 'a2', 5, 'every_run')
    },
    concrete_ctrl_any_run: {
      A1_at1: pairwiseCaseLevel(concreteCases, 'a1', 1, 'any_run'),
      A2_at1: pairwiseCaseLevel(concreteCases, 'a2', 1, 'any_run')
    },
    concrete_ctrl_every_run: {
      A1_at1: pairwiseCaseLevel(concreteCases, 'a1', 1, 'every_run'),
      A2_at1: pairwiseCaseLevel(concreteCases, 'a2', 1, 'every_run')
    }
  }

  latencies.sort((a, b) => a - b)
  const costUsd = estimateCostUsd({ promptTokens, completionTokens })

  // 判定门（抽样案口径）
  const a1Net5 = pairwise.any_run.A1_at5.netPp
  const a2Net5 = pairwise.any_run.A2_at5.netPp
  const a1Every5 = pairwise.every_run.A1_at5
  const a2Every5 = pairwise.every_run.A2_at5
  // every-run 方向一致：净增同号或零且 any 过门臂的 every 净增 ≥ 0
  const bestArm = a1Net5 >= a2Net5 ? 'A1' : 'A2'
  const bestNet = Math.max(a1Net5, a2Net5)
  const bestEvery = bestArm === 'A1' ? a1Every5 : a2Every5

  const concreteBreakA1 = pairwise.concrete_ctrl_any_run.A1_at1.breakage
  const concreteBreakA2 = pairwise.concrete_ctrl_any_run.A2_at1.breakage
  // 对照 R@1 下降案数：breakage（A0 hit → arm miss）；取过门臂
  const concreteBreakBest = bestArm === 'A1' ? concreteBreakA1 : concreteBreakA2

  const a0Neg = armSummaries.any_run.negative.A0.negFHRaw
  const a1Neg = armSummaries.any_run.negative.A1.negFHRaw
  const a2Neg = armSummaries.any_run.negative.A2.negFHRaw
  const bestNeg = bestArm === 'A1' ? a1Neg : a2Neg

  const citeRate = armSummaries.per_run_mean.all_sampled.A1.citationResolvableRate ?? 0

  const gates = {
    g1_ceiling: {
      pass: true,
      detail: 'Phase 0 already passed'
    },
    g2_r5_net_pp: {
      rule: 'A1 or A2 R@5 pairwise net >= +3pp (sampled), every-run same direction',
      a1NetPp_any: a1Net5,
      a2NetPp_any: a2Net5,
      bestArm,
      bestNetPp_any: bestNet,
      bestEveryNet: bestEvery.net,
      bestEveryNetPp: bestEvery.netPp,
      pass: bestNet >= 3 && bestEvery.net >= 0
    },
    g3_concrete_r1: {
      rule: 'concrete/exact ctrl R@1 drop <= 1 case',
      breakageA1: concreteBreakA1,
      breakageA2: concreteBreakA2,
      breakageBest: concreteBreakBest,
      pass: concreteBreakBest <= 1
    },
    g4_negFH: {
      rule: 'negFH not higher than A0',
      a0: a0Neg,
      a1: a1Neg,
      a2: a2Neg,
      best: bestNeg,
      pass: bestNeg <= a0Neg
    },
    g5_citation: {
      rule: 'citation resolvable rate >= 99%',
      rate: citeRate,
      pass: citeRate >= 0.99
    }
  }

  const allPass = Object.values(gates).every(g => g.pass)
  const verdict = allPass
    ? '值得接'
    : Object.values(gates).some(g => g.pass === false)
      ? '不值得'
      : '证据不足'

  const failReasons = Object.entries(gates)
    .filter(([, g]) => !g.pass)
    .map(([k, g]) => `${k}: ${g.rule}`)

  const summary = {
    schemaVersion: 1,
    kind: 'sane-synopsis-phase1',
    head,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    runDate,
    model: DEFAULT_MODEL,
    sampleSeed: SAMPLE_SEED,
    runsPerCase: RUNS,
    concurrency: CONCURRENCY,
    sampling: {
      salvageablePool: salvageable.length,
      salvageableSelected: salvSample.selected.length,
      salvageableSampled: salvSample.sampled,
      salvageableByTypeRequested: salvSample.byTypeRequested,
      salvageableByTypeGot: salvSample.byTypeGot,
      concreteSelected: concreteSelected.length,
      negatives: negatives.length,
      workCases: work.length,
      limitEnv: LIMIT || null
    },
    usage: {
      jobs: jobs.length,
      promptTokens,
      completionTokens,
      costUsdEstimate: costUsd,
      latencyMs: {
        p50: percentile(latencies, 50),
        p95: percentile(latencies, 95),
        n: latencies.length
      }
    },
    phase0ArmsReference: phase0.arms,
    armSummaries,
    pairwise,
    gates,
    verdict,
    failReasons,
    note: '抽样案口径；负例误命中单独计，不与正例增益抵消。结论仅对记录模型权重成立。'
  }

  const summaryPath = resolve(runsDir, 'phase1-summary.json')
  const detailPath = resolve(runsDir, 'phase1-cases.json')
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
  writeFileSync(
    detailPath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        kind: 'sane-synopsis-phase1-cases',
        head,
        model: DEFAULT_MODEL,
        runDate,
        caseCount: caseDetails.length,
        cases: caseDetails
      },
      null,
      2
    )}\n`,
    'utf8'
  )

  console.log(`\n判定: ${verdict}`)
  console.log(`gates: ${JSON.stringify(gates, null, 2)}`)
  console.log(
    `A1 any @5 netPp=${a1Net5.toFixed(2)} everyNet=${a1Every5.net}; A2 any @5 netPp=${a2Net5.toFixed(2)} everyNet=${a2Every5.net}`
  )
  console.log(
    `citeRate=${(citeRate * 100).toFixed(2)}% cost≈$${costUsd.toFixed(4)} p50=${percentile(latencies, 50)}ms p95=${percentile(latencies, 95)}ms`
  )
  console.log(`wrote → ${summaryPath}`)
  console.log(`wrote → ${detailPath}`)
}

main().catch(err => {
  console.error(err instanceof Error ? err.stack || err.message : err)
  process.exitCode = 1
})
