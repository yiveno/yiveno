/**
 * Recall 本地直达离线探针主跑（非生产代码）。
 *
 * 预注册直达标准（跑数后不许改）：
 * 资格门合格 ∧ vault conformance 入选恰好 1 ∧ phraseHit ∧ 短语在 title|pageTitle|note。
 * V2 仅观察。校准集配比人为，不得冒充真实清晰类占比。
 */

import { writeFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  assertCalibrationCounts,
  buildCalibrationCases,
  CALIBRATION_MIN_COUNTS
} from './calibration'
import { runFrozenValidationProbe } from './frozen-run'
import { measureLatency } from './latency'
import { decideProbeVerdict, runCalibrationProbe } from './run-probe'
import {
  NEGATION_MARKERS,
  TIME_MARKERS,
  QUESTION_COMMAND_MARKERS,
  TYPE_WORD_MARKERS,
  PREFERENCE_MOOD_MARKERS
} from './eligibility'

describe('local-direct probe', () => {
  it('校准集类别最低例数与总量 ≥300', () => {
    const cases = buildCalibrationCases()
    assertCalibrationCounts(cases)
    expect(cases.length).toBeGreaterThanOrEqual(300)
    for (const [cat, min] of Object.entries(CALIBRATION_MIN_COUNTS)) {
      const n = cases.filter(c => c.category === cat).length
      expect(n, cat).toBeGreaterThanOrEqual(min)
    }
    const zhNatural = cases.filter(
      c => c.lang === 'zh' && c.category === 'clear_exact' && !/\s/.test(c.clue)
    )
    expect(zhNatural.length).toBeGreaterThan(0)
  })

  // 冻结集 + 延迟主跑：一次性已完成（结论 No-Go）；常驻 test:run/test:must 默认跳过，避免重跑 1129 clues 双臂 + 延迟扫描并覆写 /tmp 报告。
  // 重跑须显式 LOCAL_DIRECT_PROBE_FULL=1，且须有新的预注册理由（词表/直达标准/判定门不变时勿重跑）。
  it.skipIf(process.env.LOCAL_DIRECT_PROBE_FULL !== '1')(
    '跑校准 + 冻结一次性 + 延迟并打印判定报告（默认跳过：冻结集已跑、No-Go、报告 /tmp/yiveno-local-direct-LAST-REPORT.txt；重跑须 LOCAL_DIRECT_PROBE_FULL=1 + 新预注册理由）',
    () => {
      const calibration = runCalibrationProbe()
      const frozen = runFrozenValidationProbe()
      const latency = measureLatency({ iterations: 50, warmup: 5 })
      const verdict = decideProbeVerdict({ calibration, frozen, latency })

      // 结构断言（判定门结果无论过线/No-Go 都原样报告，不在此强制绿）
      expect(calibration.caseCount).toBeGreaterThanOrEqual(300)
      expect(frozen.clueCount).toBeGreaterThan(0)
      expect(latency.corpusSize).toBe(
        latency.assumptions.excerptCount + latency.assumptions.bookmarkCount + 1
      )

      const report = [
        '======== LOCAL-DIRECT PROBE REPORT ========',
        `VERDICT: ${verdict.line}`,
        '',
        '--- 预注册直达标准 ---',
        'eligible ∧ selectedCount===1 ∧ phraseHit ∧ phrase in title|pageTitle|note',
        'profile=vault；行为/近因不参与直达判定',
        'V2 仅观察：selectedCount===1 ∧ all terms in title|pageTitle|note',
        '',
        '--- 词表（探针假设闭集） ---',
        `negation: ${[...NEGATION_MARKERS].join(' | ')}`,
        `time: ${[...TIME_MARKERS].join(' | ')}`,
        `question_command: ${[...QUESTION_COMMAND_MARKERS].join(' | ')} + trailing ?/？`,
        `type_word: ${[...TYPE_WORD_MARKERS].join(' | ')}`,
        `preference_mood: ${[...PREFERENCE_MOOD_MARKERS].join(' | ')}`,
        '',
        '--- 限度 ---',
        '校准集配比人为；不得用总体直达率冒充真实 clue 清晰类占比。',
        '',
        '--- 校准集 · A 臂 ---',
        `total=${calibration.A.total} direct=${calibration.A.direct} correct=${calibration.A.correctDirect} misdirect=${calibration.A.misdirect} fallback=${calibration.A.fallback}`,
        `precision=${calibration.A.precision.toFixed(4)} clear_coverage=${calibration.A.clearExactCoverage.toFixed(4)} (${calibration.A.clearExactDirect}/${calibration.A.clearExactTotal}) hardMisdirect=${calibration.A.hardMisdirect} v2Direct=${calibration.A.v2Direct}`,
        `gate: hard0=${calibration.A.gatePass.hardMisdirectZero} prec99=${calibration.A.gatePass.precisionOk} clear30=${calibration.A.gatePass.clearCoverageOk}`,
        `failuresA=${verdict.A.failures.join('|') || 'none'}`,
        calibration.categoryTableA,
        '误直达逐例 A:',
        calibration.misdirectListA,
        '',
        '--- 校准集 · B 臂 ---',
        `total=${calibration.B.total} direct=${calibration.B.direct} correct=${calibration.B.correctDirect} misdirect=${calibration.B.misdirect} fallback=${calibration.B.fallback}`,
        `precision=${calibration.B.precision.toFixed(4)} clear_coverage=${calibration.B.clearExactCoverage.toFixed(4)} (${calibration.B.clearExactDirect}/${calibration.B.clearExactTotal}) hardMisdirect=${calibration.B.hardMisdirect} v2Direct=${calibration.B.v2Direct}`,
        `gate: hard0=${calibration.B.gatePass.hardMisdirectZero} prec99=${calibration.B.gatePass.precisionOk} clear30=${calibration.B.gatePass.clearCoverageOk}`,
        `failuresB=${verdict.B.failures.join('|') || 'none'}`,
        calibration.categoryTableB,
        '误直达逐例 B:',
        calibration.misdirectListB,
        '',
        '--- 冻结集 validation-2026-12-07-v2（一次性） ---',
        `clues=${frozen.clueCount} path=${frozen.cluesPath}`,
        `A hardMisdirect=${frozen.A.hardMisdirect} exactCoverage=${frozen.A.exactCoverage.toFixed(4)} precision=${frozen.A.precision.toFixed(4)}`,
        ...frozen.A.byStratum.map(
          s =>
            `A ${s.stratum}: n=${s.total} correct=${s.correctDirect} mis=${s.misdirect} fb=${s.fallback} fbRate=${s.fallbackRate.toFixed(3)} cov=${s.coverage === null ? 'n/a' : s.coverage.toFixed(3)}`
        ),
        `B hardMisdirect=${frozen.B.hardMisdirect} exactCoverage=${frozen.B.exactCoverage.toFixed(4)} precision=${frozen.B.precision.toFixed(4)}`,
        ...frozen.B.byStratum.map(
          s =>
            `B ${s.stratum}: n=${s.total} correct=${s.correctDirect} mis=${s.misdirect} fb=${s.fallback} fbRate=${s.fallbackRate.toFixed(3)} cov=${s.coverage === null ? 'n/a' : s.coverage.toFixed(3)}`
        ),
        '冻结误直达 A:',
        frozen.A.misdirectCases.length === 0
          ? '无'
          : frozen.A.misdirectCases
              .map(
                c =>
                  `- ${c.clueId} ${c.stratum} clue=${JSON.stringify(c.clue)} top=${c.topId} target=${c.targetId}`
              )
              .join('\n'),
        '冻结误直达 B:',
        frozen.B.misdirectCases.length === 0
          ? '无'
          : frozen.B.misdirectCases
              .map(
                c =>
                  `- ${c.clueId} ${c.stratum} clue=${JSON.stringify(c.clue)} top=${c.topId} target=${c.targetId}`
              )
              .join('\n'),
        '',
        '--- 延迟（不含 IDB；warmup 后 50 次） ---',
        `corpus=${latency.corpusSize} excerpts=${latency.assumptions.excerptCount} bookmarks=${latency.assumptions.bookmarkCount}`,
        `fieldLens: bmTitle p50/p90=${latency.assumptions.bookmarkTitleChars.p50}/${latency.assumptions.bookmarkTitleChars.p90}; exBody p50/p90=${latency.assumptions.excerptSelectedTextChars.p50}/${latency.assumptions.excerptSelectedTextChars.p90}; noteRate=${latency.assumptions.noteRate}`,
        `scanHit A p50/p95=${latency.scanHitMs.A.p50.toFixed(2)}/${latency.scanHitMs.A.p95.toFixed(2)} B=${latency.scanHitMs.B.p50.toFixed(2)}/${latency.scanHitMs.B.p95.toFixed(2)}`,
        `hitTotal A p50/p95=${latency.hitTotalMs.A.p50.toFixed(2)}/${latency.hitTotalMs.A.p95.toFixed(2)} pass=${latency.budgetPass.A.hitTotal}`,
        `hitTotal B p50/p95=${latency.hitTotalMs.B.p50.toFixed(2)}/${latency.hitTotalMs.B.p95.toFixed(2)} pass=${latency.budgetPass.B.hitTotal}`,
        `missOverhead A p50/p95=${latency.missOverheadMs.A.p50.toFixed(2)}/${latency.missOverheadMs.A.p95.toFixed(2)} pass=${latency.budgetPass.A.missOverhead}`,
        `missOverhead B p50/p95=${latency.missOverheadMs.B.p50.toFixed(2)}/${latency.missOverheadMs.B.p95.toFixed(2)} pass=${latency.budgetPass.B.missOverhead}`,
        `gate+extract p50/p95=${latency.gateAndExtractMs.p50.toFixed(2)}/${latency.gateAndExtractMs.p95.toFixed(2)}`,
        `cacheEstimate: ${latency.cacheBenefitEstimate}`,
        '======== END REPORT ========'
      ].join('\n')

      // 报告落 /tmp，避免污染工作区（vitest 可能吞 console）
      writeFileSync('/tmp/yiveno-local-direct-LAST-REPORT.txt', `${report}\n`, 'utf8')
      expect(report).toContain('VERDICT:')
    },
    300_000
  )
})
