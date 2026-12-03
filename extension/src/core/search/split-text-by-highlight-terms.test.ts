import { describe, expect, it } from 'vitest'

import { tokenizeKeywordQuery } from '@/core/search/keyword-conformance'
import { splitTextByHighlightTerms } from '@/core/search/split-text-by-highlight-terms'

describe('splitTextByHighlightTerms', () => {
  it('空文本 → 空数组', () => {
    expect(splitTextByHighlightTerms('', ['foo'])).toEqual([])
  })

  it('空词项 / null → 整段不高亮', () => {
    expect(splitTextByHighlightTerms('Hello World', [])).toEqual([
      { text: 'Hello World', hit: false }
    ])
    expect(splitTextByHighlightTerms('Hello World', null)).toEqual([
      { text: 'Hello World', hit: false }
    ])
    expect(splitTextByHighlightTerms('Hello World', undefined)).toEqual([
      { text: 'Hello World', hit: false }
    ])
  })

  it('大小写不敏感，保留原文大小写', () => {
    expect(splitTextByHighlightTerms('Deep RED White', ['red'])).toEqual([
      { text: 'Deep ', hit: false },
      { text: 'RED', hit: true },
      { text: ' White', hit: false }
    ])
  })

  it('无命中 → 整段不高亮', () => {
    expect(splitTextByHighlightTerms('nothing here', ['zzz'])).toEqual([
      { text: 'nothing here', hit: false }
    ])
  })

  it('重叠词项合并区间', () => {
    expect(splitTextByHighlightTerms('JavaScript guide', ['java', 'javascript'])).toEqual([
      { text: 'JavaScript', hit: true },
      { text: ' guide', hit: false }
    ])
  })

  it('CJK 子串命中', () => {
    expect(splitTextByHighlightTerms('长春往事录', ['长春'])).toEqual([
      { text: '长春', hit: true },
      { text: '往事录', hit: false }
    ])
  })

  it('与 tokenizeKeywordQuery 词项口径一致时可高亮', () => {
    const terms = tokenizeKeywordQuery('Retention Analysis')
    expect(terms).toEqual(['retention', 'analysis'])
    const parts = splitTextByHighlightTerms('Retention analysis notes', terms)
    expect(parts).toEqual([
      { text: 'Retention', hit: true },
      { text: ' ', hit: false },
      { text: 'analysis', hit: true },
      { text: ' notes', hit: false }
    ])
  })
})
