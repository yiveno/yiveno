/**
 * 画像双时间 / 衰减 / 失效（批 C · 定版③）。
 */

import { describe, expect, it } from 'vitest'

import { PortraitFactRecordSchema, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import { partitionPortraitUnderstandingFacts } from '@/core/portrait/partition-portrait-understanding'
import {
  PORTRAIT_INFERENCE_STALE_DECAY_DAYS,
  applyExclusiveSlotContradictionInvalidation,
  applyPortraitInferenceDecay,
  applyPortraitTemporalEffects,
  fillPortraitFactTemporalFields,
  invalidatePortraitFactByContradiction,
  isPortraitFactDecayExempt,
  isPortraitFactTemporallyActive,
  restorePortraitFactAfterNewEvidence
} from '@/core/portrait/portrait-temporal'

const OWNER = '11111111-1111-4111-8111-111111111111'
const CREATED = '2026-01-01T00:00:00.000Z'
const FRESH = '2026-12-01T00:00:00.000Z'
const NOW_MS = Date.parse('2026-12-11T00:00:00.000Z')
const STALE_OBS = '2026-06-01T00:00:00.000Z' // >90 天前相对 NOW_MS

function fact(overrides: Partial<PortraitFactRecord> = {}): PortraitFactRecord {
  const base = {
    id: `${OWNER}\0contentTerm\0react`,
    ownerId: OWNER,
    slot: 'contentTerm' as const,
    value: 'React',
    credibility: 0.7,
    state: 'corroborated' as const,
    sources: [
      {
        type: 'inference' as const,
        ref: 'n1',
        score: 0.7,
        observedAt: FRESH
      }
    ],
    inPortrait: true,
    createdAt: CREATED,
    updatedAt: FRESH,
    validFrom: CREATED,
    validTo: null as string | null,
    learnedAt: CREATED,
    lastDecayAt: null,
    ...overrides
  }
  return PortraitFactRecordSchema.parse(base)
}

describe('fillPortraitFactTemporalFields · 迁移填充', () => {
  it('缺字段时用最早证据 / createdAt 填充；invalid 补 validTo', () => {
    const filled = fillPortraitFactTemporalFields({
      createdAt: CREATED,
      updatedAt: FRESH,
      state: 'invalid',
      sources: [{ type: 'inference', ref: 'a', score: 0.4, observedAt: '2026-02-01T00:00:00.000Z' }]
    })
    expect(filled.learnedAt).toBe('2026-02-01T00:00:00.000Z')
    expect(filled.validFrom).toBe('2026-02-01T00:00:00.000Z')
    expect(filled.validTo).toBe(FRESH)
  })

  it('schema parse 存量无双时间字段仍通过并填充', () => {
    const parsed = PortraitFactRecordSchema.parse({
      id: `${OWNER}\0contentTerm\0vue`,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'Vue',
      credibility: 0.5,
      state: 'unconfirmed',
      sources: [{ type: 'inference', ref: 'x', score: 0.5, observedAt: FRESH }],
      inPortrait: false,
      createdAt: CREATED,
      updatedAt: FRESH
    })
    expect(parsed.learnedAt).toBe(FRESH)
    expect(parsed.validFrom).toBe(FRESH)
    expect(parsed.validTo).toBeNull()
  })
})

describe('衰减降级与恢复', () => {
  it('推断已佐证超过命名常量天数无新证据 → 降未确认并记 lastDecayAt', () => {
    expect(PORTRAIT_INFERENCE_STALE_DECAY_DAYS).toBe(90)
    const stale = fact({
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'inference', ref: 'old', score: 0.7, observedAt: STALE_OBS }],
      inPortrait: true,
      lastDecayAt: null
    })
    const next = applyPortraitInferenceDecay(stale, NOW_MS)
    expect(next.state).toBe('unconfirmed')
    expect(next.credibility).toBeLessThan(0.6)
    expect(next.inPortrait).toBe(false)
    expect(next.lastDecayAt).toBe(new Date(NOW_MS).toISOString())
  })

  it('新证据在窗口内 → 不降级', () => {
    const fresh = fact({
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'inference', ref: 'new', score: 0.7, observedAt: FRESH }]
    })
    const next = applyPortraitInferenceDecay(fresh, NOW_MS)
    expect(next.state).toBe('corroborated')
    expect(next.credibility).toBe(0.7)
  })

  it('重复套用 / 清单重复读不连降（同一证据窗口）', () => {
    const stale = fact({
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'inference', ref: 'old', score: 0.7, observedAt: STALE_OBS }],
      lastDecayAt: null
    })
    const once = applyPortraitInferenceDecay(stale, NOW_MS)
    expect(once.state).toBe('unconfirmed')
    expect(once.lastDecayAt).not.toBeNull()
    const twice = applyPortraitInferenceDecay(once, NOW_MS)
    expect(twice).toEqual(once)
    const thrice = applyPortraitTemporalEffects(once, NOW_MS)
    expect(thrice.state).toBe('unconfirmed')
    expect(thrice.credibility).toBe(once.credibility)
    expect(thrice.lastDecayAt).toBe(once.lastDecayAt)
  })

  it('衰减后新证据按源分数重算恢复档，不被封顶分锁死', () => {
    const demoted = fact({
      credibility: 0.59,
      state: 'unconfirmed',
      sources: [{ type: 'inference', ref: 'old', score: 0.7, observedAt: STALE_OBS }],
      lastDecayAt: new Date(NOW_MS).toISOString(),
      inPortrait: false
    })
    const sources = [
      ...demoted.sources,
      { type: 'inference' as const, ref: 'new', score: 0.4, observedAt: FRESH }
    ]
    const restored = restorePortraitFactAfterNewEvidence(demoted, sources, FRESH)
    expect(restored.lastDecayAt).toBeNull()
    expect(restored.credibility).toBe(0.7)
    expect(restored.state).toBe('corroborated')
  })

  it('亲写 / 导入永不衰减', () => {
    const manual = fact({
      sources: [{ type: 'manual', ref: 'p1', score: 0.8, observedAt: STALE_OBS }],
      credibility: 0.8,
      state: 'verified'
    })
    expect(isPortraitFactDecayExempt(manual)).toBe(true)
    expect(applyPortraitInferenceDecay(manual, NOW_MS).state).toBe('verified')

    const imported = fact({
      sources: [{ type: 'imported', ref: 'imp', score: 0.8, observedAt: STALE_OBS }],
      credibility: 0.8,
      state: 'verified'
    })
    expect(applyPortraitInferenceDecay(imported, NOW_MS).credibility).toBe(0.8)
  })
})

describe('失效语义 · validTo vs contested', () => {
  it('矛盾失效写 validTo，不改成 contested，行保留', () => {
    const row = fact({ state: 'corroborated', validTo: null })
    const next = invalidatePortraitFactByContradiction(row, FRESH)
    expect(next.validTo).toBe(FRESH)
    expect(next.state).toBe('corroborated')
    expect(next.inPortrait).toBe(false)
    expect(isPortraitFactTemporallyActive(next, NOW_MS)).toBe(false)
  })

  it('亲写确认源不自动矛盾失效', () => {
    const row = fact({
      sources: [{ type: 'manual', ref: 'p', score: 0.9, observedAt: FRESH }],
      state: 'verified'
    })
    expect(invalidatePortraitFactByContradiction(row, FRESH)).toEqual(row)
  })

  it('互斥槽明确胜者 → 旧推断标 validTo；近分差不失效', () => {
    const winner = fact({
      id: `${OWNER}\0preferenceOperator\0like`,
      slot: 'preferenceOperator',
      value: 'like',
      credibility: 0.85,
      sources: [{ type: 'inference', ref: 'w', score: 0.85, observedAt: FRESH }]
    })
    const loser = fact({
      id: `${OWNER}\0preferenceOperator\0avoid`,
      slot: 'preferenceOperator',
      value: 'avoid',
      credibility: 0.5,
      sources: [{ type: 'inference', ref: 'l', score: 0.5, observedAt: STALE_OBS }]
    })
    const out = applyExclusiveSlotContradictionInvalidation([winner, loser], FRESH, NOW_MS)
    const lost = out.find(f => f.value === 'avoid')!
    expect(lost.validTo).toBe(FRESH)

    const closeA = fact({
      id: `${OWNER}\0preferenceOperator\0a`,
      slot: 'preferenceOperator',
      value: 'alpha',
      credibility: 0.7
    })
    const closeB = fact({
      id: `${OWNER}\0preferenceOperator\0b`,
      slot: 'preferenceOperator',
      value: 'beta',
      credibility: 0.65
    })
    const closeOut = applyExclusiveSlotContradictionInvalidation([closeA, closeB], FRESH, NOW_MS)
    expect(closeOut.every(f => f.validTo == null)).toBe(true)
  })
})

describe('清单分区 · 失效不展示可查', () => {
  it('默认分区不含失效；expired 可查', () => {
    const active = fact({ value: 'React', state: 'corroborated', validTo: null })
    const expired = fact({
      id: `${OWNER}\0contentTerm\0old`,
      value: 'Old',
      state: 'corroborated',
      validTo: '2026-11-01T00:00:00.000Z'
    })
    const part = partitionPortraitUnderstandingFacts([active, expired], NOW_MS)
    expect(part.confirmed.map(f => f.value)).toEqual(['React'])
    expect(part.expired.map(f => f.value)).toEqual(['Old'])
    expect(part.unconfirmedInferred).toEqual([])
  })

  it('衰减后沉底进未确认折叠', () => {
    const stale = fact({
      credibility: 0.7,
      state: 'corroborated',
      sources: [{ type: 'inference', ref: 'old', score: 0.7, observedAt: STALE_OBS }]
    })
    const demoted = applyPortraitTemporalEffects(stale, NOW_MS)
    const part = partitionPortraitUnderstandingFacts([demoted], NOW_MS)
    expect(part.confirmed).toEqual([])
    expect(part.unconfirmedInferred).toHaveLength(1)
  })
})
