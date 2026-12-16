/**
 * 本地直达探针 · 校准集跑数入口（非生产代码）。
 */

import { assertCalibrationCounts, buildCalibrationCases, type CalibrationCase } from './calibration'
import { evaluateDirectArm, type DirectHitVerdict } from './direct-hit'
import { formatCategoryTable, formatMisdirectList, summarizeArm, type ArmSummary } from './metrics'
import {
  NEGATION_MARKERS,
  TIME_MARKERS,
  QUESTION_COMMAND_MARKERS,
  TYPE_WORD_MARKERS,
  PREFERENCE_MOOD_MARKERS
} from './eligibility'
import type { LatencyReport } from './latency'
import type { FrozenProbeReport } from './frozen-run'

export interface CalibrationProbeReport {
  caseCount: number
  markerLexicons: {
    negation: readonly string[]
    time: readonly string[]
    questionCommand: readonly string[]
    typeWord: readonly string[]
    preferenceMood: readonly string[]
  }
  A: ArmSummary
  B: ArmSummary
  categoryTableA: string
  categoryTableB: string
  misdirectListA: string
  misdirectListB: string
}

export function runCalibrationProbe(cases?: CalibrationCase[]): CalibrationProbeReport {
  const built = cases ?? buildCalibrationCases()
  assertCalibrationCounts(built)

  const verdictsA: DirectHitVerdict[] = []
  const verdictsB: DirectHitVerdict[] = []
  for (const c of built) {
    verdictsA.push(
      evaluateDirectArm({
        arm: 'A',
        clue: c.clue,
        corpus: c.corpus,
        context: c.context
      })
    )
    verdictsB.push(
      evaluateDirectArm({
        arm: 'B',
        clue: c.clue,
        corpus: c.corpus,
        context: c.context
      })
    )
  }

  const A = summarizeArm('A', built, verdictsA)
  const B = summarizeArm('B', built, verdictsB)

  return {
    caseCount: built.length,
    markerLexicons: {
      negation: NEGATION_MARKERS,
      time: TIME_MARKERS,
      questionCommand: QUESTION_COMMAND_MARKERS,
      typeWord: TYPE_WORD_MARKERS,
      preferenceMood: PREFERENCE_MOOD_MARKERS
    },
    A,
    B,
    categoryTableA: formatCategoryTable(A),
    categoryTableB: formatCategoryTable(B),
    misdirectListA: formatMisdirectList(A.misdirectCases),
    misdirectListB: formatMisdirectList(B.misdirectCases)
  }
}

/** 判定门：校准 + 冻结 + 延迟均过才算该臂过线。 */
export function armPassesGates(args: {
  calibration: ArmSummary
  frozen: FrozenProbeReport['A'] | FrozenProbeReport['B']
  latencyPass: { hitTotal: boolean; missOverhead: boolean }
}): { pass: boolean; failures: string[] } {
  const failures: string[] = []
  if (!args.calibration.gatePass.hardMisdirectZero) {
    failures.push('calibration_hard_misdirect')
  }
  if (!args.calibration.gatePass.precisionOk) {
    failures.push(`calibration_precision:${args.calibration.precision.toFixed(4)}`)
  }
  if (!args.calibration.gatePass.clearCoverageOk) {
    failures.push(`calibration_clear_coverage:${args.calibration.clearExactCoverage.toFixed(4)}`)
  }
  if (args.frozen.hardMisdirect > 0) {
    failures.push(`frozen_hard_misdirect:${args.frozen.hardMisdirect}`)
  }
  if (args.frozen.precision < 0.99) {
    failures.push(`frozen_precision:${args.frozen.precision.toFixed(4)}`)
  }
  // 冻结 exact 覆盖也按 ≥30%（与清晰类门对齐）
  if (args.frozen.exactCoverage < 0.3) {
    failures.push(`frozen_exact_coverage:${args.frozen.exactCoverage.toFixed(4)}`)
  }
  if (!args.latencyPass.hitTotal) {
    failures.push('latency_hit_total_p95')
  }
  if (!args.latencyPass.missOverhead) {
    failures.push('latency_miss_overhead_p95')
  }
  return { pass: failures.length === 0, failures }
}

export function decideProbeVerdict(args: {
  calibration: CalibrationProbeReport
  frozen: FrozenProbeReport
  latency: LatencyReport
}): {
  line: string
  A: ReturnType<typeof armPassesGates>
  B: ReturnType<typeof armPassesGates>
} {
  const A = armPassesGates({
    calibration: args.calibration.A,
    frozen: args.frozen.A,
    latencyPass: args.latency.budgetPass.A
  })
  const B = armPassesGates({
    calibration: args.calibration.B,
    frozen: args.frozen.B,
    latencyPass: args.latency.budgetPass.B
  })

  let line: string
  if (A.pass && B.pass) {
    const pick =
      args.calibration.A.clearExactCoverage >= args.calibration.B.clearExactCoverage ? 'A' : 'B'
    line = `过线：双臂均过，选覆盖更高的 ${pick} 臂（清晰覆盖 A=${args.calibration.A.clearExactCoverage.toFixed(3)} B=${args.calibration.B.clearExactCoverage.toFixed(3)}）`
  } else if (A.pass) {
    line = `过线：仅 A 臂`
  } else if (B.pass) {
    line = `过线：仅 B 臂`
  } else {
    line = `No-Go：双臂均不过；A 死于 [${A.failures.join(', ')}]；B 死于 [${B.failures.join(', ')}]`
  }
  return { line, A, B }
}
