/**
 * SANE synopsis Phase 1 确认轮：去锚定呈现 + A1/A2。
 * 相对首轮：Fisher-Yates 洗牌（3 固定种子）、聚合还原 concrete 100、门3 用 net。
 * 依赖 Phase 0 frozen-candidates.json；首轮 phase1-summary.json 仅作配对对照。
 *
 * bun ./extension/tests/eval/sane-synopsis/scripts/run-phase1.mjs
 * SANE_PHASE1_LIMIT=3 冒烟；SANE_PHASE1_CONCURRENCY=6；SANE_PHASE1_RUNS=3。
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { loadProbeEnv, repoRoot } from '../lib/load-env.mjs'
import { completeJson, estimateCostUsd, DEFAULT_MODEL } from '../lib/deepseek.mjs'
import { buildSynopsisPrompt, parseTopSelection, applyLeaderGuard } from '../lib/synopsis.mjs'
import {
  sampleSalvageableByType,
  sampleWithoutReplacement,
  mulberry32,
  fisherYatesPerm,
  applyPerm
} from '../lib/sample.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const probeRoot = resolve(__dirname, '..')
const runsDir = resolve(probeRoot, 'runs')
mkdirSync(runsDir, { recursive: true })

loadProbeEnv()

const SAMPLE_SEED = 42
/** 确认轮：每 run 一粒固定洗牌种子（写死；与 SAMPLE_SEED 独立）。 */
const SHUFFLE_SEEDS = Object.freeze([10007, 20011, 30013])
const RUNS = Math.max(1, Number(process.env.SANE_PHASE1_RUNS ?? 3))
const CONCURRENCY = Math.max(1, Number(process.env.SANE_PHASE1_CONCURRENCY ?? 6))
const LIMIT = Number(process.env.SANE_PHASE1_LIMIT ?? 0) || 0
const TIMEOUT_MS = Number(process.env.SANE_PHASE1_TIMEOUT_MS ?? 45_000)
/** 默认续跑：跳过已 parseOk 的 (taskId,runIdx)；SANE_PHASE1_RESUME=0 强制全量重跑。 */
const RESUME = process.env.SANE_PHASE1_RESUME !== '0'
const SALVAGE_CAP = 200
const CONCRETE_CTRL = 100
const PARSE_RETRY = 1
const DETAIL_PATH = resolve(runsDir, 'phase1-deanchor-cases.json')
const SUMMARY_PATH = resolve(runsDir, 'phase1-deanchor-summary.json')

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
 * 仅取 synopsis 安全字段，杜绝分/序泄漏进提示词。
 * @param {any} c
 */
function synopsisSafeCandidate(c) {
  return {
    id: c.id,
    type: c.type,
    domain: c.domain,
    date: c.date,
    title: c.title,
    note: c.note,
    excerpt: c.excerpt
  }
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

function isInsufficientBalance(err) {
  return /insufficient_balance/i.test(String(err || ''))
}

async function callWithParseRetry(messages, idMap) {
  let last = null
  for (let attempt = 0; attempt <= PARSE_RETRY; attempt += 1) {
    const call = await completeJson(messages, { timeoutMs: TIMEOUT_MS, temperature: 0 })
    last = { call, attempt }
    if (!call.ok || !call.text) {
      const err = call.error ?? 'call_failed'
      // 余额不足不可重试；网络类可再试 1 次
      const retryable =
        !isInsufficientBalance(err) &&
        /empty_response|fetch failed|certificate|timeout|ECONNRESET|network/i.test(err)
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
    if (attempt < PARSE_RETRY) await sleep(150)
  }
  return last
}

/**
 * 从案级列表取子集（按原始抽样名单顺序；可含与其它 band 重叠的 taskId）。
 * @param {Map<string, any>} byTask
 * @param {string[]} taskIds
 */
function casesByTaskIds(byTask, taskIds) {
  return taskIds.map(id => byTask.get(id)).filter(Boolean)
}

async function main() {
  if (RUNS > SHUFFLE_SEEDS.length) {
    throw new Error(`SANE_PHASE1_RUNS=${RUNS} 超过 SHUFFLE_SEEDS 长度 ${SHUFFLE_SEEDS.length}`)
  }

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

  const firstRoundPath = resolve(runsDir, 'phase1-summary.json')
  const firstRound = existsSync(firstRoundPath)
    ? JSON.parse(readFileSync(firstRoundPath, 'utf8'))
    : null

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

  const salvTaskIds = salvSample.selected.map(c => c.taskId)
  const concreteTaskIds = concreteSelected.map(c => c.taskId)
  const negTaskIds = negatives.map(c => c.taskId)

  const overlapTaskIds = salvTaskIds.filter(id => concreteTaskIds.includes(id))

  // LLM 调用层去重：同一 taskId 只调一次（可救优先登记 band 标签）
  /** @type {Map<string, { frozen: any, bands: Set<string> }>} */
  const llmByTask = new Map()
  for (const c of salvSample.selected) {
    llmByTask.set(c.taskId, { frozen: c, bands: new Set(['salvageable']) })
  }
  for (const c of concreteSelected) {
    const prev = llmByTask.get(c.taskId)
    if (prev) prev.bands.add('concrete_ctrl')
    else llmByTask.set(c.taskId, { frozen: c, bands: new Set(['concrete_ctrl']) })
  }
  for (const c of negatives) {
    if (!llmByTask.has(c.taskId)) {
      llmByTask.set(c.taskId, { frozen: c, bands: new Set(['negative']) })
    } else {
      llmByTask.get(c.taskId).bands.add('negative')
    }
  }

  let llmWork = [...llmByTask.values()]
  if (LIMIT > 0) llmWork = llmWork.slice(0, LIMIT)

  console.log(
    `[phase1-deanchor] model=${DEFAULT_MODEL} date=${runDate} llmCases=${llmWork.length} runs=${RUNS} concurrency=${CONCURRENCY} resume=${RESUME}`
  )
  console.log(
    `[phase1-deanchor] sample lists: salv=${salvTaskIds.length} concrete=${concreteTaskIds.length} overlap=${overlapTaskIds.length} neg=${negTaskIds.length}`
  )
  console.log(`[phase1-deanchor] shuffleSeeds=${JSON.stringify(SHUFFLE_SEEDS.slice(0, RUNS))}`)

  /** @type {Map<string, any[]>} taskId → run rows */
  const runsByTask = new Map()

  // 续跑：载入已 parseOk 的行，跳过重调
  let resumedOk = 0
  if (RESUME && existsSync(DETAIL_PATH)) {
    try {
      const prev = JSON.parse(readFileSync(DETAIL_PATH, 'utf8'))
      for (const c of prev.cases || []) {
        const kept = (c.runs || []).filter(r => r && r.parseOk === true)
        if (kept.length === 0) continue
        runsByTask.set(
          c.taskId,
          kept.map(r => ({ ...r, resumed: true }))
        )
        resumedOk += kept.length
      }
      console.log(`[phase1-deanchor] resume cache: kept parseOk rows=${resumedOk}`)
    } catch (err) {
      console.warn(
        `[phase1-deanchor] resume load failed: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  /** @type {Array<{ taskId: string, runIdx: number, frozen: any, bands: string[] }>} */
  const jobs = []
  for (const entry of llmWork) {
    const existing = new Set((runsByTask.get(entry.frozen.taskId) || []).map(r => r.runIdx))
    for (let ri = 0; ri < RUNS; ri += 1) {
      if (existing.has(ri)) continue
      jobs.push({
        taskId: entry.frozen.taskId,
        runIdx: ri,
        frozen: entry.frozen,
        bands: [...entry.bands]
      })
    }
  }
  console.log(`[phase1-deanchor] jobs to call=${jobs.length} (skipped ok=${resumedOk})`)

  let done = 0
  let promptTokens = 0
  let completionTokens = 0
  const latencies = []
  let balanceAbort = false
  let balanceAbortError = null

  /** A2 guard 触发计数（按 run） */
  let leaderGuardEligibleRuns = 0
  let leaderGuardTriggeredRuns = 0
  /** @type {number[]} 呈现位直方图用（1-based shortIdx） */
  const a1PresentationPosHits = []
  const a1Top1PresentationPosHits = []

  await mapPool(jobs, CONCURRENCY, async job => {
    if (balanceAbort) return
    const frozen = job.frozen
    const shuffleSeed = SHUFFLE_SEEDS[job.runIdx]
    const n = frozen.candidates.length
    // 每 run 用写死种子；同 n 同 run 的 perm 可复现（打破 RRF 呈现锚定）
    const perm = fisherYatesPerm(n, mulberry32(shuffleSeed))
    const presentedRaw = applyPerm(frozen.candidates, perm)
    const presented = presentedRaw.map(synopsisSafeCandidate)
    const built = buildSynopsisPrompt(frozen.clue, presented)
    const result = await callWithParseRetry(built.messages, built.idMap)
    const call = result.call
    const parsed = result.parsed

    if (isInsufficientBalance(parsed?.parseError || call.error)) {
      balanceAbort = true
      balanceAbortError = parsed?.parseError || call.error || 'insufficient_balance'
      console.error(
        `[phase1-deanchor] ABORT: DeepSeek insufficient_balance — 停新调用，写部分产物待续跑`
      )
      return
    }

    if (typeof call.promptTokens === 'number') promptTokens += call.promptTokens
    if (typeof call.completionTokens === 'number') completionTokens += call.completionTokens
    if (typeof call.latencyMs === 'number') latencies.push(call.latencyMs)

    const a1Ids = parsed.ok && !parsed.abstain ? parsed.realIds : []
    const abstain = Boolean(parsed.ok && parsed.abstain)
    const a2Ids = applyLeaderGuard(a1Ids, frozen.keywordLeader, abstain)

    const leader = frozen.keywordLeader
    const guardEligible = Boolean(!abstain && leader?.protected && leader?.leaderId)
    if (guardEligible) leaderGuardEligibleRuns += 1
    const guardTriggered =
      guardEligible &&
      (a2Ids[0] !== a1Ids[0] ||
        a2Ids.length !== a1Ids.length ||
        a2Ids.some((id, i) => id !== a1Ids[i]))
    // 设计：护栏把 leader 置顶；若 A1 已以 leader 开头则外观不变也算「按设计生效」
    const guardAppliedAsDesigned =
      guardEligible && a2Ids[0] === leader.leaderId && a2Ids.includes(leader.leaderId)
    if (guardTriggered) leaderGuardTriggeredRuns += 1

    if (!abstain && a1Ids.length > 0) {
      for (const short of parsed.shortIds || []) {
        const pos = Number(short)
        if (Number.isFinite(pos) && pos >= 1) a1PresentationPosHits.push(pos)
      }
      const top1 = Number(parsed.shortIds?.[0])
      if (Number.isFinite(top1) && top1 >= 1) a1Top1PresentationPosHits.push(top1)
    }

    const a0Ids = frozen.fullRankedIds.slice(0, 5)
    const s5Ids = frozen.ftsRankedIds.slice(0, 5)

    // 审计：呈现序不得等于原始 RRF 序（perm 非恒等，除非 n≤1）
    const identityPerm = n <= 1 || perm.every((v, i) => v === i)

    const row = {
      taskId: frozen.taskId,
      personaId: frozen.personaId,
      bands: job.bands,
      clueType: frozen.clueType,
      runIdx: job.runIdx,
      shuffleSeed,
      perm,
      identityPerm,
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
      a1ShortIds: parsed.shortIds ?? [],
      a0Top5: a0Ids,
      s5Top5: s5Ids,
      a1Top5: a1Ids,
      a2Top5: a2Ids,
      leaderGuard: {
        eligible: guardEligible,
        triggered: guardTriggered,
        appliedAsDesigned: guardAppliedAsDesigned,
        leaderId: leader?.leaderId ?? null,
        protected: Boolean(leader?.protected),
        // 护栏依据 = keywordLeader.leaderId（词面分），与呈现位无关
        criterion: 'keywordLeader.leaderId+protected (not presentation rank)'
      },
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
      console.log(
        `[phase1-deanchor] ${done}/${jobs.length} last=${frozen.taskId} run=${job.runIdx}`
      )
    }
    await sleep(30)
  })

  /** @type {Map<string, any>} */
  const byTask = new Map()

  for (const entry of llmWork) {
    const frozen = entry.frozen
    const runs = (runsByTask.get(frozen.taskId) || []).sort((a, b) => a.runIdx - b.runIdx)
    const arms = ['a0', 's5', 'a1', 'a2']
    /** @type {any} */
    const agg = {
      taskId: frozen.taskId,
      personaId: frozen.personaId,
      bands: [...entry.bands],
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

    byTask.set(frozen.taskId, agg)
  }

  // 聚合层不去重：按原始抽样名单取案（concrete 还原 100，含 overlap）
  const salvCases = casesByTaskIds(byTask, salvTaskIds)
  const concreteCases = casesByTaskIds(byTask, concreteTaskIds)
  const negCases = casesByTaskIds(byTask, negTaskIds)
  // 全量抽样并集（LLM 去重后的唯一案）— 门2/4/5 主表
  const evalCases = [...byTask.values()]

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

    for (const c of pos) {
      if (mode === 'per_run_mean') {
        const per = c.perRun[arm]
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
        }
      } else if (mode === 'any_run') {
        if (c.anyRun[arm].falseHit) negFH += 1
      } else if (mode === 'every_run') {
        if (c.everyRun[arm].falseHit) negFH += 1
      }
    }

    let abstain = 0
    let parseOk = 0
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
      netDrop: breakage - repair,
      positiveCases: n
    }
  }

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

  const a1Net5 = pairwise.any_run.A1_at5.netPp
  const a2Net5 = pairwise.any_run.A2_at5.netPp
  const a1Every5 = pairwise.every_run.A1_at5
  const a2Every5 = pairwise.every_run.A2_at5
  const bestArm = a1Net5 >= a2Net5 ? 'A1' : 'A2'
  const bestNet = Math.max(a1Net5, a2Net5)
  const bestEvery = bestArm === 'A1' ? a1Every5 : a2Every5

  // 门3：concrete R@1 net 下降（netDrop = breakage - repair）；主门取过门臂
  const concreteA1 = pairwise.concrete_ctrl_any_run.A1_at1
  const concreteA2 = pairwise.concrete_ctrl_any_run.A2_at1
  const concreteBest = bestArm === 'A1' ? concreteA1 : concreteA2
  const concreteNetDropBest = concreteBest.netDrop
  const concreteGrossBreakageBest = concreteBest.breakage

  const a0Neg = armSummaries.any_run.negative.A0.negFHRaw
  const a1Neg = armSummaries.any_run.negative.A1.negFHRaw
  const a2Neg = armSummaries.any_run.negative.A2.negFHRaw
  const bestNeg = bestArm === 'A1' ? a1Neg : a2Neg

  const citeRate = armSummaries.per_run_mean.all_sampled.A1.citationResolvableRate ?? 0

  const gates = {
    g1_ceiling: {
      pass: true,
      detail: 'Phase 0 already passed (reuse; not re-run)'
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
      rule: 'concrete/exact ctrl R@1 net drop <= 1 case (main); gross breakage recorded only',
      positiveCases: concreteBest.positiveCases,
      repairA1: concreteA1.repair,
      breakageA1: concreteA1.breakage,
      netA1: concreteA1.net,
      netDropA1: concreteA1.netDrop,
      repairA2: concreteA2.repair,
      breakageA2: concreteA2.breakage,
      netA2: concreteA2.net,
      netDropA2: concreteA2.netDrop,
      netDropBest: concreteNetDropBest,
      grossBreakageBest: concreteGrossBreakageBest,
      pass: concreteNetDropBest <= 1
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

  // 完整性：期望每案 RUNS 次 parseOk；否则门禁数字不可作终判
  let parseOkRuns = 0
  let parseFailRuns = 0
  for (const c of byTask.values()) {
    for (const r of c.runs) {
      if (r.parseOk) parseOkRuns += 1
      else parseFailRuns += 1
    }
  }
  const expectedLlmRuns = llmWork.length * RUNS
  const missingRuns = expectedLlmRuns - parseOkRuns - parseFailRuns
  const incomplete = Boolean(balanceAbort) || parseOkRuns < expectedLlmRuns || parseFailRuns > 0

  const allPass = Object.values(gates).every(g => g.pass)
  const verdict = incomplete ? '证据不足' : allPass ? '值得接' : '不值得'

  const failReasons = [
    ...(incomplete
      ? [
          `incomplete: parseOk=${parseOkRuns}/${expectedLlmRuns} fail=${parseFailRuns} missing=${missingRuns}` +
            (balanceAbort ? ` balanceAbort=${String(balanceAbortError).slice(0, 80)}` : '')
        ]
      : []),
    ...Object.entries(gates)
      .filter(([, g]) => !g.pass)
      .map(([k, g]) => `${k}: ${g.rule}`)
  ]

  // 从全量 runs（含续跑缓存）重计护栏 / 呈现位（覆盖仅新调用路径的计数）
  leaderGuardEligibleRuns = 0
  leaderGuardTriggeredRuns = 0
  a1PresentationPosHits.length = 0
  a1Top1PresentationPosHits.length = 0
  for (const c of byTask.values()) {
    for (const r of c.runs) {
      if (r.leaderGuard?.eligible) leaderGuardEligibleRuns += 1
      if (r.leaderGuard?.triggered) leaderGuardTriggeredRuns += 1
      if (!r.abstain && Array.isArray(r.a1ShortIds)) {
        for (const short of r.a1ShortIds) {
          const pos = Number(short)
          if (Number.isFinite(pos) && pos >= 1) a1PresentationPosHits.push(pos)
        }
        const top1 = Number(r.a1ShortIds[0])
        if (Number.isFinite(top1) && top1 >= 1) a1Top1PresentationPosHits.push(top1)
      }
    }
  }

  // A1 选中呈现位置分布（验洗牌后无前倾残留）
  const posHist = histogram(a1PresentationPosHits)
  const top1Hist = histogram(a1Top1PresentationPosHits)
  const presentationBias = {
    allSelectedPositions: posHist,
    top1Positions: top1Hist,
    nAllSelected: a1PresentationPosHits.length,
    nTop1: a1Top1PresentationPosHits.length,
    note: '1-based presentation shortIdx after Fisher-Yates; front-load would peak at 1'
  }

  // 与首轮同口径配对对照（any/every net 变化）
  /** @type {any} */
  let vsFirstRound = null
  if (firstRound?.pairwise) {
    const fr = firstRound.pairwise
    vsFirstRound = {
      firstRoundHead: firstRound.head ?? null,
      firstRoundVerdict: firstRound.verdict ?? null,
      any_run: {
        A1_at5: deltaPair(fr.any_run?.A1_at5, pairwise.any_run.A1_at5),
        A2_at5: deltaPair(fr.any_run?.A2_at5, pairwise.any_run.A2_at5),
        A1_at1: deltaPair(fr.any_run?.A1_at1, pairwise.any_run.A1_at1),
        A2_at1: deltaPair(fr.any_run?.A2_at1, pairwise.any_run.A2_at1)
      },
      every_run: {
        A1_at5: deltaPair(fr.every_run?.A1_at5, pairwise.every_run.A1_at5),
        A2_at5: deltaPair(fr.every_run?.A2_at5, pairwise.every_run.A2_at5)
      },
      concrete_ctrl_any_run: {
        A1_at1: deltaPair(fr.concrete_ctrl_any_run?.A1_at1, pairwise.concrete_ctrl_any_run.A1_at1),
        A2_at1: deltaPair(fr.concrete_ctrl_any_run?.A2_at1, pairwise.concrete_ctrl_any_run.A2_at1),
        note: '首轮 concrete=86（去重）；确认轮=100（还原重叠）；案数不同，net 对照仅供参考'
      }
    }
  }

  const leaderGuardReport = {
    eligibleRuns: leaderGuardEligibleRuns,
    triggeredRuns: leaderGuardTriggeredRuns,
    criterion: 'keywordLeader.protected && leaderId（词面领先者），与呈现位无关',
    appliedAsDesignedRuns: [...byTask.values()].reduce((n, c) => {
      return n + c.runs.filter(r => r.leaderGuard?.appliedAsDesigned).length
    }, 0),
    identityPermRuns: [...byTask.values()].reduce((n, c) => {
      return n + c.runs.filter(r => r.identityPerm).length
    }, 0)
  }

  const summary = {
    schemaVersion: 2,
    kind: 'sane-synopsis-phase1-deanchor',
    head,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    runDate,
    runStatus: incomplete ? 'incomplete' : 'complete',
    incompleteReason: incomplete
      ? balanceAbort
        ? 'deepseek_insufficient_balance'
        : 'parse_failures_or_missing_runs'
      : null,
    completeness: {
      expectedLlmRuns,
      parseOkRuns,
      parseFailRuns,
      missingRuns,
      resumedOkRows: resumedOk,
      balanceAbort,
      balanceAbortError: balanceAbortError ? String(balanceAbortError).slice(0, 200) : null
    },
    model: DEFAULT_MODEL,
    modelNote:
      '生产 deepseek-flash 于 2026-12-14 静默换为 V4.1-Flash-1214；探针 thinking.type=disabled；结论只对现权重成立',
    thinking: { type: 'disabled' },
    deanchor: {
      shuffleSeeds: [...SHUFFLE_SEEDS],
      runsMappedToSeeds: SHUFFLE_SEEDS.slice(0, RUNS),
      permMeaning: 'perm[presentationIndex] = originalCandidateIndex (0-based)',
      synopsisOmits: [
        'keywordScore',
        'semanticCosine',
        'rrfRank',
        'native scores',
        'RRF order hints'
      ]
    },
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
      concreteOverlapWithSalvageable: overlapTaskIds.length,
      negatives: negatives.length,
      llmUniqueCases: llmWork.length,
      aggregateListsNoDedup: {
        salvageable: salvTaskIds.length,
        concrete_ctrl: concreteTaskIds.length,
        negative: negTaskIds.length
      },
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
    presentationBias,
    leaderGuardReport,
    vsFirstRound,
    gatesAuthoritative: !incomplete,
    gates: Object.fromEntries(
      Object.entries(gates).map(([k, g]) => [
        k,
        incomplete
          ? { ...g, authoritative: false, note: 'incomplete — not for verdict' }
          : { ...g, authoritative: true }
      ])
    ),
    /** 二级红线：只记录不判门 */
    grossBreakageSecondary: {
      arm: bestArm,
      concreteR1GrossBreakage: concreteGrossBreakageBest,
      concreteR1Repair: concreteBest.repair,
      concreteR1Net: concreteBest.net,
      concreteR1NetDrop: concreteNetDropBest,
      note: incomplete
        ? 'incomplete — 二级红线数字亦不可作终判'
        : '二级红线；门3 主判仍为 netDrop<=1'
    },
    verdict,
    failReasons,
    note: incomplete
      ? '确认轮未完整（常见：DeepSeek 余额不足）。五门数字不可作终判；充值后默认续跑（SANE_PHASE1_RESUME=1）跳过已 parseOk。'
      : '确认轮：去锚定呈现；聚合按原始抽样名单（concrete=100）；负例误命中单独计。结论仅对记录模型权重成立。'
  }

  const summaryPath = SUMMARY_PATH
  const detailPath = DETAIL_PATH
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
  writeFileSync(
    detailPath,
    `${JSON.stringify(
      {
        schemaVersion: 2,
        kind: 'sane-synopsis-phase1-deanchor-cases',
        head,
        model: DEFAULT_MODEL,
        runDate,
        shuffleSeeds: [...SHUFFLE_SEEDS],
        caseCount: byTask.size,
        salvTaskIds,
        concreteTaskIds,
        overlapTaskIds,
        cases: [...byTask.values()]
      },
      null,
      2
    )}\n`,
    'utf8'
  )

  console.log(`\n判定: ${verdict}${incomplete ? ' (incomplete — 不可作终判)' : ''}`)
  console.log(
    `completeness: parseOk=${parseOkRuns}/${expectedLlmRuns} fail=${parseFailRuns} resumeKept=${resumedOk}`
  )
  console.log(`gates: ${JSON.stringify(gates, null, 2)}`)
  console.log(
    `grossBreakage(secondary)=${concreteGrossBreakageBest} netDrop=${concreteNetDropBest} concreteN=${concreteBest.positiveCases}`
  )
  console.log(
    `A1 any @5 netPp=${a1Net5.toFixed(2)} everyNet=${a1Every5.net}; A2 any @5 netPp=${a2Net5.toFixed(2)} everyNet=${a2Every5.net}`
  )
  console.log(
    `leaderGuard eligible=${leaderGuardEligibleRuns} triggered=${leaderGuardTriggeredRuns} appliedAsDesigned=${leaderGuardReport.appliedAsDesignedRuns}`
  )
  console.log(
    `citeRate=${(citeRate * 100).toFixed(2)}% cost≈$${costUsd.toFixed(4)} p50=${percentile(latencies, 50)}ms p95=${percentile(latencies, 95)}ms`
  )
  console.log(`wrote → ${summaryPath}`)
  console.log(`wrote → ${detailPath}`)
}

/**
 * @param {number[]} values
 */
function histogram(values) {
  /** @type {Record<string, number>} */
  const out = {}
  for (const v of values) {
    const k = String(v)
    out[k] = (out[k] ?? 0) + 1
  }
  return out
}

/**
 * @param {any} prev
 * @param {any} curr
 */
function deltaPair(prev, curr) {
  if (!prev || !curr) return { prev: prev ?? null, curr, deltaNetPp: null }
  return {
    prevNet: prev.net,
    prevNetPp: prev.netPp,
    currNet: curr.net,
    currNetPp: curr.netPp,
    deltaNet: curr.net - prev.net,
    deltaNetPp: curr.netPp - prev.netPp,
    prevRepair: prev.repair,
    prevBreakage: prev.breakage,
    currRepair: curr.repair,
    currBreakage: curr.breakage
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.stack || err.message : err)
  process.exitCode = 1
})
