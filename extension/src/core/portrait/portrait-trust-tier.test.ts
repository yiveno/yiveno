/**
 * 四档映射：有争议优先于亲写/导入确认源。
 */
import { describe, expect, it } from 'vitest'

import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { resolvePortraitTrustTier } from '@/core/portrait/portrait-trust-tier'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T12:00:00.000Z'

function fact(
  partial: Pick<PortraitFactRecord, 'state' | 'sources'> & { value?: string }
): PortraitFactRecord {
  return {
    id: 'f1',
    ownerId: OWNER,
    slot: 'contentTerm',
    value: partial.value ?? 'React',
    credibility: 0.8,
    state: partial.state,
    sources: partial.sources,
    inPortrait: true,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: NOW,
    validTo: null,
    learnedAt: NOW,
    lastDecayAt: null
  }
}

describe('resolvePortraitTrustTier', () => {
  it('亲写源 + contested → 有争议（不得盖成已确认）', () => {
    const tier = resolvePortraitTrustTier(
      fact({
        state: 'contested',
        sources: [{ type: 'manual', ref: 'preference:1', score: 0.8, observedAt: NOW }]
      })
    )
    expect(tier).toBe('contested')
  })

  it('亲写源 + verified → 已确认', () => {
    const tier = resolvePortraitTrustTier(
      fact({
        state: 'verified',
        sources: [{ type: 'manual', ref: 'preference:1', score: 0.8, observedAt: NOW }]
      })
    )
    expect(tier).toBe('confirmed')
  })

  it('纯推断 contested → 有争议', () => {
    const tier = resolvePortraitTrustTier(
      fact({
        state: 'contested',
        sources: [{ type: 'inference', ref: 'note:1', score: 0.4, observedAt: NOW }]
      })
    )
    expect(tier).toBe('contested')
  })
})
