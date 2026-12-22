import { describe, expect, it } from 'vitest'

import {
  assessContentTermConceptGrain,
  filterConceptGrainContentTerms,
  isConceptGrainContentTerm
} from '@/core/recall/content-term-concept-grain'

describe('content-term-concept-grain · 正例须过护栏', () => {
  it.each([
    ['晨昏线'],
    ['逻辑学'],
    ['科考站'],
    ['yellowstone'],
    ['javascript'],
    ['cloudflare'],
    ['asynchronously'],
    ['Intersection Observer'],
    ['YouTube'],
    ['抖音'],
    ['retention'],
    ['线性代数']
  ])('%s → ok', term => {
    expect(assessContentTermConceptGrain(term)).toEqual({ ok: true })
    expect(isConceptGrainContentTerm(term)).toBe(true)
  })
})

describe('content-term-concept-grain · 负例须拒', () => {
  it.each([
    ['我加了附注的那篇逻辑学', 'sentence_skeleton'],
    ['讲哲学论证是不是抬杠的视频', 'sentence_skeleton'],
    ['找个讲数学的视频看看', 'too_long'],
    ['that article I added a note about', 'too_long'],
    ['thing that I saved', 'sentence_skeleton'],
    ['', 'empty']
  ] as const)('%s → %s', (term, reason) => {
    expect(assessContentTermConceptGrain(term)).toEqual({ ok: false, reason })
    expect(isConceptGrainContentTerm(term)).toBe(false)
  })
})

describe('filterConceptGrainContentTerms', () => {
  it('保留概念词、丢掉整句骨架', () => {
    const { kept, dropped } = filterConceptGrainContentTerms([
      '逻辑学',
      '我加了附注的那篇逻辑学',
      '晨昏线',
      '  '
    ])
    expect(kept).toEqual(['逻辑学', '晨昏线'])
    expect(dropped).toEqual(['我加了附注的那篇逻辑学'])
  })
})
