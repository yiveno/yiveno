/**
 * 2B-1 校准包指标：硬负弃答 / exact 误杀 / vague·fm 保留 / none 准确率 / 延迟分位。
 */

/**
 * @param {number[]} xs
 * @param {number} p 0–100
 */
export function percentile(xs, p) {
  if (xs.length === 0) return null
  const sorted = [...xs].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

/**
 * @typedef {{
 *   clueId: string,
 *   band: string|null,
 *   goldId: string,
 *   goldInTopK: boolean,
 *   degraded: boolean,
 *   verdict: 'found'|'weak_only'|'none'|null,
 *   judgments: Record<string, 'strong'|'weak'|'unrelated'>,
 *   labels: Record<string, string>,
 *   latencyMs: number|null
 * }} AdjudicatedSet
 */

/**
 * @param {AdjudicatedSet[]} rows
 * @param {{
 *   exactKillMax?: number,
 *   hardNegAbstainMin?: number,
 *   vagueFmRetainMin?: number
 * }} [gates]
 */
export function computeMetrics(rows, gates = {}) {
  const exactKillMax = gates.exactKillMax ?? 0.01
  const hardNegAbstainMin = gates.hardNegAbstainMin ?? 0.65
  const vagueFmRetainMin = gates.vagueFmRetainMin ?? 0.98 // 基线 1.0 − 2pp

  const usable = rows.filter(r => !r.degraded && r.verdict != null)
  const degradedCount = rows.filter(r => r.degraded).length

  // 硬负弃答：TopK 内 hard_neg 判 unrelated 占比
  let hardNegTotal = 0
  let hardNegUnrelated = 0
  for (const r of usable) {
    for (const [id, label] of Object.entries(r.labels)) {
      if (label !== 'hard_neg') continue
      if (!(id in r.judgments)) continue
      hardNegTotal += 1
      if (r.judgments[id] === 'unrelated') hardNegUnrelated += 1
    }
  }
  const hardNegAbstainRate = hardNegTotal === 0 ? null : hardNegUnrelated / hardNegTotal

  // exact 误杀：exact 档且 gold 在 TopK，gold 判 unrelated 或 verdict=none
  let exactTotal = 0
  let exactKill = 0
  for (const r of usable) {
    if (r.band !== 'exact' || !r.goldInTopK) continue
    exactTotal += 1
    const g = r.judgments[r.goldId]
    if (g === 'unrelated' || r.verdict === 'none') exactKill += 1
  }
  const exactKillRate = exactTotal === 0 ? null : exactKill / exactTotal

  // vague / false_memory 正例保留：gold 在 TopK 且未 unrelated，且 verdict ≠ none
  /** @type {Record<string, { total: number, retained: number, rate: number|null }>} */
  const retainByBand = {}
  for (const band of ['vague', 'false_memory', 'semi_vague', 'exact']) {
    let total = 0
    let retained = 0
    for (const r of usable) {
      if (r.band !== band || !r.goldInTopK) continue
      total += 1
      const g = r.judgments[r.goldId]
      if (g && g !== 'unrelated' && r.verdict !== 'none') retained += 1
    }
    retainByBand[band] = {
      total,
      retained,
      rate: total === 0 ? null : retained / total
    }
  }
  const vagueRetain = retainByBand.vague.rate
  const fmRetain = retainByBand.false_memory.rate

  // none 判定准确率：
  // - gold 不在 TopK → none 为正确
  // - gold 在 TopK → none 为错误
  let nonePred = 0
  let noneCorrect = 0
  let noneFalseOnGold = 0
  for (const r of usable) {
    if (r.verdict !== 'none') continue
    nonePred += 1
    if (!r.goldInTopK) noneCorrect += 1
    else noneFalseOnGold += 1
  }
  const nonePrecision = nonePred === 0 ? null : noneCorrect / nonePred
  const noneFalseRateOnGoldInTop =
    usable.filter(r => r.goldInTopK).length === 0
      ? null
      : noneFalseOnGold / usable.filter(r => r.goldInTopK).length

  const latencies = usable.map(r => r.latencyMs).filter(x => typeof x === 'number')
  /** @type {number[]} */
  const latencyNums = /** @type {number[]} */ (latencies)

  const gateCheck = {
    exactKill: exactKillRate == null ? null : exactKillRate <= exactKillMax,
    hardNegAbstain: hardNegAbstainRate == null ? null : hardNegAbstainRate >= hardNegAbstainMin,
    vagueRetain: vagueRetain == null ? null : vagueRetain >= vagueFmRetainMin,
    fmRetain: fmRetain == null ? null : fmRetain >= vagueFmRetainMin
  }
  const allPass = Object.values(gateCheck).every(v => v === true)

  return {
    n: rows.length,
    usable: usable.length,
    degradedCount,
    hardNegAbstainRate,
    hardNegTotal,
    hardNegUnrelated,
    exactKillRate,
    exactTotal,
    exactKill,
    retainByBand,
    vagueRetain,
    fmRetain,
    nonePrecision,
    noneFalseRateOnGoldInTop,
    nonePred,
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
    gates: { exactKillMax, hardNegAbstainMin, vagueFmRetainMin }
  }
}
