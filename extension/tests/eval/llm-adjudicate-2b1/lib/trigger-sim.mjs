/**
 * 触发条件模拟：仅弱证据档（band 弱 / Top1 无强词面）触发裁决。
 * 强档不触发 → 沿用原序（本探针视为「不改判」）。
 */

import { selectTopK, topLacksStrongLexical } from './select-top5.mjs'
import { computeMetrics } from './metrics.mjs'

/** 视为 framing 弱证据档的校准 band */
export const WEAK_BANDS = new Set(['vague', 'false_memory', 'semi_vague'])

/**
 * @param {{ band: string|null, query: string, goldId: string, candidates: any[] }} set
 */
export function shouldTrigger(set) {
  const sel = selectTopK(set, 5)
  const bandWeak = set.band != null && WEAK_BANDS.has(set.band)
  const lexicalWeak = topLacksStrongLexical(sel)
  const trigger = bandWeak || lexicalWeak
  return {
    trigger,
    reasons: {
      bandWeak,
      lexicalWeak,
      band: set.band,
      top1LexicalScore: sel.top1LexicalScore
    },
    sel
  }
}

/**
 * @param {import('./metrics.mjs').AdjudicatedSet[]} fullRows
 * @param {{ clueId: string, band: string|null, query: string, goldId: string, candidates: any[] }[]} sets
 */
export function simulateConditionalTrigger(fullRows, sets) {
  const byId = new Map(fullRows.map(r => [r.clueId, r]))
  /** @type {import('./metrics.mjs').AdjudicatedSet[]} */
  const conditionalRows = []
  let triggerCount = 0
  /** @type {number[]} */
  const triggeredLatencies = []

  for (const set of sets) {
    const decision = shouldTrigger(set)
    const full = byId.get(set.clueId)
    if (!full) continue

    if (decision.trigger) {
      triggerCount += 1
      if (typeof full.latencyMs === 'number') triggeredLatencies.push(full.latencyMs)
      conditionalRows.push(full)
    } else {
      // 强档不触发：模拟 fail-open 原序——不弃答、不误杀
      /** @type {Record<string, 'strong'|'weak'|'unrelated'>} */
      const judgments = {}
      /** @type {Record<string, string>} */
      const labels = {}
      for (const c of decision.sel.top) {
        labels[c.id] = c.label
        // 不裁决：保留全部候选（gold→weak 保底呈现，hard_neg 也不硬弃）
        judgments[c.id] = c.id === set.goldId ? 'weak' : 'weak'
      }
      conditionalRows.push({
        clueId: set.clueId,
        band: set.band,
        goldId: set.goldId,
        goldInTopK: decision.sel.goldInTopK,
        degraded: false,
        verdict: decision.sel.goldInTopK ? 'weak_only' : 'none',
        judgments,
        labels,
        latencyMs: 0
      })
    }
  }

  const fullMetrics = computeMetrics(fullRows)
  const condMetrics = computeMetrics(conditionalRows)
  const triggerRate = sets.length === 0 ? null : triggerCount / sets.length

  return {
    triggerRate,
    triggerCount,
    total: sets.length,
    triggeredLatency: {
      p50: percentileSafe(triggeredLatencies, 50),
      p95: percentileSafe(triggeredLatencies, 95),
      mean:
        triggeredLatencies.length === 0
          ? null
          : triggeredLatencies.reduce((a, b) => a + b, 0) / triggeredLatencies.length
    },
    alwaysOn: fullMetrics,
    conditional: condMetrics,
    recommended: {
      trigger: 'band ∈ {semi_vague,vague,false_memory} OR top1 lexicalOverlap < 3（无强词面命中）',
      timeoutMs: 2500,
      onTimeout: 'fail-open 回原序 + rerankStatus=llm_adjudicate_timeout 诚实归因',
      onSchemaFail: 'fail-open 回原序 + rerankStatus=llm_adjudicate_degraded',
      emptyKind: 'low_relevance_abstain（独立 emptyKind，不复用 constrained_none）'
    }
  }
}

/**
 * @param {number[]} xs
 * @param {number} p
 */
function percentileSafe(xs, p) {
  if (xs.length === 0) return null
  const sorted = [...xs].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}
