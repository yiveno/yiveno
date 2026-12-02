/**
 * 种库断言纯判定单测（无 Chrome / Recall）。
 */

import { describe, expect, it } from 'vitest'

import {
  evaluateProbeSeedAssertions,
  expectedCountsFromSeedContext,
  type ProbeSeedAssertionEntryCounts,
  type ProbeSeedAssertionInput,
  type ProbeSeedAssertionSeedContext
} from './assertions'
import { DEFAULT_PROBE_GEN_PARAMS } from './corpus/diversity'

const PERSONAS = ['researcher', 'creator', 'developer'] as const

function baseSeedContext(
  overrides: Partial<ProbeSeedAssertionSeedContext> = {}
): ProbeSeedAssertionSeedContext {
  return {
    personas: PERSONAS,
    fillerSeed: 42,
    diversityBookmarkCount: 3,
    diversityExcerptCount: 2,
    noiseBookmarkCount: 1,
    noiseExcerptCount: 1,
    clusterBookmarkCount: 0,
    clusterExcerptCount: 0,
    genParams: { ...DEFAULT_PROBE_GEN_PARAMS },
    ...overrides
  }
}

function alignedEntryCounts(ctx: ProbeSeedAssertionSeedContext): ProbeSeedAssertionEntryCounts {
  return expectedCountsFromSeedContext(ctx)
}

function makeEntriesFromCounts(
  counts: ProbeSeedAssertionEntryCounts,
  idPrefix = 'id'
): Record<string, string> {
  const entries: Record<string, string> = {}
  let n = 0
  const add = (key: string) => {
    n += 1
    entries[key] = `${idPrefix}-${n}`
  }
  for (let i = 0; i < counts.curatedBookmark; i += 1) {
    add(`curated-bm-${i}`)
  }
  for (let i = 0; i < counts.curatedExcerpt; i += 1) {
    add(`curated-ex-${i}`)
  }
  for (let i = 0; i < counts.diversityBookmark; i += 1) {
    add(`div-bm-researcher-${i}`)
  }
  for (let i = 0; i < counts.diversityExcerpt; i += 1) {
    add(`div-ex-researcher-${i}`)
  }
  for (let i = 0; i < counts.noiseBookmark; i += 1) {
    add(`noise-bm-${i}`)
  }
  for (let i = 0; i < counts.noiseExcerpt; i += 1) {
    add(`noise-ex-${i}`)
  }
  for (let i = 0; i < counts.clusterBookmark; i += 1) {
    add(`clu-bm-researcher-0-${i}`)
  }
  for (let i = 0; i < counts.clusterExcerpt; i += 1) {
    add(`clu-ex-researcher-0-${i}`)
  }
  return entries
}

function passCases(keys: string[]) {
  return keys.map(key => ({ key, pass: true as const }))
}

function baseInput(overrides: Partial<ProbeSeedAssertionInput> = {}): ProbeSeedAssertionInput {
  const seedContext = baseSeedContext()
  const entryCounts = alignedEntryCounts(seedContext)
  const entries = makeEntriesFromCounts(entryCounts)
  const libraryIds = new Set(Object.values(entries))
  return {
    seedContext,
    entryCounts,
    entries,
    libraryIds,
    curatedCaseResults: passCases(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']),
    negativeCaseResults: passCases(['n1', 'n2', 'n3', 'n4']),
    ...overrides
  }
}

describe('evaluateProbeSeedAssertions', () => {
  it('全对齐输入 → 5/5 pass', () => {
    const result = evaluateProbeSeedAssertions(
      baseInput({
        seedContext: baseSeedContext({ corpusVersion: '2026-12-02.1' })
      })
    )
    expect(result.pass).toBe(true)
    expect(result.items).toHaveLength(5)
    expect(result.items.every(item => item.pass)).toBe(true)
    expect(result.corpusVersion).toBe('2026-12-02.1')
    expect(result.items.map(item => item.id)).toEqual([
      'counts',
      'mapping-integrity',
      'curated-spot-check',
      'negatives',
      'genparams-recorded'
    ])
  })

  it('计数差一项 → counts fail 且 detail 含差值', () => {
    const input = baseInput()
    input.entryCounts = {
      ...input.entryCounts,
      diversityBookmark: input.entryCounts.diversityBookmark + 1
    }
    const result = evaluateProbeSeedAssertions(input)
    expect(result.pass).toBe(false)
    const counts = result.items.find(item => item.id === 'counts')!
    expect(counts.pass).toBe(false)
    expect(counts.detail).toContain('diversityBookmark')
    expect(counts.detail).toMatch(/期望 \d+ \/ 实际 \d+/)
    expect(result.items.filter(item => item.id !== 'counts').every(item => item.pass)).toBe(true)
  })

  it('悬空 id → mapping-integrity fail', () => {
    const input = baseInput()
    const firstKey = Object.keys(input.entries)[0]!
    input.entries = { ...input.entries, [firstKey]: 'dangling-id-missing' }
    // libraryIds 不含悬空 id
    const result = evaluateProbeSeedAssertions(input)
    expect(result.pass).toBe(false)
    const mapping = result.items.find(item => item.id === 'mapping-integrity')!
    expect(mapping.pass).toBe(false)
    expect(mapping.detail).toContain('悬空')
    expect(
      result.items.filter(item => item.id !== 'mapping-integrity').every(item => item.pass)
    ).toBe(true)
  })

  it('负例有一条命中探针 → negatives fail', () => {
    const input = baseInput()
    input.negativeCaseResults = [
      { key: 'neg-ok-1', pass: true },
      { key: 'neg-hit-probe', pass: false, topPickTitle: 'Probe Hit' },
      { key: 'neg-ok-2', pass: true },
      { key: 'neg-ok-3', pass: true }
    ]
    const result = evaluateProbeSeedAssertions(input)
    expect(result.pass).toBe(false)
    const negatives = result.items.find(item => item.id === 'negatives')!
    expect(negatives.pass).toBe(false)
    expect(negatives.detail).toContain('neg-hit-probe')
    expect(negatives.detail).toContain('Probe Hit')
    expect(result.items.filter(item => item.id !== 'negatives').every(item => item.pass)).toBe(true)
  })
})
