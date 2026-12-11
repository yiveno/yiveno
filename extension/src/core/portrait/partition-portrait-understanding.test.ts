/**
 * 了解清单分区：已确认默认展示 / 未确认推断折叠 / 已失效可查。
 */
import { describe, expect, it } from 'vitest'

import {
  isConfirmedUnderstandingFact,
  partitionPortraitUnderstandingFacts
} from '@/core/portrait/partition-portrait-understanding'
import { PortraitFactRecordSchema, type PortraitFactRecord } from '@/core/portrait/portrait-facts'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T00:00:00.000Z'
const NOW_MS = Date.parse(NOW)

function fact(
  partial: Pick<PortraitFactRecord, 'id' | 'value' | 'state' | 'sources' | 'credibility'> &
    Partial<Pick<PortraitFactRecord, 'validTo'>>
): PortraitFactRecord {
  return PortraitFactRecordSchema.parse({
    ownerId: OWNER,
    slot: 'contentTerm',
    inPortrait: partial.credibility >= 0.6,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: NOW,
    validTo: partial.validTo ?? null,
    learnedAt: NOW,
    lastDecayAt: null,
    ...partial
  })
}

describe('partitionPortraitUnderstandingFacts', () => {
  it('亲写/导入/已佐证进 confirmed；纯未确认推断进折叠；invalid 进 expired 可查', () => {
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

    const part = partitionPortraitUnderstandingFacts(
      [manual, imported, corroborated, inferred, invalid],
      NOW_MS
    )
    expect(part.confirmed.map(f => f.value).sort()).toEqual(['github.com', 'hybrid', 'rag'])
    expect(part.unconfirmedInferred.map(f => f.value)).toEqual(['embeddings'])
    expect(part.expired.map(f => f.value)).toEqual(['gone'])
    expect(isConfirmedUnderstandingFact(inferred, NOW_MS)).toBe(false)
    expect(isConfirmedUnderstandingFact(manual, NOW_MS)).toBe(true)
  })

  it('亲写源 contested 仍进默认展示档（有争议）', () => {
    const contestedManual = fact({
      id: 'cm',
      value: 'React',
      state: 'contested',
      credibility: 0.8,
      sources: [{ type: 'manual', ref: 'preference:1', score: 0.8, observedAt: NOW }]
    })
    const part = partitionPortraitUnderstandingFacts([contestedManual], NOW_MS)
    expect(part.confirmed.map(f => f.value)).toEqual(['React'])
    expect(isConfirmedUnderstandingFact(contestedManual, NOW_MS)).toBe(true)
  })

  it('validTo 失效默认不展示但可查', () => {
    const expired = fact({
      id: 'e',
      value: 'legacy',
      state: 'corroborated',
      credibility: 0.7,
      sources: [{ type: 'inference', ref: 'n', score: 0.7, observedAt: NOW }],
      validTo: '2026-11-01T00:00:00.000Z'
    })
    const part = partitionPortraitUnderstandingFacts([expired], NOW_MS)
    expect(part.confirmed).toEqual([])
    expect(part.unconfirmedInferred).toEqual([])
    expect(part.expired.map(f => f.value)).toEqual(['legacy'])
    expect(isConfirmedUnderstandingFact(expired, NOW_MS)).toBe(false)
  })
})
