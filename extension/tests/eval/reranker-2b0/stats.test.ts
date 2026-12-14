/**
 * 2B-0 统计纯函数单测（无网络）。
 */
import { describe, expect, it } from 'vitest'
import { auroc, dualThresholdMetrics, percentile, searchDualThresholds } from './lib/stats.mjs'

describe('reranker-2b0 stats', () => {
  it('percentile p50', () => {
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3)
  })

  it('auroc perfect separation', () => {
    const rows = [
      { score: 0.9, label: 1 as const },
      { score: 0.8, label: 1 as const },
      { score: 0.1, label: 0 as const },
      { score: 0.2, label: 0 as const }
    ]
    expect(auroc(rows)).toBe(1)
  })

  it('dual threshold hard-neg abstain', () => {
    const rows = [
      { score: 0.9, label: 1 as const, band: 'exact' },
      { score: 0.85, label: 1 as const, band: 'semi_vague' },
      { score: 0.8, label: 1 as const, band: 'false_memory' },
      { score: 0.1, label: 0 as const },
      { score: 0.05, label: 0 as const }
    ]
    const m = dualThresholdMetrics(rows, 0.3, 0.7)
    expect(m.exactKillRate).toBe(0)
    expect(m.hardNegAbstainRate).toBe(1)
    expect(m.fmRescueDropPp).toBe(0)
  })

  it('search finds a passing grid point on separable toy', () => {
    const rows = [
      ...Array.from({ length: 20 }, (_, i) => ({
        score: 0.7 + i * 0.01,
        label: 1 as const,
        band: (['exact', 'semi_vague', 'vague', 'false_memory'] as const)[i % 4]!
      })),
      ...Array.from({ length: 20 }, (_, i) => ({
        score: 0.05 + i * 0.01,
        label: 0 as const,
        band: null
      }))
    ]
    const s = searchDualThresholds(rows)
    expect(s.passingCount).toBeGreaterThan(0)
    expect(s.bestPassing?.hardNegAbstainRate ?? 0).toBeGreaterThanOrEqual(0.65)
  })
})
