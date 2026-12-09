import { describe, expect, it } from 'vitest'

import { previewExcerptText } from '@/core/excerpt-format/preview-excerpt-text'
import { splitTextByHighlightTerms } from '@/core/search/split-text-by-highlight-terms'

describe('previewExcerptText + highlight', () => {
  it('剥后文本上命中词 mark 位置正确', () => {
    // 粗体 + 链接 ≥2 类 → 判真后去符号
    const raw = 'See **boldTarget** and [more](https://example.com)'
    const display = previewExcerptText(raw)
    expect(display).toBe('See boldTarget and more')
    expect(splitTextByHighlightTerms(display, ['boldTarget'])).toEqual([
      { text: 'See ', hit: false },
      { text: 'boldTarget', hit: true },
      { text: ' and more', hit: false }
    ])
  })

  it('标题井号剥后不影响命中定位', () => {
    // 标题 + 粗体 ≥2 类 → 判真
    const withTwo = '# HeadingWord\n\n**body** text'
    const display = previewExcerptText(withTwo)
    expect(display).toContain('HeadingWord')
    expect(display).not.toMatch(/^#\s/)
    const parts = splitTextByHighlightTerms(display, ['HeadingWord'])
    const hit = parts.find(p => p.hit)
    expect(hit?.text).toBe('HeadingWord')
  })
})
