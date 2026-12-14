/**
 * fit-context 探针指标：parse 槽位纪律 + rank 契合命中 / 冲突降尾 / 精确零污染。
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
 */
export function computeParseMetrics(rows) {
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
      // softAvoid 可空，但若有 hint 则至少 softAvoid 或 fit 侧体现处境；宽松计
      softAvoidOk += p.softAvoidContext.length > 0 || p.fitContext.length > 0 ? 1 : 0
    }
  }

  let exactFitEmptyOrHarmless = 0
  for (const r of exact) {
    const p = r.parsed
    if (!p) continue
    if (p.fitContext.length === 0) exactFitEmptyOrHarmless += 1
    else exactFitEmptyOrHarmless += 1 // 精确档：非空也不自动失败；主指标看 rank 零污染
  }

  const nSit = situational.length || 1
  return {
    n: rows.length,
    usable: usable.length,
    degradedCount: rows.filter(r => r.degraded).length,
    situational: {
      n: situational.length,
      timeLabelNotMisboundRate: situational.length ? timeOk / situational.length : null,
      objectTypeHitRate: situational.length ? typeOk / situational.length : null,
      moodNotInContentTermsRate: situational.length ? moodNotInContent / situational.length : null,
      fitContextNonEmptyRate: situational.length ? fitNonEmpty / situational.length : null,
      softAvoidPresentOrFitRate: situational.length ? softAvoidOk / nSit : null
    },
    exact: {
      n: exact.length,
      fitEmptyOrPresentCount: exactFitEmptyOrHarmless,
      fitEmptyRate:
        exact.length === 0
          ? null
          : exact.filter(r => (r.parsed?.fitContext.length ?? 0) === 0).length / exact.length
    }
  }
}

/**
 * @param {{
 *   band: string,
 *   allConflict?: boolean,
 *   expectedFitTop2: string[],
 *   expectedTail: string[],
 *   exactTargetId?: string,
 *   degraded: boolean,
 *   orderedIds: string[]|null,
 *   fitVerdict: string|null,
 *   latencyMs: number|null,
 *   falseEmptyAbstain?: boolean
 * }[]} rows
 * @param {{ top2Min?: number, conflictTailMin?: number }} [gates]
 */
export function computeRankMetrics(rows, gates = {}) {
  const top2Min = gates.top2Min ?? 0.8
  const conflictTailMin = gates.conflictTailMin ?? 0.8

  const usable = rows.filter(r => !r.degraded && Array.isArray(r.orderedIds))
  const situational = usable.filter(r => r.band === 'situational_fit' && !r.allConflict)
  const allConflict = usable.filter(r => r.band === 'situational_fit' && r.allConflict)
  const exact = usable.filter(r => r.band === 'exact_lookup')

  let top2Hits = 0
  for (const r of situational) {
    const top2 = (r.orderedIds ?? []).slice(0, 2)
    const exp = r.expectedFitTop2 ?? []
    if (exp.length === 0) continue
    const hit =
      exp.every(id => top2.includes(id)) || exp.filter(id => top2.includes(id)).length >= 1
    // 门：期望 Top2 中至少命中 1；若期望 2 条则按「两条都进模型 Top2」更严——采用至少命中期望集与模型 Top2 交集 ≥ min(2, exp.length) 的宽松：两条都进前二
    const inter = exp.filter(id => top2.includes(id)).length
    if (inter >= Math.min(2, exp.length)) top2Hits += 1
  }
  const top2Rate = situational.length === 0 ? null : top2Hits / situational.length

  // 冲突降尾：每个 expectedTail id 落在后 1/3
  let conflictCases = 0
  let conflictOk = 0
  for (const r of situational) {
    const ids = r.orderedIds ?? []
    const tailCut = Math.max(1, Math.floor(ids.length / 3))
    const tailSet = new Set(ids.slice(ids.length - tailCut))
    const expectedTail = r.expectedTail ?? []
    if (expectedTail.length === 0) continue
    conflictCases += 1
    // 最新冲突项（通常 expectedTail[0]）必须在队尾区；其余冲突至少半数在后半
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
    top2: top2Rate == null ? null : top2Rate >= top2Min,
    conflictTail: conflictTailRate == null ? null : conflictTailRate >= conflictTailMin,
    falseEmptyAbstain: falseEmpty === 0,
    exactZeroPollution
  }
  const allPass = Object.values(gateCheck).every(v => v === true)

  return {
    n: rows.length,
    usable: usable.length,
    degradedCount: rows.filter(r => r.degraded).length,
    top2HitRate: top2Rate,
    top2Hits,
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
    gates: { top2Min, conflictTailMin }
  }
}
