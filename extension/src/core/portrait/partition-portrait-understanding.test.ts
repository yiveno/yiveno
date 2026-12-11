/**
 * 了解清单分区：已确认默认展示 / 未确认推断折叠。
 */
import { describe, expect, it } from 'vitest'

import {
  isConfirmedUnderstandingFact,
  partitionPortraitUnderstandingFacts
} from '@/core/portrait/partition-portrait-understanding'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T00:00:00.000Z'

function fact(
  partial: Pick<PortraitFactRecord, 'id' | 'value' | 'state' | 'sources' | 'credibility'>
): PortraitFactRecord {
  return {
    ownerId: OWNER,
    slot: 'contentTerm',
    inPortrait: partial.credibility >= 0.6,
    createdAt: NOW,
    updatedAt: NOW,
    ...partial
  }
}

describe('partitionPortraitUnderstandingFacts', () => {
  it('亲写/导入/已佐证进 confirmed；纯未确认推断进折叠', () => {
    const manual = fact({
      id: 'm',
      value: 'rag',
      state: 'corroborated',
      credibility: 0.7,
      sources: [{ type: 'manual', ref: 'preference:1', score: 0.7, observedAt: NOW }]
    })
    const imported = fact({
      id: 'i',
      value: 'hybrid',
      state: 'corroborated',
      credibility: 0.7,
      sources: [{ type: 'imported', ref: 'preference:1', score: 0.7, observedAt: NOW }]
    })
    const corroborated = fact({
      id: 'c',
      value: 'github.com',
      state: 'corroborated',
      credibility: 0.8,
      sources: [{ type: 'behavior', ref: 'behavior:github.com', score: 0.8, observedAt: NOW }]
    })
    const inferred = fact({
      id: 'u',
      value: 'embeddings',
      state: 'unconfirmed',
      credibility: 0.4,
      sources: [{ type: 'inference', ref: 'note:1', score: 0.4, observedAt: NOW }]
    })
    const invalid = fact({
      id: 'x',
      value: 'gone',
      state: 'invalid',
      credibility: 0.2,
      sources: [{ type: 'inference', ref: 'note:2', score: 0.2, observedAt: NOW }]
    })

    const part = partitionPortraitUnderstandingFacts([
      manual,
      imported,
      corroborated,
      inferred,
      invalid
    ])
    expect(part.confirmed.map(f => f.value).sort()).toEqual(['github.com', 'hybrid', 'rag'])
    expect(part.unconfirmedInferred.map(f => f.value)).toEqual(['embeddings'])
    expect(isConfirmedUnderstandingFact(inferred)).toBe(false)
    expect(isConfirmedUnderstandingFact(manual)).toBe(true)
  })

  it('亲写源 contested 仍进默认展示档（有争议）', () => {
    const contestedManual = fact({
      id: 'cm',
      value: 'React',
      state: 'contested',
      credibility: 0.8,
      sources: [{ type: 'manual', ref: 'preference:1', score: 0.8, observedAt: NOW }]
    })
    const part = partitionPortraitUnderstandingFacts([contestedManual])
    expect(part.confirmed.map(f => f.value)).toEqual(['React'])
    expect(isConfirmedUnderstandingFact(contestedManual)).toBe(true)
  })
})
