import { describe, expect, it } from 'vitest'

import type { PreferenceImportCandidate } from '@/core/preferences/parse-preference-import'
import { selectAutoExtractChipTexts } from '@/core/preferences/select-auto-extract-chips'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'

function cand(
  partial: Partial<PreferenceImportCandidate> & Pick<PreferenceImportCandidate, 'id' | 'text'>
): PreferenceImportCandidate {
  return {
    sectionKey: 'General',
    sensitive: false,
    inferred: false,
    selected: true,
    chipEligible: true,
    ...partial
  }
}

describe('selectAutoExtractChipTexts', () => {
  it('默认写入非敏感非推断且芯片合格的项', () => {
    const texts = selectAutoExtractChipTexts(
      [cand({ id: '1', text: 'likes TypeScript' }), cand({ id: '2', text: 'prefers dark mode' })],
      new Set()
    )
    expect(texts).toEqual(['likes TypeScript', 'prefers dark mode'])
  })

  it('敏感 / 推断 / 抑制 / 非芯片合格默认跳过', () => {
    const texts = selectAutoExtractChipTexts(
      [
        cand({ id: '1', text: 'home address', sensitive: true }),
        cand({ id: '2', text: 'maybe likes cats', inferred: true }),
        cand({ id: '3', text: 'suppressed value', suppressed: true }),
        cand({ id: '4', text: 'too long for chip', chipEligible: false }),
        cand({ id: '5', text: 'ok chip' })
      ],
      new Set()
    )
    expect(texts).toEqual(['ok chip'])
  })

  it('已存在（归一化）不重复；同批重复只留首条', () => {
    const existing = new Set([normalizePortraitValue('Already There')])
    const texts = selectAutoExtractChipTexts(
      [
        cand({ id: '1', text: 'already there' }),
        cand({ id: '2', text: 'Brand New' }),
        cand({ id: '3', text: 'brand new' })
      ],
      existing
    )
    expect(texts).toEqual(['Brand New'])
  })

  it('亲写否定句不建正向芯片；同主题正向候选也跳过', () => {
    const preferenceText = '喜欢 TypeScript\n不关注 React\navoid overtime'
    const texts = selectAutoExtractChipTexts(
      [
        cand({ id: '1', text: '不关注 React' }),
        cand({ id: '2', text: 'React' }),
        cand({ id: '3', text: 'avoid overtime' }),
        cand({ id: '4', text: 'TypeScript' })
      ],
      new Set(),
      preferenceText
    )
    expect(texts).toEqual(['TypeScript'])
  })
})
