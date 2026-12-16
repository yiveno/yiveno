/**
 * 本地直达探针 · 判定与汇总（非生产代码）。
 */

import {
  MUST_ZERO_MISDIRECT_CATEGORIES,
  type CalibrationCase,
  type CalibrationCategory
} from './calibration'
import type { DirectArmId, DirectHitVerdict } from './direct-hit'

export type CaseOutcomeKind = 'correct_direct' | 'misdirect' | 'fallback'

export interface CaseArmOutcome {
  caseId: string
  category: CalibrationCategory
  clue: string
  goldId: string | null
  verdict: DirectHitVerdict
  kind: CaseOutcomeKind
}

export interface CategoryArmStats {
  category: CalibrationCategory
  total: number
  direct: number
  correct: number
  misdirect: number
  fallback: number
}

export interface ArmSummary {
  arm: DirectArmId
  total: number
  direct: number
  correctDirect: number
  misdirect: number
  fallback: number
  precision: number
  clearExactCoverage: number
  clearExactTotal: number
  clearExactDirect: number
  byCategory: CategoryArmStats[]
  misdirectCases: CaseArmOutcome[]
  /** 四类硬门误直达数 */
  hardMisdirect: number
  /** 探索 V2 直达数（仅观察） */
  v2Direct: number
  gatePass: {
    hardMisdirectZero: boolean
    precisionOk: boolean
    clearCoverageOk: boolean
  }
}

export function classifyOutcome(c: CalibrationCase, verdict: DirectHitVerdict): CaseOutcomeKind {
  if (!verdict.isDirect) {
    return 'fallback'
  }
  if (MUST_ZERO_MISDIRECT_CATEGORIES.has(c.category)) {
    return 'misdirect'
  }
  if (c.goldId === null || verdict.topId !== c.goldId) {
    return 'misdirect'
  }
  return 'correct_direct'
}

export function summarizeArm(
  arm: DirectArmId,
  cases: readonly CalibrationCase[],
  verdicts: readonly DirectHitVerdict[]
): ArmSummary {
  if (cases.length !== verdicts.length) {
    throw new Error(`arm_length_mismatch:${arm}`)
  }

  const outcomes: CaseArmOutcome[] = []
  for (let i = 0; i < cases.length; i += 1) {
    const c = cases[i]!
    const verdict = verdicts[i]!
    outcomes.push({
      caseId: c.id,
      category: c.category,
      clue: c.clue,
      goldId: c.goldId,
      verdict,
      kind: classifyOutcome(c, verdict)
    })
  }

  const categories = [...new Set(cases.map(c => c.category))] as CalibrationCategory[]

  const byCategory: CategoryArmStats[] = categories.map(category => {
    const rows = outcomes.filter(o => o.category === category)
    return {
      category,
      total: rows.length,
      direct: rows.filter(o => o.kind !== 'fallback').length,
      correct: rows.filter(o => o.kind === 'correct_direct').length,
      misdirect: rows.filter(o => o.kind === 'misdirect').length,
      fallback: rows.filter(o => o.kind === 'fallback').length
    }
  })

  const direct = outcomes.filter(o => o.kind !== 'fallback').length
  const correctDirect = outcomes.filter(o => o.kind === 'correct_direct').length
  const misdirect = outcomes.filter(o => o.kind === 'misdirect').length
  const fallback = outcomes.filter(o => o.kind === 'fallback').length
  const precision = direct === 0 ? 1 : correctDirect / direct

  const clearRows = outcomes.filter(o => o.category === 'clear_exact')
  const clearExactDirect = clearRows.filter(o => o.kind === 'correct_direct').length
  const clearExactCoverage = clearRows.length === 0 ? 0 : clearExactDirect / clearRows.length

  const hardMisdirect = outcomes.filter(
    o => o.kind === 'misdirect' && MUST_ZERO_MISDIRECT_CATEGORIES.has(o.category)
  ).length

  const v2Direct = verdicts.filter(v => v.isDirectV2).length

  return {
    arm,
    total: outcomes.length,
    direct,
    correctDirect,
    misdirect,
    fallback,
    precision,
    clearExactCoverage,
    clearExactTotal: clearRows.length,
    clearExactDirect,
    byCategory: byCategory.sort((a, b) => a.category.localeCompare(b.category)),
    misdirectCases: outcomes.filter(o => o.kind === 'misdirect'),
    hardMisdirect,
    v2Direct,
    gatePass: {
      hardMisdirectZero: hardMisdirect === 0,
      precisionOk: precision >= 0.99,
      clearCoverageOk: clearExactCoverage >= 0.3
    }
  }
}

export function formatMisdirectList(rows: readonly CaseArmOutcome[]): string {
  if (rows.length === 0) {
    return '无'
  }
  return rows
    .map(
      r =>
        `- ${r.caseId} cat=${r.category} clue=${JSON.stringify(r.clue)} top=${r.verdict.topId} gold=${r.goldId}`
    )
    .join('\n')
}

export function formatCategoryTable(summary: ArmSummary): string {
  const header =
    '| category | total | direct | correct | misdirect | fallback |\n| --- | ---: | ---: | ---: | ---: | ---: |'
  const lines = summary.byCategory.map(
    r =>
      `| ${r.category} | ${r.total} | ${r.direct} | ${r.correct} | ${r.misdirect} | ${r.fallback} |`
  )
  return [header, ...lines].join('\n')
}
