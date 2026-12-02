/**
 * diversity 过程参数：缺省回归锚 + 率/段数/集中度可控。
 */

import { describe, expect, it } from 'vitest'

import {
  buildDiversityBookmarkSeeds,
  buildDiversityExcerptSeeds,
  DEFAULT_PROBE_GEN_PARAMS,
  DIVERSITY_PACKS
} from './diversity'

describe('diversity genParams', () => {
  it('缺省 ≡ 显式传 DEFAULT_PROBE_GEN_PARAMS：同 seed 同 count 下 bookmark 与 excerpt deep equal', () => {
    const seed = 20260906
    const count = 24
    const bmImplicit = buildDiversityBookmarkSeeds('developer', count, { seed })
    const bmExplicit = buildDiversityBookmarkSeeds('developer', count, {
      seed,
      genParams: { ...DEFAULT_PROBE_GEN_PARAMS }
    })
    const exImplicit = buildDiversityExcerptSeeds('creator', count, { seed })
    const exExplicit = buildDiversityExcerptSeeds('creator', count, {
      seed,
      genParams: { ...DEFAULT_PROBE_GEN_PARAMS }
    })
    expect(bmImplicit).toEqual(bmExplicit)
    expect(exImplicit).toEqual(exExplicit)
  })

  it('noteRateBookmark=1/0 且 weakTitleRateBookmark=0 → 全有 / 全无 note', () => {
    const seed = 4242
    const count = 40
    const allNotes = buildDiversityBookmarkSeeds('researcher', count, {
      seed,
      genParams: { weakTitleRateBookmark: 0, noteRateBookmark: 1 }
    })
    const noNotes = buildDiversityBookmarkSeeds('researcher', count, {
      seed,
      genParams: { weakTitleRateBookmark: 0, noteRateBookmark: 0 }
    })
    expect(allNotes.every(row => typeof row.note === 'string' && row.note.length > 0)).toBe(true)
    expect(noNotes.every(row => row.note === undefined)).toBe(true)
  })

  it('excerptSegments=1 → 每条 selectedText 属于该 persona pack 的 excerptSnippets', () => {
    const persona = 'student' as const
    const pack = DIVERSITY_PACKS[persona]
    const snippetSet = new Set(pack.excerptSnippets)
    const rows = buildDiversityExcerptSeeds(persona, 50, {
      seed: 7,
      genParams: { excerptSegments: 1 }
    })
    for (const row of rows) {
      expect(snippetSet.has(row.selectedText)).toBe(true)
    }
  })

  it('subjectConcentration=3 时最高 subject 占比严格大于 =0（同 seed count=200）', () => {
    const seed = 99
    const count = 200
    const persona = 'developer' as const
    const subjects = DIVERSITY_PACKS[persona].subjects

    const shareOfTop = (concentration: number): number => {
      const rows = buildDiversityBookmarkSeeds(persona, count, {
        seed,
        genParams: {
          weakTitleRateBookmark: 0,
          noteRateBookmark: 0,
          subjectConcentration: concentration
        }
      })
      const counts = new Map<string, number>()
      for (const subject of subjects) {
        counts.set(subject, 0)
      }
      for (const row of rows) {
        const hit = subjects.find(subject => row.title.endsWith(` ${subject}`))
        if (hit) {
          counts.set(hit, (counts.get(hit) ?? 0) + 1)
        }
      }
      let max = 0
      for (const n of counts.values()) {
        if (n > max) {
          max = n
        }
      }
      return max / count
    }

    const concentrated = shareOfTop(3)
    const uniform = shareOfTop(0)
    expect(concentrated).toBeGreaterThan(uniform)
  })
})
