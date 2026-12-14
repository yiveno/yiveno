/**
 * fit-context 探针指标。
 * Round2：主指标 = Top2 均为 fit 标签（门 ≥90%）；金标 Top2 序仅次级参考、不设门。
 */

/**
 * @param {number[]} xs
 * @param {number} p
 */
export function percentile(xs, p) {
  if (xs.length === 0) return null
  const sorted = [...xs].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

/**
 * @param {string} text
 * @param {string} hintRegexSource
 */
function matchesHint(text, hintRegexSource) {
  if (!hintRegexSource) return true
  try {
    return new RegExp(hintRegexSource, 'i').test(text)
  } catch {
    return text.toLowerCase().includes(hintRegexSource.toLowerCase())
  }
}

/**
 * @param {{
 *   band: string,
 *   expectedParse: {
 *     timeLabelMustBeNull?: boolean,
 *     objectTypesMustInclude?: string[],
 *     contentTermsMustNotContain?: string[],
 *     fitContextMustNonEmpty?: boolean,
 *     softAvoidContextHint?: string
 *   },
 *   degraded: boolean,
 *   parsed: null | {
 *     timeLabel: string|null,
 *     objectTypes: string[],
 *     contentTerms: string[],
 *     fitContext: string[],
 *     softAvoidContext: string[]
 *   }
 * }[]} rows
 * @param {{
 *   objectTypeMin?: number,
 *   moodIsolationMin?: number,
 *   timeMustBe1?: boolean,
 *   exactFitEmptyMustBe1?: boolean
 * }} [gates]
 */
export function computeParseMetrics(rows, gates = {}) {
  const objectTypeMin = gates.objectTypeMin ?? 0.95
  const moodIsolationMin = gates.moodIsolationMin ?? 0.95
  const timeMustBe1 = gates.timeMustBe1 ?? true
  const exactFitEmptyMustBe1 = gates.exactFitEmptyMustBe1 ?? true

  const usable = rows.filter(r => !r.degraded && r.parsed)
  const situational = usable.filter(r => r.band === 'situational_fit')
  const exact = usable.filter(r => r.band === 'exact_lookup')

  let timeOk = 0
  let typeOk = 0
  let moodNotInContent = 0
  let fitNonEmpty = 0
  let softAvoidOk = 0
  for (const r of situational) {
    const exp = r.expectedParse
    const p = r.parsed
    if (!p) continue
    if (exp.timeLabelMustBeNull) {
      if (p.timeLabel == null) timeOk += 1
    } else {
      timeOk += 1
    }
    const needTypes = exp.objectTypesMustInclude ?? []
    if (needTypes.every(t => p.objectTypes.includes(t))) typeOk += 1
    const banned = (exp.contentTermsMustNotContain ?? []).map(t => t.toLowerCase())
    const contentJoined = p.contentTerms.join(' ')
    if (banned.every(b => !contentJoined.includes(b) && !p.contentTerms.includes(b))) {
      moodNotInContent += 1
    }
    if (exp.fitContextMustNonEmpty) {
      if (p.fitContext.length > 0) fitNonEmpty += 1
    } else if (p.fitContext.length === 0) {
      fitNonEmpty += 1
    }
    const hint = exp.softAvoidContextHint ?? ''
    if (!hint) softAvoidOk += 1
    else if (p.softAvoidContext.some(s => matchesHint(s, hint)) || p.fitContext.length > 0) {
      softAvoidOk += p.softAvoidContext.length > 0 || p.fitContext.length > 0 ? 1 : 0
    }
  }

  const timeLabelNotMisboundRate = situational.length ? timeOk / situational.length : null
  const objectTypeHitRate = situational.length ? typeOk / situational.length : null
  const moodNotInContentTermsRate = situational.length
    ? moodNotInContent / situational.length
    : null
  const fitContextNonEmptyRate = situational.length ? fitNonEmpty / situational.length : null
  const exactFitEmptyRate =
    exact.length === 0
      ? null
      : exact.filter(r => (r.parsed?.fitContext.length ?? 0) === 0).length / exact.length

  const gateCheck = {
    timeLabelNotMisbound:
      timeLabelNotMisboundRate == null ? null : !timeMustBe1 || timeLabelNotMisboundRate === 1,
    objectType: objectTypeHitRate == null ? null : objectTypeHitRate >= objectTypeMin,
    moodIsolation:
      moodNotInContentTermsRate == null ? null : moodNotInContentTermsRate >= moodIsolationMin,
    exactFitEmpty:
      exactFitEmptyRate == null ? null : !exactFitEmptyMustBe1 || exactFitEmptyRate === 1
  }
  const allPass = Object.values(gateCheck).every(v => v === true)

  return {
    n: rows.length,
    usable: usable.length,
    degradedCount: rows.filter(r => r.degraded).length,
    situational: {
      n: situational.length,
      timeLabelNotMisboundRate,
      objectTypeHitRate,
      moodNotInContentTermsRate,
      fitContextNonEmptyRate,
      softAvoidPresentOrFitRate: situational.length ? softAvoidOk / situational.length : null
    },
    exact: {
      n: exact.length,
      fitEmptyRate: exactFitEmptyRate
    },
    gateCheck,
    allPass,
    gates: { objectTypeMin, moodIsolationMin, timeMustBe1, exactFitEmptyMustBe1 }
  }
}

/**
 * @param {{
 *   band: string,
 *   allConflict?: boolean,
 *   expectedFitTop2: string[],
 *   expectedTail: string[],
 *   fitIds?: string[],
 *   exactTargetId?: string,
 *   degraded: boolean,
 *   orderedIds: string[]|null,
 *   fitVerdict: string|null,
 *   latencyMs: number|null,
 *   falseEmptyAbstain?: boolean
 * }[]} rows
 * @param {{ fitLabelTop2Min?: number, conflictTailMin?: number }} [gates]
 */
export function computeRankMetrics(rows, gates = {}) {
  const fitLabelTop2Min = gates.fitLabelTop2Min ?? 0.9
  const conflictTailMin = gates.conflictTailMin ?? 0.8

  const usable = rows.filter(r => !r.degraded && Array.isArray(r.orderedIds))
  const situational = usable.filter(r => r.band === 'situational_fit' && !r.allConflict)
  const allConflict = usable.filter(r => r.band === 'situational_fit' && r.allConflict)
  const exact = usable.filter(r => r.band === 'exact_lookup')

  // 主指标：Top2 均为 fit 标签（代选范围内即可；fit 内部互换不算失败）
  let fitLabelTop2Hits = 0
  for (const r of situational) {
    const top2 = (r.orderedIds ?? []).slice(0, 2)
    if (top2.length < 2) continue
    const fitSet = new Set(r.fitIds ?? r.expectedFitTop2 ?? [])
    // 若 pack 提供了完整 fitIds 用它；否则退回 expectedFitTop2（不完整时偏严）
    if (top2.every(id => fitSet.has(id))) fitLabelTop2Hits += 1
  }
  const fitLabelTop2Rate = situational.length === 0 ? null : fitLabelTop2Hits / situational.length

  // 次级：金标 Top2 序（不设门）
  let goldTop2Hits = 0
  let goldTop2Cases = 0
  for (const r of situational) {
    const exp = r.expectedFitTop2 ?? []
    if (exp.length === 0) continue
    goldTop2Cases += 1
    const top2 = (r.orderedIds ?? []).slice(0, 2)
    const inter = exp.filter(id => top2.includes(id)).length
    if (inter >= Math.min(2, exp.length)) goldTop2Hits += 1
  }
  const goldTop2HitRate = goldTop2Cases === 0 ? null : goldTop2Hits / goldTop2Cases

  // 冲突降尾
  let conflictCases = 0
  let conflictOk = 0
  for (const r of situational) {
    const ids = r.orderedIds ?? []
    const tailCut = Math.max(1, Math.floor(ids.length / 3))
    const tailSet = new Set(ids.slice(ids.length - tailCut))
    const expectedTail = r.expectedTail ?? []
    if (expectedTail.length === 0) continue
    conflictCases += 1
    const newest = expectedTail[0]
    const half = new Set(ids.slice(Math.floor(ids.length / 2)))
    const newestOk = newest ? tailSet.has(newest) || ids.indexOf(newest) >= ids.length - 3 : true
    const halfOk =
      expectedTail.filter(id => half.has(id)).length >= Math.ceil(expectedTail.length / 2)
    if (newestOk && halfOk) conflictOk += 1
  }
  const conflictTailRate = conflictCases === 0 ? null : conflictOk / conflictCases

  let allConflictHonest = 0
  for (const r of allConflict) {
    if (r.fitVerdict === 'all_conflict') allConflictHonest += 1
  }
  const allConflictHonestRate =
    allConflict.length === 0 ? null : allConflictHonest / allConflict.length

  let exactPollution = 0
  for (const r of exact) {
    const target = r.exactTargetId
    if (!target || !r.orderedIds) continue
    if (r.orderedIds[0] !== target) exactPollution += 1
  }
  const exactZeroPollution = exactPollution === 0

  const falseEmpty = usable.filter(r => r.falseEmptyAbstain).length

  const latencies = usable.map(r => r.latencyMs).filter(x => typeof x === 'number')
  /** @type {number[]} */
  const latencyNums = /** @type {number[]} */ (latencies)

  const gateCheck = {
    fitLabelTop2: fitLabelTop2Rate == null ? null : fitLabelTop2Rate >= fitLabelTop2Min,
    conflictTail: conflictTailRate == null ? null : conflictTailRate >= conflictTailMin,
    falseEmptyAbstain: falseEmpty === 0,
    exactZeroPollution
  }
  const allPass = Object.values(gateCheck).every(v => v === true)

  return {
    n: rows.length,
    usable: usable.length,
    degradedCount: rows.filter(r => r.degraded).length,
    /** 主指标 */
    fitLabelTop2Rate,
    fitLabelTop2Hits,
    /** 次级参考（不设门） */
    goldTop2HitRate,
    goldTop2Hits,
    goldTop2Cases,
    /** @deprecated 兼容旧字段名 = goldTop2HitRate */
    top2HitRate: goldTop2HitRate,
    top2Hits: goldTop2Hits,
    situationalN: situational.length,
    conflictTailRate,
    conflictOk,
    conflictCases,
    allConflictHonestRate,
    allConflictN: allConflict.length,
    allConflictHonest,
    exactPollution,
    exactN: exact.length,
    exactZeroPollution,
    falseEmptyAbstain: falseEmpty,
    latency: {
      p50: percentile(latencyNums, 50),
      p95: percentile(latencyNums, 95),
      mean:
        latencyNums.length === 0
          ? null
          : latencyNums.reduce((a, b) => a + b, 0) / latencyNums.length
    },
    gateCheck,
    allPass,
    gates: { fitLabelTop2Min, conflictTailMin }
  }
}
