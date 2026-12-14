/**
 * 2B-0 探针 / 校准用统计（纯函数 · 无网络）。
 * AUROC / ROC / 分位数 / 双阈值灵敏度。
 */

/** @param {number[]} xs */
export function percentile(xs, p) {
  if (xs.length === 0) return null
  const sorted = [...xs].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

/** @param {number[]} xs */
export function mean(xs) {
  if (xs.length === 0) return null
  return xs.reduce((s, v) => s + v, 0) / xs.length
}

/**
 * 二分类 AUROC（Mann–Whitney / 梯形）。
 * @param {{ score: number, label: 0 | 1 }[]} rows
 */
export function auroc(rows) {
  const pos = rows.filter(r => r.label === 1).map(r => r.score)
  const neg = rows.filter(r => r.label === 0).map(r => r.score)
  if (pos.length === 0 || neg.length === 0) return null
  let better = 0
  let tie = 0
  for (const p of pos) {
    for (const n of neg) {
      if (p > n) better += 1
      else if (p === n) tie += 1
    }
  }
  return (better + 0.5 * tie) / (pos.length * neg.length)
}

/**
 * ROC 点：按 score 降序扫阈值。
 * @param {{ score: number, label: 0 | 1 }[]} rows
 * @returns {{ threshold: number, tpr: number, fpr: number, tp: number, fp: number, tn: number, fn: number }[]}
 */
export function rocCurve(rows) {
  const scores = [...new Set(rows.map(r => r.score))].sort((a, b) => b - a)
  const P = rows.filter(r => r.label === 1).length
  const N = rows.filter(r => r.label === 0).length
  /** @type {{ threshold: number, tpr: number, fpr: number, tp: number, fp: number, tn: number, fn: number }[]} */
  const points = []
  for (const thr of scores) {
    let tp = 0
    let fp = 0
    let tn = 0
    let fn = 0
    for (const r of rows) {
      const predPos = r.score >= thr
      if (r.label === 1 && predPos) tp += 1
      else if (r.label === 0 && predPos) fp += 1
      else if (r.label === 0 && !predPos) tn += 1
      else fn += 1
    }
    points.push({
      threshold: thr,
      tpr: P === 0 ? 0 : tp / P,
      fpr: N === 0 ? 0 : fp / N,
      tp,
      fp,
      tn,
      fn
    })
  }
  return points
}

/**
 * 分数分位数摘要。
 * @param {number[]} scores
 */
export function scoreQuantiles(scores) {
  return {
    n: scores.length,
    p10: percentile(scores, 10),
    p25: percentile(scores, 25),
    p50: percentile(scores, 50),
    p75: percentile(scores, 75),
    p90: percentile(scores, 90),
    mean: mean(scores)
  }
}

/**
 * 双阈值：score < tauLow → 弃答；score ≥ tauHigh → 强接受；中间 = 软保留。
 * @param {{ score: number, label: 0 | 1, band?: string | null }[]} rows
 * @param {number} tauLow
 * @param {number} tauHigh
 */
export function dualThresholdMetrics(rows, tauLow, tauHigh) {
  const exact = rows.filter(r => r.band === 'exact' && r.label === 1)
  const exactSemi = rows.filter(
    r => (r.band === 'exact' || r.band === 'semi_vague') && r.label === 1
  )
  const fm = rows.filter(r => r.band === 'false_memory' && r.label === 1)
  const hardNeg = rows.filter(r => r.label === 0)
  const allPos = rows.filter(r => r.label === 1)

  const exactKill = exact.filter(r => r.score < tauLow).length
  const exactKillRate = exact.length === 0 ? null : exactKill / exact.length

  // baseline：无阈值时正例假弃答 = 0；阈值后 score < tauLow 计为假弃答
  const posFalseAbsAfter = allPos.filter(r => r.score < tauLow).length
  const posFalseAbsRate = allPos.length === 0 ? null : posFalseAbsAfter / allPos.length
  const deltaPosFalseAbsPp = posFalseAbsRate === null ? null : posFalseAbsRate * 100 // vs 0

  // R@5 代理：正例 score ≥ tauLow 视为仍可进邻域（单候选简化）；
  // 完整候选集 R@5 由校准 runner 另算；此处给单点召回代理
  const posKept = allPos.filter(r => r.score >= tauLow).length
  const proxyRAt5 = allPos.length === 0 ? null : posKept / allPos.length
  const deltaRAt5ProxyPp = proxyRAt5 === null ? null : (proxyRAt5 - 1) * 100

  const fmKept = fm.filter(r => r.score >= tauLow).length
  const fmRescueAfter = fm.length === 0 ? null : fmKept / fm.length
  const fmRescueDropPp = fmRescueAfter === null ? null : (1 - fmRescueAfter) * 100

  const hardNegAbstain = hardNeg.filter(r => r.score < tauLow).length
  const hardNegAbstainRate = hardNeg.length === 0 ? null : hardNegAbstain / hardNeg.length

  const exactSemiKept = exactSemi.filter(r => r.score >= tauLow).length
  const exactSemiKeepRate = exactSemi.length === 0 ? null : exactSemiKept / exactSemi.length

  return {
    tauLow,
    tauHigh,
    exactKillRate,
    exactKillCount: exactKill,
    exactN: exact.length,
    deltaPosFalseAbsPp,
    posFalseAbsRate,
    deltaRAt5ProxyPp,
    proxyRAt5,
    fmRescueAfter,
    fmRescueDropPp,
    hardNegAbstainRate,
    exactSemiKeepRate,
    softBandPosRate:
      allPos.length === 0
        ? null
        : allPos.filter(r => r.score >= tauLow && r.score < tauHigh).length / allPos.length
  }
}

/**
 * 在网格上搜候选 (tauLow, tauHigh)，优先满足验收门。
 * @param {{ score: number, label: 0 | 1, band?: string | null }[]} rows
 * @param {{ exactKillMax?: number, deltaPosFalseAbsMaxPp?: number, deltaRAt5MinPp?: number, fmRescueDropMaxPp?: number, hardNegAbstainMin?: number }} gates
 */
export function searchDualThresholds(rows, gates = {}) {
  const {
    exactKillMax = 0.01,
    deltaPosFalseAbsMaxPp = 2,
    deltaRAt5MinPp = -1,
    fmRescueDropMaxPp = 2,
    hardNegAbstainMin = 0.65
  } = gates

  const uniq = [...new Set(rows.map(r => r.score))].sort((a, b) => a - b)
  /** @type {ReturnType<typeof dualThresholdMetrics>[]} */
  const candidates = []
  for (let i = 0; i < uniq.length; i++) {
    for (let j = i; j < uniq.length; j++) {
      const tauLow = uniq[i]
      const tauHigh = Math.max(uniq[j], tauLow)
      const m = dualThresholdMetrics(rows, tauLow, tauHigh)
      const pass =
        (m.exactKillRate === null || m.exactKillRate <= exactKillMax) &&
        (m.deltaPosFalseAbsPp === null || m.deltaPosFalseAbsPp <= deltaPosFalseAbsMaxPp) &&
        (m.deltaRAt5ProxyPp === null || m.deltaRAt5ProxyPp >= deltaRAt5MinPp) &&
        (m.fmRescueDropPp === null || m.fmRescueDropPp <= fmRescueDropMaxPp) &&
        (m.hardNegAbstainRate === null || m.hardNegAbstainRate >= hardNegAbstainMin)
      candidates.push({ ...m, pass })
    }
  }

  const passing = candidates.filter(c => c.pass)
  // 在过门中挑硬负例弃答最高、其次 exact 误杀最低
  passing.sort((a, b) => {
    const ha = a.hardNegAbstainRate ?? 0
    const hb = b.hardNegAbstainRate ?? 0
    if (hb !== ha) return hb - ha
    return (a.exactKillRate ?? 1) - (b.exactKillRate ?? 1)
  })

  // 未过门：按硬负例弃答与误杀折中排序供汇报
  const failing = candidates
    .filter(c => !c.pass)
    .sort((a, b) => {
      const scoreA =
        (a.hardNegAbstainRate ?? 0) - 5 * (a.exactKillRate ?? 1) - 0.1 * (a.fmRescueDropPp ?? 0)
      const scoreB =
        (b.hardNegAbstainRate ?? 0) - 5 * (b.exactKillRate ?? 1) - 0.1 * (b.fmRescueDropPp ?? 0)
      return scoreB - scoreA
    })

  return {
    bestPassing: passing[0] ?? null,
    topPassing: passing.slice(0, 5),
    bestEffort: passing[0] ?? failing[0] ?? null,
    gridSize: candidates.length,
    passingCount: passing.length
  }
}
