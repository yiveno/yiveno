/**
 * SANE synopsis 融合层实现前离线核数（零 LLM）：abstain 门 / protected 跳过 / 组合形态。
 *
 * bun ./extension/tests/eval/sane-synopsis/scripts/recalc-fusion-gates-offline.mjs
 *
 * 只读：runs/phase1-deanchor-cases.json、runs/frozen-candidates.json、
 *       runs/phase1-deanchor-summary.json、runs/rescue-offline-summary.json（S4 对照）。
 * 写出：runs/fusion-gates-offline-summary.json
 * 禁止：import deepseek / load-env；禁止重跑探针。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import {
  extractRuntimeSignals,
  applyStrategy,
  hitAt,
  KEYWORD_LEADER_MARGIN_PROD,
  KEYWORD_LEADER_MIN_SCORE_PROD
} from '../lib/offline-reagg.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const probeRoot = resolve(__dirname, '..')
const runsDir = resolve(probeRoot, 'runs')
const CASES_PATH = resolve(runsDir, 'phase1-deanchor-cases.json')
const FROZEN_PATH = resolve(runsDir, 'frozen-candidates.json')
const DEANCHOR_SUMMARY_PATH = resolve(runsDir, 'phase1-deanchor-summary.json')
const RESCUE_SUMMARY_PATH = resolve(runsDir, 'rescue-offline-summary.json')
const OUT_PATH = resolve(runsDir, 'fusion-gates-offline-summary.json')

/** concrete R@1 误拦降幅上限（pp）；超过 → abstain 门不通过 */
const ABSTAIN_CONCRETE_R1_DROP_MAX_PP = 2
/** protected 跳过导致整体 R@5 net 损失上限（pp）；超过 → 不建议跳过 */
const PROT_SKIP_R5_LOSS_MAX_PP = 1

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

function pct(x) {
  return Math.round(x * 10000) / 100
}

function isNegativeCase(fc, c) {
  return !fc?.goldId || fc?.clueType === 'negative' || (c.bands || []).includes('negative')
}

/**
 * @param {string[]} taskIds
 * @param {Map<string, any>} byTask
 * @param {Map<string, any>} frozenById
 * @param {string} strategyId
 * @param {number} runsPerCase
 * @param {{ alsoNegIds?: string[] }} [extra]
 */
function summarizePositiveBand(taskIds, byTask, frozenById, strategyId, runsPerCase, extra = {}) {
  let r1 = 0
  let r5 = 0
  let s0r1 = 0
  let s0r5 = 0
  let llmCalls = 0
  let runCount = 0

  for (const tid of taskIds) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c || !fc?.goldId) continue
    const goldId = fc.goldId
    for (const run of c.runs || []) {
      runCount += 1
      const signals = extractRuntimeSignals(fc, run)
      const applied = applyStrategy(strategyId, run, signals)
      const s0 = applyStrategy('S0', run, signals)
      llmCalls += applied.llmCall
      if (hitAt(applied.rankedIds, goldId, 1)) r1 += 1
      if (hitAt(applied.rankedIds, goldId, 5)) r5 += 1
      if (hitAt(s0.rankedIds, goldId, 1)) s0r1 += 1
      if (hitAt(s0.rankedIds, goldId, 5)) s0r5 += 1
    }
  }

  let negFHRaw = 0
  let negLlm = 0
  let negRunCount = 0
  const negIds = extra.alsoNegIds || []
  for (const tid of negIds) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c || !fc) continue
    for (const run of c.runs || []) {
      negRunCount += 1
      const signals = extractRuntimeSignals(fc, run)
      const applied = applyStrategy(strategyId, run, signals)
      negLlm += applied.llmCall
      if (applied.rankedIds.length > 0) negFHRaw += 1
    }
  }

  const posDenom = Math.max(taskIds.length * runsPerCase, 1)
  const queryDenom = Math.max(runCount + negRunCount, 1)

  return {
    positiveCases: taskIds.length,
    runsCounted: runCount,
    rAt1Strict: r1 / posDenom,
    rAt5Strict: r5 / posDenom,
    rAt5NetPp: ((r5 - s0r5) / posDenom) * 100,
    rAt1NetPp: ((r1 - s0r1) / posDenom) * 100,
    s0RAt1: s0r1 / posDenom,
    s0RAt5: s0r5 / posDenom,
    negFH: negIds.length > 0 ? negFHRaw / Math.max(runsPerCase, 1) : null,
    negFHRaw: negIds.length > 0 ? negFHRaw : null,
    llmCallsPerQuery: (llmCalls + negLlm) / queryDenom
  }
}

function main() {
  requireFile(CASES_PATH, '确认轮逐案')
  requireFile(FROZEN_PATH, '冻结并集')
  requireFile(DEANCHOR_SUMMARY_PATH, '确认轮汇总')

  const casesDoc = JSON.parse(readFileSync(CASES_PATH, 'utf8'))
  const frozenDoc = JSON.parse(readFileSync(FROZEN_PATH, 'utf8'))
  const deanchorSummary = JSON.parse(readFileSync(DEANCHOR_SUMMARY_PATH, 'utf8'))
  const rescueSummary = existsSync(RESCUE_SUMMARY_PATH)
    ? JSON.parse(readFileSync(RESCUE_SUMMARY_PATH, 'utf8'))
    : null

  const completeness = deanchorSummary.completeness
  if (!completeness || completeness.parseOkRuns !== completeness.expectedLlmRuns) {
    throw new Error(
      `确认轮不完整：parseOk=${completeness?.parseOkRuns}/${completeness?.expectedLlmRuns} — 禁止核数`
    )
  }

  const frozenById = new Map(frozenDoc.cases.map(c => [c.taskId, c]))
  const byTask = new Map(casesDoc.cases.map(c => [c.taskId, c]))
  const salvTaskIds = casesDoc.salvTaskIds
  const concreteTaskIds = casesDoc.concreteTaskIds
  const negTaskIds = casesDoc.cases.filter(c => c.bands?.includes('negative')).map(c => c.taskId)
  const overallTaskIds = [...new Set([...salvTaskIds, ...casesDoc.concreteTaskIds])]
  const runsPerCase = casesDoc.cases[0]?.runs?.length || deanchorSummary.runsPerCase || 3
  const salvSet = new Set(salvTaskIds)
  const concreteSet = new Set(concreteTaskIds)

  for (const c of casesDoc.cases) {
    if (!frozenById.has(c.taskId)) throw new Error(`逐案缺少冻结：${c.taskId}`)
    if ((c.runs || []).length !== runsPerCase) {
      throw new Error(`案 ${c.taskId} runs=${c.runs?.length} 期望 ${runsPerCase}`)
    }
    if (!(c.runs || []).every(r => r.parseOk)) {
      throw new Error(`案 ${c.taskId} 存在 parseOk=false`)
    }
  }

  // ─── 1) abstain 门表 ───
  let a1AbsPosRaw = 0
  let a1AbsNegRaw = 0
  let posRunCount = 0
  let negRunCount = 0

  let s4NegFHRaw = 0
  let gateNegFHRaw = 0
  let interceptRaw = 0

  /** 正例被门清空（mode=abstain_empty） */
  let falseEmptyAllRaw = 0
  let falseEmptySalvRaw = 0
  let falseEmptyConcRaw = 0
  /** 相对 S4：命中变未命中 */
  let breakR1AllRaw = 0
  let breakR5AllRaw = 0
  let breakR1ConcRaw = 0
  let breakR5ConcRaw = 0

  let s4ConcR1 = 0
  let gateConcR1 = 0
  let s0ConcR1 = 0

  for (const tid of [...overallTaskIds, ...negTaskIds]) {
    const c = byTask.get(tid)
    const fc = frozenById.get(tid)
    if (!c || !fc) continue
    const neg = isNegativeCase(fc, c)
    for (const run of c.runs) {
      const signals = extractRuntimeSignals(fc, run)
      const s4 = applyStrategy('S4:a0_top1_a1_fill', run, signals)
      const gated = applyStrategy('S4:abstain_gate', run, signals)

      if (neg) {
        negRunCount += 1
        if (run.abstain) a1AbsNegRaw += 1
        if (s4.rankedIds.length > 0) s4NegFHRaw += 1
        if (gated.rankedIds.length > 0) gateNegFHRaw += 1
        if (s4.rankedIds.length > 0 && gated.rankedIds.length === 0) interceptRaw += 1
      } else {
        posRunCount += 1
        if (run.abstain) a1AbsPosRaw += 1
        const goldId = fc.goldId
        const s4h1 = hitAt(s4.rankedIds, goldId, 1)
        const s4h5 = hitAt(s4.rankedIds, goldId, 5)
        const gh1 = hitAt(gated.rankedIds, goldId, 1)
        const gh5 = hitAt(gated.rankedIds, goldId, 5)

        if (gated.mode === 'abstain_empty') {
          falseEmptyAllRaw += 1
          if (salvSet.has(tid)) falseEmptySalvRaw += 1
          if (concreteSet.has(tid)) falseEmptyConcRaw += 1
        }
        if (s4h1 && !gh1) breakR1AllRaw += 1
        if (s4h5 && !gh5) breakR5AllRaw += 1

        if (concreteSet.has(tid)) {
          if (s4h1) s4ConcR1 += 1
          if (gh1) gateConcR1 += 1
          if (hitAt(run.a0Top5 || [], goldId, 1)) s0ConcR1 += 1
          if (s4h1 && !gh1) breakR1ConcRaw += 1
          if (s4h5 && !gh5) breakR5ConcRaw += 1
        }
      }
    }
  }

  const concDenom = Math.max(concreteTaskIds.length * runsPerCase, 1)
  const abstainConcreteR1DropPp = ((s4ConcR1 - gateConcR1) / concDenom) * 100
  const abstainGatePass = abstainConcreteR1DropPp <= ABSTAIN_CONCRETE_R1_DROP_MAX_PP

  const abstainGateTable = {
    rule: 'A1 abstain ∧ !keywordLeader.protected → 诚实空；abstain ∧ protected → 保留 A0 top1；否则 S4',
    a1AbstainRate: {
      positive: {
        raw: a1AbsPosRaw,
        denom: posRunCount,
        rate: posRunCount > 0 ? a1AbsPosRaw / posRunCount : null
      },
      negative: {
        raw: a1AbsNegRaw,
        denom: negRunCount,
        rate: negRunCount > 0 ? a1AbsNegRaw / negRunCount : null
      }
    },
    negativeInterception: {
      negativeCases: negTaskIds.length,
      s4NegFH: s4NegFHRaw / runsPerCase,
      s4NegFHRaw,
      gateNegFH: gateNegFHRaw / runsPerCase,
      gateNegFHRaw,
      interceptRaw,
      interceptMean: interceptRaw / runsPerCase,
      interceptRateOfNegRuns: negRunCount > 0 ? interceptRaw / negRunCount : null,
      note: '拦截 = S4 非空 FH 且门后变空；negFH 为 per-run 均值（raw / runsPerCase）'
    },
    positiveFalseBlock: {
      positiveCases: overallTaskIds.length,
      overall: {
        emptyRaw: falseEmptyAllRaw,
        emptyRate: posRunCount > 0 ? falseEmptyAllRaw / posRunCount : null,
        breakR1Raw: breakR1AllRaw,
        breakR5Raw: breakR5AllRaw
      },
      salvageable: {
        emptyRaw: falseEmptySalvRaw,
        emptyRate:
          salvTaskIds.length * runsPerCase > 0
            ? falseEmptySalvRaw / (salvTaskIds.length * runsPerCase)
            : null
      },
      concrete: {
        emptyRaw: falseEmptyConcRaw,
        emptyRate:
          concreteTaskIds.length * runsPerCase > 0
            ? falseEmptyConcRaw / (concreteTaskIds.length * runsPerCase)
            : null,
        breakR1Raw: breakR1ConcRaw,
        breakR5Raw: breakR5ConcRaw,
        rAt1_s0: s0ConcR1 / concDenom,
        rAt1_s4: s4ConcR1 / concDenom,
        rAt1_gate: gateConcR1 / concDenom,
        rAt1DropVsS4Pp: abstainConcreteR1DropPp,
        note: '误拦影响 = 相对 S4 的 concrete R@1 降幅（pp）'
      }
    },
    gate: {
      rule: `abstain 门误拦使 concrete R@1 下降 > ${ABSTAIN_CONCRETE_R1_DROP_MAX_PP}pp → 不通过`,
      concreteR1DropPp: abstainConcreteR1DropPp,
      maxPp: ABSTAIN_CONCRETE_R1_DROP_MAX_PP,
      pass: abstainGatePass
    }
  }

  // ─── 2) protected 子集表 ───
  function subsetOf(protFlag) {
    return overallTaskIds.filter(tid => {
      const fc = frozenById.get(tid)
      return Boolean(fc?.keywordLeader?.protected) === protFlag
    })
  }

  function summarizeSubset(taskIds, label) {
    const s0 = summarizePositiveBand(taskIds, byTask, frozenById, 'S0', runsPerCase)
    const s4 = summarizePositiveBand(taskIds, byTask, frozenById, 'S4:a0_top1_a1_fill', runsPerCase)
    // 子集内「跳过触发」= 对该子集一律走 A0（等价于 protected 跳过在 prot=true 上的行为）
    const skippedAsA0 = summarizePositiveBand(taskIds, byTask, frozenById, 'S0', runsPerCase)
    const r5LossVsS4Pp = (s4.rAt5Strict - skippedAsA0.rAt5Strict) * 100
    const r1LossVsS4Pp = (s4.rAt1Strict - skippedAsA0.rAt1Strict) * 100
    return {
      label,
      caseCount: taskIds.length,
      runs: taskIds.length * runsPerCase,
      s0: { rAt1: s0.rAt1Strict, rAt5: s0.rAt5Strict },
      s4: {
        rAt1: s4.rAt1Strict,
        rAt5: s4.rAt5Strict,
        rAt5NetPp: s4.rAt5NetPp,
        rAt1NetPp: s4.rAt1NetPp
      },
      skipTriggerGainLoss: {
        note: '跳过触发 = 该子集改走纯 A0；增益损失 = S4 − A0（pp）',
        rAt5LossPp: r5LossVsS4Pp,
        rAt1LossPp: r1LossVsS4Pp
      }
    }
  }

  const protTrueIds = subsetOf(true)
  const protFalseIds = subsetOf(false)
  const protTrueNeg = negTaskIds.filter(tid =>
    Boolean(frozenById.get(tid)?.keywordLeader?.protected)
  ).length
  const protFalseNeg = negTaskIds.length - protTrueNeg

  // 整体：S4 vs S4+protected_skip 的 R@5 net 损失
  const overallS0 = summarizePositiveBand(overallTaskIds, byTask, frozenById, 'S0', runsPerCase, {
    alsoNegIds: negTaskIds
  })
  const overallS4 = summarizePositiveBand(
    overallTaskIds,
    byTask,
    frozenById,
    'S4:a0_top1_a1_fill',
    runsPerCase,
    { alsoNegIds: negTaskIds }
  )
  const overallProtSkip = summarizePositiveBand(
    overallTaskIds,
    byTask,
    frozenById,
    'S4:protected_skip',
    runsPerCase,
    { alsoNegIds: negTaskIds }
  )
  const protSkipR5LossPp = (overallS4.rAt5Strict - overallProtSkip.rAt5Strict) * 100
  const protSkipRecommend = protSkipR5LossPp <= PROT_SKIP_R5_LOSS_MAX_PP

  const protectedSubsetTable = {
    productionThresholds: {
      minScore: KEYWORD_LEADER_MIN_SCORE_PROD,
      margin: KEYWORD_LEADER_MARGIN_PROD
    },
    subsetScale: {
      protectedTrue: {
        positiveCases: protTrueIds.length,
        negativeCases: protTrueNeg,
        totalCases: protTrueIds.length + protTrueNeg
      },
      protectedFalse: {
        positiveCases: protFalseIds.length,
        negativeCases: protFalseNeg,
        totalCases: protFalseIds.length + protFalseNeg
      }
    },
    protectedTrue: summarizeSubset(protTrueIds, 'keywordLeader.protected === true'),
    protectedFalse: summarizeSubset(protFalseIds, 'keywordLeader.protected === false'),
    overallSkipImpact: {
      s4RAt5NetPp: overallS4.rAt5NetPp,
      protSkipRAt5NetPp: overallProtSkip.rAt5NetPp,
      rAt5LossVsS4Pp: protSkipR5LossPp,
      rAt1LossVsS4Pp: (overallS4.rAt1Strict - overallProtSkip.rAt1Strict) * 100,
      llmCallsPerQuery_s4: overallS4.llmCallsPerQuery,
      llmCallsPerQuery_protSkip: overallProtSkip.llmCallsPerQuery
    },
    gate: {
      rule: `protected 跳过使整体 R@5 net 损失 > ${PROT_SKIP_R5_LOSS_MAX_PP}pp → 不建议跳过`,
      rAt5LossPp: protSkipR5LossPp,
      maxPp: PROT_SKIP_R5_LOSS_MAX_PP,
      recommendSkip: protSkipRecommend,
      /** 过 = 损失 ≤ 阈值因而建议跳过；不过 = 损失过大不建议跳过 */
      pass: protSkipRecommend,
      conclusion: protSkipRecommend
        ? '数据支持 protected 跳过触发（整体 R@5 损失 ≤ 1pp）'
        : `数据不建议 protected 跳过触发（整体 R@5 net 损失 ${Math.round(protSkipR5LossPp * 100) / 100}pp > ${PROT_SKIP_R5_LOSS_MAX_PP}pp；protected 子集上 S4 仍有大幅 R@5 补位增益）`
    }
  }

  // ─── 3) 组合形态终表 ───
  const comboGate = summarizePositiveBand(
    overallTaskIds,
    byTask,
    frozenById,
    'S4:combo_gate',
    runsPerCase,
    { alsoNegIds: negTaskIds }
  )
  const comboBoth = summarizePositiveBand(
    overallTaskIds,
    byTask,
    frozenById,
    'S4:combo_gate_prot_skip',
    runsPerCase,
    { alsoNegIds: negTaskIds }
  )
  const comboGateSalv = summarizePositiveBand(
    salvTaskIds,
    byTask,
    frozenById,
    'S4:combo_gate',
    runsPerCase
  )
  const comboGateConc = summarizePositiveBand(
    concreteTaskIds,
    byTask,
    frozenById,
    'S4:combo_gate',
    runsPerCase
  )
  const comboBothSalv = summarizePositiveBand(
    salvTaskIds,
    byTask,
    frozenById,
    'S4:combo_gate_prot_skip',
    runsPerCase
  )
  const comboBothConc = summarizePositiveBand(
    concreteTaskIds,
    byTask,
    frozenById,
    'S4:combo_gate_prot_skip',
    runsPerCase
  )
  const s0Salv = summarizePositiveBand(salvTaskIds, byTask, frozenById, 'S0', runsPerCase)
  const s0Conc = summarizePositiveBand(concreteTaskIds, byTask, frozenById, 'S0', runsPerCase)
  const s4Salv = summarizePositiveBand(
    salvTaskIds,
    byTask,
    frozenById,
    'S4:a0_top1_a1_fill',
    runsPerCase
  )
  const s4Conc = summarizePositiveBand(
    concreteTaskIds,
    byTask,
    frozenById,
    'S4:a0_top1_a1_fill',
    runsPerCase
  )

  function roundPp(pp) {
    return Math.round(pp * 100) / 100
  }

  function row(id, label, all, salv, conc) {
    return {
      id,
      label,
      all_r1: pct(all.rAt1Strict),
      all_r5: pct(all.rAt5Strict),
      all_r5_net_pp: roundPp(all.rAt5NetPp),
      salv_r1: pct(salv.rAt1Strict),
      salv_r5: pct(salv.rAt5Strict),
      conc_r1: pct(conc.rAt1Strict),
      conc_r5: pct(conc.rAt5Strict),
      conc_r1_drop_vs_s0_pp: pct(s0Conc.rAt1Strict - conc.rAt1Strict),
      negFH: all.negFH,
      llmPerQuery: all.llmCallsPerQuery
    }
  }

  const recommendedComboId = protSkipRecommend ? 'S4:combo_gate_prot_skip' : 'S4:combo_gate'

  const comboFinalTable = {
    note: protSkipRecommend
      ? '第 2 项支持跳过 → 推荐组合含 protected 跳过'
      : '第 2 项不支持跳过 → 推荐组合 = S4 + abstain 门（不含 protected 跳过）；下表仍并列对照',
    recommendedId: recommendedComboId,
    rows: {
      S0: row('S0', 'A0 现管线', overallS0, s0Salv, s0Conc),
      'S4:a0_top1_a1_fill': row(
        'S4:a0_top1_a1_fill',
        '融合 · A0 top1 + A1 补位',
        overallS4,
        s4Salv,
        s4Conc
      ),
      'S4:combo_gate': row(
        'S4:combo_gate',
        'S4 + abstain 门',
        comboGate,
        comboGateSalv,
        comboGateConc
      ),
      'S4:combo_gate_prot_skip': row(
        'S4:combo_gate_prot_skip',
        'S4 + abstain 门 + protected 跳过',
        comboBoth,
        comboBothSalv,
        comboBothConc
      )
    }
  }

  // ─── 判定线汇总 ───
  const verdict = {
    abstainGate: {
      pass: abstainGatePass,
      concreteR1DropPp: abstainConcreteR1DropPp,
      detail: abstainGatePass
        ? `过：concrete R@1 误拦降幅 ${Math.round(abstainConcreteR1DropPp * 100) / 100}pp ≤ ${ABSTAIN_CONCRETE_R1_DROP_MAX_PP}pp`
        : `不过：concrete R@1 误拦降幅 ${Math.round(abstainConcreteR1DropPp * 100) / 100}pp > ${ABSTAIN_CONCRETE_R1_DROP_MAX_PP}pp`
    },
    protectedSkip: {
      pass: protSkipRecommend,
      recommendSkip: protSkipRecommend,
      rAt5LossPp: protSkipR5LossPp,
      detail: protSkipRecommend
        ? `过（建议跳过）：整体 R@5 net 损失 ${Math.round(protSkipR5LossPp * 100) / 100}pp ≤ ${PROT_SKIP_R5_LOSS_MAX_PP}pp`
        : `不过（不建议跳过）：整体 R@5 net 损失 ${Math.round(protSkipR5LossPp * 100) / 100}pp > ${PROT_SKIP_R5_LOSS_MAX_PP}pp`
    },
    line: `abstain 门${abstainGatePass ? '过' : '不过'}；protected 跳过${protSkipRecommend ? '过（建议跳过）' : '不过（不建议跳过）'}；推荐组合=${recommendedComboId}`
  }

  const summary = {
    schemaVersion: 1,
    kind: 'sane-synopsis-fusion-gates-offline',
    head: resolveGitHead(),
    source: {
      deanchorCases: 'runs/phase1-deanchor-cases.json',
      frozen: 'runs/frozen-candidates.json',
      deanchorSummary: 'runs/phase1-deanchor-summary.json',
      rescueOfflineSummary: rescueSummary ? 'runs/rescue-offline-summary.json' : null,
      deanchorHead: deanchorSummary.head,
      rescueHead: rescueSummary?.head ?? null,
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
    thresholds: {
      abstainConcreteR1DropMaxPp: ABSTAIN_CONCRETE_R1_DROP_MAX_PP,
      protSkipR5LossMaxPp: PROT_SKIP_R5_LOSS_MAX_PP,
      keywordLeaderMinScore: KEYWORD_LEADER_MIN_SCORE_PROD,
      keywordLeaderMargin: KEYWORD_LEADER_MARGIN_PROD
    },
    abstainGateTable,
    protectedSubsetTable,
    comboFinalTable,
    verdict
  }

  writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2))
  console.log(`wrote ${OUT_PATH}`)
  console.log(`VERDICT: ${verdict.line}`)
  console.log('\n--- abstain 门 ---')
  console.log(
    JSON.stringify(
      {
        a1AbsPos: abstainGateTable.a1AbstainRate.positive,
        a1AbsNeg: abstainGateTable.a1AbstainRate.negative,
        negIntercept: abstainGateTable.negativeInterception,
        posFalseBlock: abstainGateTable.positiveFalseBlock,
        gate: abstainGateTable.gate
      },
      null,
      2
    )
  )
  console.log('\n--- protected 子集 ---')
  console.log(
    JSON.stringify(
      {
        scale: protectedSubsetTable.subsetScale,
        protTrue: {
          n: protectedSubsetTable.protectedTrue.caseCount,
          s4NetR5: protectedSubsetTable.protectedTrue.s4.rAt5NetPp,
          lossIfSkip: protectedSubsetTable.protectedTrue.skipTriggerGainLoss
        },
        protFalse: {
          n: protectedSubsetTable.protectedFalse.caseCount,
          s4NetR5: protectedSubsetTable.protectedFalse.s4.rAt5NetPp,
          lossIfSkip: protectedSubsetTable.protectedFalse.skipTriggerGainLoss
        },
        overall: protectedSubsetTable.overallSkipImpact,
        gate: protectedSubsetTable.gate
      },
      null,
      2
    )
  )
  console.log('\n--- 组合终表 ---')
  console.log(JSON.stringify(comboFinalTable.rows, null, 2))
}

main()
