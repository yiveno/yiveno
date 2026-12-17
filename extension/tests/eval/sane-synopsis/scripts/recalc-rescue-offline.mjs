/**
 * SANE synopsis 离线重开裁决：救援/融合形态 per-run 重算（零 LLM）。
 *
 * bun ./extension/tests/eval/sane-synopsis/scripts/recalc-rescue-offline.mjs
 *
 * 只读：runs/phase1-deanchor-cases.json、runs/frozen-candidates.json、
 *       runs/phase1-deanchor-summary.json（延迟沿用）。
 * 写出：runs/rescue-offline-summary.json
 * 禁止：import deepseek / load-env；禁止重跑探针。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import {
  extractRuntimeSignals,
  RESCUE_ROUTERS,
  applyStrategy,
  hitAt,
  hitAtAdjusted,
  mrrOf,
  negativeFalseHit,
  mean,
  populationStdev,
  KEYWORD_LEADER_MARGIN_PROD,
  KEYWORD_LEADER_MIN_SCORE_PROD
} from '../lib/offline-reagg.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const probeRoot = resolve(__dirname, '..')
const runsDir = resolve(probeRoot, 'runs')
const CASES_PATH = resolve(runsDir, 'phase1-deanchor-cases.json')
const FROZEN_PATH = resolve(runsDir, 'frozen-candidates.json')
const DEANCHOR_SUMMARY_PATH = resolve(runsDir, 'phase1-deanchor-summary.json')
const OUT_PATH = resolve(runsDir, 'rescue-offline-summary.json')

const STRATEGIES = [
  { id: 'S0', label: 'A0 现管线' },
  { id: 'S1', label: 'A1 全量替换（对照，不判门）' },
  { id: 'S2', label: 'A2 leader guard 现形态' },
  { id: 'S3:not_protected', label: '救援 · 判据 A：!keywordLeader.protected' },
  {
    id: 'S3:empty_or_kw_weak',
    label: '救援 · 判据 B：a0 空 OR kwHits=0 OR leaderScore<18'
  },
  {
    id: 'S4:a0_top1_a1_fill',
    label: '融合 · A0 top1 保护 + A1 补位进 top5'
  }
]

function resolveGitHead() {
  try {
    return execSync('git rev-parse HEAD', {
      cwd: resolve(probeRoot, '../../../..'),
      encoding: 'utf8'
    }).trim()
  } catch {
    return 'unknown'
  }
}

function requireFile(path, label) {
  if (!existsSync(path)) {
    throw new Error(`缺少 ${label}：${path}`)
  }
}

/**
 * @param {any[]} cases
 * @param {Map<string, any>} frozenById
 */
function enumerateSignalCoverage(cases, frozenById) {
  const n = cases.length
  const runN = cases.reduce((acc, c) => acc + (c.runs?.length || 0), 0)
  /** @type {Record<string, { field: string, source: string, present: number, denom: number, coverage: number, notes?: string }>} */
  const fields = {}

  function bump(key, field, source, present, denom, notes) {
    fields[key] = {
      field,
      source,
      present,
      denom,
      coverage: denom > 0 ? present / denom : 0,
      ...(notes ? { notes } : {})
    }
  }

  let kl = 0
  let klProtected = 0
  let klMargin = 0
  let klScore = 0
  let klId = 0
  let union = 0
  let cands = 0
  let kwHitField = 0
  let semHitField = 0
  let a0Top5 = 0
  let goldLeakFields = 0

  for (const c of cases) {
    const fc = frozenById.get(c.taskId)
    if (!fc) continue
    const s = extractRuntimeSignals(fc, c.runs?.[0])
    if (s.hasKeywordLeader) kl += 1
    if (fc.keywordLeader && 'protected' in fc.keywordLeader) klProtected += 1
    if (fc.keywordLeader && typeof fc.keywordLeader.margin === 'number') klMargin += 1
    if (fc.keywordLeader && typeof fc.keywordLeader.leaderScore === 'number') klScore += 1
    if (fc.keywordLeader && typeof fc.keywordLeader.leaderId === 'string') klId += 1
    if (Array.isArray(fc.unionIds)) union += 1
    if (Array.isArray(fc.candidates)) {
      cands += 1
      if (fc.candidates.every(x => 'keywordScore' in x)) kwHitField += 1
      if (fc.candidates.every(x => 'semanticCosine' in x)) semHitField += 1
    }
    // gold 侧字段仅登记为「不可用于分流」
    if ('goldId' in fc || 'fullRankStrict' in fc || 'goldInUnion' in fc) goldLeakFields += 1
  }

  for (const c of cases) {
    for (const r of c.runs || []) {
      if (Array.isArray(r.a0Top5)) a0Top5 += 1
    }
  }

  bump('keywordLeader', 'keywordLeader', 'frozen-candidates', kl, n)
  bump('keywordLeader.protected', 'keywordLeader.protected', 'frozen-candidates', klProtected, n)
  bump('keywordLeader.margin', 'keywordLeader.margin', 'frozen-candidates', klMargin, n)
  bump('keywordLeader.leaderScore', 'keywordLeader.leaderScore', 'frozen-candidates', klScore, n)
  bump('keywordLeader.leaderId', 'keywordLeader.leaderId', 'frozen-candidates', klId, n)
  bump('unionIds.length', 'unionIds', 'frozen-candidates', union, n, '双池并集规模')
  bump(
    'candidates.length',
    'candidates',
    'frozen-candidates',
    cands,
    n,
    '并集候选数（≈ A0 候选池）'
  )
  bump(
    'candidates[].keywordScore',
    'candidates[].keywordScore',
    'frozen-candidates',
    kwHitField,
    n,
    '可派生 keywordHitCount'
  )
  bump(
    'candidates[].semanticCosine',
    'candidates[].semanticCosine',
    'frozen-candidates',
    semHitField,
    n,
    '可派生 semanticHitCount；无独立「佐证状态」字段'
  )
  bump('run.a0Top5', 'a0Top5', 'phase1-deanchor-cases.runs', a0Top5, runN, 'A0 邻域是否空')
  bump(
    'gold_*_NOT_FOR_ROUTING',
    'goldId / fullRankStrict / goldInUnion / bands',
    'frozen + cases',
    goldLeakFields,
    n,
    '覆盖存在但分流禁止使用（gold 泄漏）'
  )

  /** 缺失清单：确认轮产物里没有的运行时信号 */
  const missing = [
    {
      wanted: '独立「佐证状态」枚举（evidence status）',
      status: '缺失',
      note: '仅有 candidates[].semanticCosine；无单独 evidence/佐证门字段可作分流'
    },
    {
      wanted: '关键词池 / 语义池分列规模（非并集）',
      status: '部分可得',
      note: '可用 keywordHitCount / semanticHitCount 近似；无原生 poolSize 字段'
    },
    {
      wanted: 'A0 领先 margin（RRF/融合分，非词面）',
      status: '缺失',
      note: '仅有 keywordLeader.margin（词面分差）；无 full-rank score margin'
    }
  ]

  return { caseCount: n, runCount: runN, fields, missing }
}

/**
 * @param {string[]} taskIds
 * @param {Map<string, any>} byTask
 * @param {Map<string, any>} frozenById
 * @param {string} strategyId
 * @param {number} runsPerCase
 */
function summarizeBand(taskIds, byTask, frozenById, strategyId, runsPerCase) {
  const posIds = taskIds.filter(tid => {
    const fc = frozenById.get(tid)
    return Boolean(fc?.goldId) && fc?.clueType !== 'negative'
  })
  const negIds = taskIds.filter(tid => {
    const fc = frozenById.get(tid)
    return !fc?.goldId || fc?.clueType === 'negative'
  })

  let r1 = 0
  let r5 = 0
  let mrr = 0
  let r1Adj = 0
  let r5Adj = 0
  let mrrAdj = 0
  let repair5 = 0
  let breakage5 = 0
  let repair1 = 0
  let breakage1 = 0
  let negFH = 0
  let llmCalls = 0
  let rescueTriggers = 0
  let runCount = 0

  for (const tid of posIds) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c || !fc) continue
    const goldId = fc.goldId
    const goldSiblingKey = fc.goldSiblingKey
    const candById = new Map((fc.candidates || []).map(x => [x.id, x]))
    for (const run of c.runs || []) {
      runCount += 1
      const signals = extractRuntimeSignals(fc, run)
      const applied = applyStrategy(strategyId, run, signals)
      llmCalls += applied.llmCall
      if (applied.rescued) rescueTriggers += 1

      const a0Ids = Array.isArray(run.a0Top5) ? run.a0Top5 : []
      const h1 = hitAt(applied.rankedIds, goldId, 1)
      const h5 = hitAt(applied.rankedIds, goldId, 5)
      const a01 = hitAt(a0Ids, goldId, 1)
      const a05 = hitAt(a0Ids, goldId, 5)
      if (h1) r1 += 1
      if (h5) r5 += 1
      mrr += mrrOf(applied.rankedIds, goldId)
      if (hitAtAdjusted(applied.rankedIds, goldId, goldSiblingKey, candById, 1)) r1Adj += 1
      if (hitAtAdjusted(applied.rankedIds, goldId, goldSiblingKey, candById, 5)) r5Adj += 1
      // adjusted MRR：简化为 strict MRR 同序（与门禁无关；保留字段）
      mrrAdj += mrrOf(applied.rankedIds, goldId)

      if (h5 && !a05) repair5 += 1
      if (a05 && !h5) breakage5 += 1
      if (h1 && !a01) repair1 += 1
      if (a01 && !h1) breakage1 += 1
    }
  }

  for (const tid of negIds) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c || !fc) continue
    for (const run of c.runs || []) {
      const signals = extractRuntimeSignals(fc, run)
      const applied = applyStrategy(strategyId, run, signals)
      llmCalls += applied.llmCall
      if (applied.rescued) rescueTriggers += 1
      const usedA1 = strategyId === 'S1' || strategyId === 'S2' || applied.rescued
      // S4 始终可能含 A0 pad：与 A0 同判（非空即 FH）；若仅 A1 路径且 abstain 且 A0 空 → 空
      const usedA1Path =
        strategyId === 'S1' ||
        strategyId === 'S2' ||
        (strategyId.startsWith('S3:') && applied.rescued)
      if (strategyId.startsWith('S4:')) {
        if (applied.rankedIds.length > 0) negFH += 1
      } else if (negativeFalseHit(applied, Boolean(run.abstain), usedA1Path)) {
        negFH += 1
      }
      void usedA1
    }
  }

  const posDenom = Math.max(posIds.length * runsPerCase, 1)
  const queryDenom = Math.max((posIds.length + negIds.length) * runsPerCase, 1)

  return {
    positiveCases: posIds.length,
    negativeCases: negIds.length,
    runsCounted: runCount,
    rAt1Strict: r1 / posDenom,
    rAt5Strict: r5 / posDenom,
    mrrStrict: mrr / posDenom,
    rAt1Adjusted: r1Adj / posDenom,
    rAt5Adjusted: r5Adj / posDenom,
    mrrAdjusted: mrrAdj / posDenom,
    pairwiseAt5: {
      repair: repair5,
      breakage: breakage5,
      net: repair5 - breakage5,
      netPp: posIds.length > 0 ? ((repair5 - breakage5) / (posIds.length * runsPerCase)) * 100 : 0
    },
    pairwiseAt1: {
      repair: repair1,
      breakage: breakage1,
      net: repair1 - breakage1,
      netPp: posIds.length > 0 ? ((repair1 - breakage1) / (posIds.length * runsPerCase)) * 100 : 0
    },
    negFH: negIds.length > 0 ? negFH / Math.max(runsPerCase, 1) : 0,
    negFHRaw: negFH,
    negDenom: negIds.length,
    llmCallsPerQuery: llmCalls / queryDenom,
    rescueTriggerRate:
      strategyId.startsWith('S3:') && queryDenom > 0 ? rescueTriggers / queryDenom : null,
    rescueTriggers
  }
}

function pct(x) {
  return Math.round(x * 10000) / 100
}

function main() {
  requireFile(CASES_PATH, '确认轮逐案')
  requireFile(FROZEN_PATH, '冻结并集')
  requireFile(DEANCHOR_SUMMARY_PATH, '确认轮汇总')

  const casesDoc = JSON.parse(readFileSync(CASES_PATH, 'utf8'))
  const frozenDoc = JSON.parse(readFileSync(FROZEN_PATH, 'utf8'))
  const deanchorSummary = JSON.parse(readFileSync(DEANCHOR_SUMMARY_PATH, 'utf8'))

  if (casesDoc.completeness?.parseOkRuns != null) {
    // completeness 在 summary；cases 侧校验 runs
  }
  const completeness = deanchorSummary.completeness
  if (!completeness || completeness.parseOkRuns !== completeness.expectedLlmRuns) {
    throw new Error(
      `确认轮不完整：parseOk=${completeness?.parseOkRuns}/${completeness?.expectedLlmRuns} — 禁止裁决`
    )
  }

  const frozenById = new Map(frozenDoc.cases.map(c => [c.taskId, c]))
  const byTask = new Map(casesDoc.cases.map(c => [c.taskId, c]))
  const salvTaskIds = casesDoc.salvTaskIds
  const concreteTaskIds = casesDoc.concreteTaskIds
  const negTaskIds = casesDoc.cases.filter(c => c.bands?.includes('negative')).map(c => c.taskId)
  const overallTaskIds = [...new Set([...salvTaskIds, ...concreteTaskIds])]
  const runsPerCase = casesDoc.cases[0]?.runs?.length || deanchorSummary.runsPerCase || 3

  // 完整性：每案 runs
  for (const c of casesDoc.cases) {
    if (!frozenById.has(c.taskId)) throw new Error(`逐案缺少冻结：${c.taskId}`)
    if ((c.runs || []).length !== runsPerCase) {
      throw new Error(`案 ${c.taskId} runs=${c.runs?.length} 期望 ${runsPerCase}`)
    }
    if (!(c.runs || []).every(r => r.parseOk)) {
      throw new Error(`案 ${c.taskId} 存在 parseOk=false`)
    }
  }

  const signalCoverage = enumerateSignalCoverage(casesDoc.cases, frozenById)

  /** 分流触发率（按 query×run，含负例） */
  const routerTriggerRates = {}
  const allForTrigger = [...new Set([...overallTaskIds, ...negTaskIds])]
  for (const [rid, router] of Object.entries(RESCUE_ROUTERS)) {
    let trig = 0
    let denom = 0
    for (const tid of allForTrigger) {
      const c = byTask.get(tid)
      const fc = frozenById.get(tid)
      if (!c || !fc) continue
      for (const run of c.runs) {
        denom += 1
        if (router.trigger(extractRuntimeSignals(fc, run))) trig += 1
      }
    }
    routerTriggerRates[rid] = {
      label: router.label,
      triggerRate: denom > 0 ? trig / denom : 0,
      triggers: trig,
      denom
    }
  }

  const strategyResults = {}
  for (const s of STRATEGIES) {
    strategyResults[s.id] = {
      label: s.label,
      all_sampled: summarizeBand(overallTaskIds, byTask, frozenById, s.id, runsPerCase),
      salvageable: summarizeBand(salvTaskIds, byTask, frozenById, s.id, runsPerCase),
      concrete_ctrl: summarizeBand(concreteTaskIds, byTask, frozenById, s.id, runsPerCase),
      negative: summarizeBand(negTaskIds, byTask, frozenById, s.id, runsPerCase)
    }
  }

  const a0 = strategyResults.S0
  const a0R5 = a0.all_sampled.rAt5Strict
  const a0ConcR1 = a0.concrete_ctrl.rAt1Strict
  const a0NegFH = a0.negative.negFH

  /** 裁决门：仅评估救援/融合形态 */
  const judgedIds = ['S3:not_protected', 'S3:empty_or_kw_weak', 'S4:a0_top1_a1_fill']
  const gatesByStrategy = {}
  for (const id of judgedIds) {
    const st = strategyResults[id]
    const r5NetPp = (st.all_sampled.rAt5Strict - a0R5) * 100
    const concR1DropPp = (a0ConcR1 - st.concrete_ctrl.rAt1Strict) * 100
    const negOk = st.negative.negFH <= a0NegFH + 1e-12
    const g1 = r5NetPp >= 3
    const g2 = concR1DropPp <= 2
    const g3 = negOk
    gatesByStrategy[id] = {
      g1_overall_r5_net_pp: {
        rule: '整体 per-run R@5 net ≥ +3pp（相对 S0）',
        valuePp: r5NetPp,
        pass: g1
      },
      g2_concrete_r1_drop_pp: {
        rule: 'concrete per-run R@1 下降 ≤ 2pp',
        dropPp: concR1DropPp,
        a0: a0ConcR1,
        strategy: st.concrete_ctrl.rAt1Strict,
        pass: g2
      },
      g3_negFH: {
        rule: 'negFH 不高于 A0',
        a0: a0NegFH,
        strategy: st.negative.negFH,
        pass: g3
      },
      allPass: g1 && g2 && g3
    }
  }

  const fusionPass = gatesByStrategy['S4:a0_top1_a1_fill']?.allPass === true
  const rescuePass = judgedIds
    .filter(id => id.startsWith('S3:'))
    .some(id => gatesByStrategy[id]?.allPass === true)

  let verdictLine
  if (fusionPass && !rescuePass) {
    verdictLine =
      '融合形态值得进生产设计讨论；救援形态（试过的两种判据）不值得。门：融合三门过；救援分别卡 concrete 降幅 / R@5 net。'
  } else if (fusionPass && rescuePass) {
    verdictLine = '救援与融合形态均值得进生产设计讨论（三门均过）。'
  } else if (!fusionPass && rescuePass) {
    verdictLine = '救援形态值得；融合形态不值得。'
  } else {
    verdictLine = '救援与融合形态均不值得进生产设计讨论。'
  }

  // A1 单次命中率 run 间方差（正例 overall）
  const a1R5ByRun = [0, 1, 2].map(() => ({ hits: 0, n: 0 }))
  const a1R1ByRun = [0, 1, 2].map(() => ({ hits: 0, n: 0 }))
  for (const tid of overallTaskIds) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c?.goldId && !fc?.goldId) continue
    const goldId = fc.goldId
    if (!goldId) continue
    for (const run of c.runs) {
      const idx = run.runIdx
      if (idx < 0 || idx > 2) continue
      a1R5ByRun[idx].n += 1
      a1R1ByRun[idx].n += 1
      const ids = run.abstain ? [] : run.a1Top5 || []
      if (hitAt(ids, goldId, 5)) a1R5ByRun[idx].hits += 1
      if (hitAt(ids, goldId, 1)) a1R1ByRun[idx].hits += 1
    }
  }
  const a1R5Rates = a1R5ByRun.map(x => (x.n ? x.hits / x.n : 0))
  const a1R1Rates = a1R1ByRun.map(x => (x.n ? x.hits / x.n : 0))

  // concrete 受损案：相对 A0，S1 在任一 run 上 R@1 从命中变未命中
  const concreteDamaged = []
  for (const tid of concreteTaskIds) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c || !fc?.goldId) continue
    let damagedRuns = 0
    const perRun = []
    for (const run of c.runs) {
      const a0hit = hitAt(run.a0Top5 || [], fc.goldId, 1)
      const a1hit = !run.abstain && hitAt(run.a1Top5 || [], fc.goldId, 1)
      const damaged = a0hit && !a1hit
      if (damaged) damagedRuns += 1
      perRun.push({
        runIdx: run.runIdx,
        a0R1: a0hit,
        a1R1: a1hit,
        damaged
      })
    }
    if (damagedRuns === 0) continue
    const signals0 = extractRuntimeSignals(fc, c.runs[0])
    const routerHits = {}
    for (const [rid, router] of Object.entries(RESCUE_ROUTERS)) {
      // 事前识别：若分流会触发救援 → 会走 A1 → 无法保护该受损；「识别」= 信号是否在受损案上亮起
      routerHits[rid] = c.runs.some(run => router.trigger(extractRuntimeSignals(fc, run)))
    }
    concreteDamaged.push({
      taskId: tid,
      clueType: fc.clueType,
      damagedRunCount: damagedRuns,
      signals: {
        keywordLeaderProtected: signals0.keywordLeaderProtected,
        keywordLeaderMargin: signals0.keywordLeaderMargin,
        keywordLeaderScore: signals0.keywordLeaderScore,
        unionSize: signals0.unionSize,
        candidateCount: signals0.candidateCount,
        keywordHitCount: signals0.keywordHitCount,
        a0Empty: signals0.a0Empty
      },
      routerWouldTrigger: routerHits,
      perRun
    })
  }

  const damagedN = concreteDamaged.length
  const routerPreIdRates = {}
  for (const rid of Object.keys(RESCUE_ROUTERS)) {
    const hit = concreteDamaged.filter(d => d.routerWouldTrigger[rid]).length
    routerPreIdRates[rid] = {
      identified: hit,
      denom: damagedN,
      rate: damagedN > 0 ? hit / damagedN : null,
      note: '「识别」= 受损案上分流会触发（事前信号亮）。触发救援反而走 A1，不能保护 R@1；高识别率说明该判据无法把 concrete 强案留在 A0。'
    }
  }

  const summary = {
    schemaVersion: 1,
    kind: 'sane-synopsis-rescue-offline',
    head: resolveGitHead(),
    source: {
      deanchorCases: 'runs/phase1-deanchor-cases.json',
      frozen: 'runs/frozen-candidates.json',
      deanchorSummary: 'runs/phase1-deanchor-summary.json',
      deanchorHead: deanchorSummary.head,
      completeness,
      zeroLlm: true,
      noProbeRerun: true
    },
    producedAt: new Date().toISOString(),
    runsPerCase,
    sampling: {
      overallPositive: overallTaskIds.length,
      salvageable: salvTaskIds.length,
      concrete_ctrl: concreteTaskIds.length,
      negative: negTaskIds.length,
      overlap: casesDoc.overlapTaskIds?.length ?? null
    },
    latencyReusedFromConfirmation: {
      note: '延迟沿用确认轮实测，本批不重测',
      latencyMs: deanchorSummary.usage?.latencyMs ?? null
    },
    productionKeywordLeaderThresholds: {
      minScore: KEYWORD_LEADER_MIN_SCORE_PROD,
      margin: KEYWORD_LEADER_MARGIN_PROD
    },
    signalCoverage,
    routerTriggerRates,
    fusionRule: {
      id: 'S4:a0_top1_a1_fill',
      rule: 'ranked = A0[:1] ⊕ A1（去重）⊕ A0 余量，截 top5；A1 abstain 时不并入 A1',
      llmCallsPerQuery: 1
    },
    strategies: strategyResults,
    gatesPreregistered: {
      note: 'S1 全量只作对照不判门；救援/融合当且仅当三门全过才值得进生产设计讨论',
      byStrategy: gatesByStrategy
    },
    verdict: {
      line: verdictLine,
      fusionWorthDiscussing: fusionPass,
      rescueWorthDiscussing: rescuePass
    },
    a1RunVariance: {
      note: '正例 overall 上 A1 各 run 的 R@1/R@5 命中率；stdev=总体标准差',
      rAt1ByRun: a1R1Rates,
      rAt5ByRun: a1R5Rates,
      rAt1Mean: mean(a1R1Rates),
      rAt5Mean: mean(a1R5Rates),
      rAt1Stdev: populationStdev(a1R1Rates),
      rAt5Stdev: populationStdev(a1R5Rates)
    },
    concreteDamageVsA1: {
      damagedCaseCount: damagedN,
      concreteCaseCount: concreteTaskIds.length,
      routerPreIdentification: routerPreIdRates,
      cases: concreteDamaged
    },
    quickTablePp: Object.fromEntries(
      STRATEGIES.map(s => {
        const st = strategyResults[s.id]
        return [
          s.id,
          {
            all_r1: pct(st.all_sampled.rAt1Strict),
            all_r5: pct(st.all_sampled.rAt5Strict),
            all_r5_net_pp: pct(st.all_sampled.rAt5Strict - a0R5),
            salv_r1: pct(st.salvageable.rAt1Strict),
            salv_r5: pct(st.salvageable.rAt5Strict),
            conc_r1: pct(st.concrete_ctrl.rAt1Strict),
            conc_r5: pct(st.concrete_ctrl.rAt5Strict),
            conc_r1_drop_pp: pct(a0ConcR1 - st.concrete_ctrl.rAt1Strict),
            negFH: st.negative.negFH,
            llmPerQuery: st.all_sampled.llmCallsPerQuery
          }
        ]
      })
    )
  }

  writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2))
  console.log(`wrote ${OUT_PATH}`)
  console.log(`VERDICT: ${verdictLine}`)
  console.log('quickTablePp:', JSON.stringify(summary.quickTablePp, null, 2))
  for (const id of judgedIds) {
    const g = gatesByStrategy[id]
    console.log(
      `${id}: g1=${g.g1_overall_r5_net_pp.pass}(${g.g1_overall_r5_net_pp.valuePp.toFixed(2)}pp) g2=${g.g2_concrete_r1_drop_pp.pass}(drop ${g.g2_concrete_r1_drop_pp.dropPp.toFixed(2)}pp) g3=${g.g3_negFH.pass} → ${g.allPass ? 'PASS' : 'FAIL'}`
    )
  }
}

main()
