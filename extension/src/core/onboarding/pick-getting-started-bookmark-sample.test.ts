import { describe, expect, it } from 'vitest'

import type { TranslateFn } from '@/core/i18n/translate'
import {
  formatGettingStartedBookmarkClue,
  listGettingStartedBookmarkSuggestions,
  pickGettingStartedBookmarkSample,
  resolveGettingStartedSampleSuggestions
} from '@/core/onboarding/pick-getting-started-bookmark-sample'

const enTranslate: TranslateFn = (key, substitutions) => {
  const title = Array.isArray(substitutions) ? substitutions[0] : substitutions
  switch (key) {
    case 'getting_started_sample_clue_article_about':
      return `That article about ${title ?? ''}`
    case 'getting_started_sample_clue_saved_about':
      return `Something I saved about ${title ?? ''}`
    case 'getting_started_sample_clue_wanted_to_read':
      return `Something I wanted to read about ${title ?? ''}`
    case 'getting_started_sample_clue_fallback':
      return 'something I bookmarked'
    default:
      return key
  }
}

describe('pick-getting-started-bookmark-sample', () => {
  it('有标题书签：取 savedAt 最近一条做成口语样句', () => {
    const sample = pickGettingStartedBookmarkSample(
      [
        {
          kind: 'bookmark',
          title: 'Older Doc',
          savedAt: '2024-01-01T00:00:00.000Z'
        },
        {
          kind: 'bookmark',
          title: 'Fresh Notes',
          savedAt: '2025-06-01T12:00:00.000Z'
        },
        { kind: 'folder', title: 'Work' }
      ],
      enTranslate
    )
    expect(sample).toEqual({
      title: 'Fresh Notes',
      clue: 'That article about Fresh Notes'
    })
  })

  it('listGettingStartedBookmarkSuggestions 最多 3 条、模板轮换、去重标题', () => {
    const samples = listGettingStartedBookmarkSuggestions(
      [
        { kind: 'bookmark', title: 'A', savedAt: '2025-03-01T00:00:00.000Z' },
        { kind: 'bookmark', title: 'B', savedAt: '2025-02-01T00:00:00.000Z' },
        { kind: 'bookmark', title: 'C', savedAt: '2025-01-01T00:00:00.000Z' },
        { kind: 'bookmark', title: 'a', savedAt: '2024-01-01T00:00:00.000Z' },
        { kind: 'bookmark', title: 'D', savedAt: '2023-01-01T00:00:00.000Z' }
      ],
      enTranslate,
      3
    )
    expect(samples).toHaveLength(3)
    expect(samples.map(s => s.clue)).toEqual([
      'That article about A',
      'Something I saved about B',
      'Something I wanted to read about C'
    ])
  })

  it('空树 → null / 空列表', () => {
    expect(pickGettingStartedBookmarkSample([], enTranslate)).toBeNull()
    expect(listGettingStartedBookmarkSuggestions([], enTranslate)).toEqual([])
  })

  it('仅文件夹或空标题 → null', () => {
    expect(
      pickGettingStartedBookmarkSample(
        [
          { kind: 'folder', title: 'Bookmarks Bar' },
          { kind: 'bookmark', title: '   ' }
        ],
        enTranslate
      )
    ).toBeNull()
  })

  it('formatGettingStartedBookmarkClue 空标题退回通用句', () => {
    expect(formatGettingStartedBookmarkClue('', enTranslate)).toBe('something I bookmarked')
    expect(formatGettingStartedBookmarkClue('  ', enTranslate)).toBe('something I bookmarked')
  })

  it('resolveGettingStartedSampleSuggestions：无书签用 fallback；有书签取首条样句', () => {
    expect(
      resolveGettingStartedSampleSuggestions([], 'something I bookmarked', enTranslate)
    ).toEqual([{ title: '', clue: 'something I bookmarked' }])
    expect(
      resolveGettingStartedSampleSuggestions(
        [{ kind: 'bookmark', title: 'MDN' }],
        'fallback',
        enTranslate
      )
    ).toEqual([{ title: 'MDN', clue: 'That article about MDN' }])
  })
})
