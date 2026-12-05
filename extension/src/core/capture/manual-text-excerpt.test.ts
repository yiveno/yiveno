import { describe, expect, it } from 'vitest'

import { normalizeManualTextExcerpt } from '@/core/capture/manual-text-excerpt'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'

describe('normalizeManualTextExcerpt', () => {
  it('正文 trim 后为空 → null', () => {
    expect(normalizeManualTextExcerpt({ text: '   \n  ' })).toBeNull()
  })

  it('正文截断至 10000；标题取首非空行截断 80；pageTitle 恒空', () => {
    const long = `${'A'.repeat(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)}XYZ`
    const firstLine = `Title line ${'x'.repeat(100)}`
    const result = normalizeManualTextExcerpt({
      text: `\n  ${firstLine}\nsecond line\n${long}`
    })
    expect(result).not.toBeNull()
    expect(result!.selectedText).toHaveLength(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
    expect(result!.pageTitle).toBe('')
    expect(result!.title).toBe(firstLine.trim().slice(0, 80))
    expect(result!.sourceUrl).toBeUndefined()
    expect(result!.sourceLabel).toBeUndefined()
  })

  it('http(s) 来源 → sourceUrl + domain；永不伪造非 http(s)', () => {
    const url = normalizeManualTextExcerpt({
      text: 'body',
      source: 'https://Example.com/path?q=1'
    })
    expect(url?.sourceUrl).toBe('https://example.com/path?q=1')
    expect(url?.domain).toBe('example.com')
    expect(url?.sourceLabel).toBeUndefined()

    const bare = normalizeManualTextExcerpt({ text: 'body', source: 'example.com' })
    expect(bare?.sourceUrl).toBeUndefined()
    expect(bare?.sourceLabel).toBe('example.com')

    const js = normalizeManualTextExcerpt({ text: 'body', source: 'javascript:alert(1)' })
    expect(js?.sourceUrl).toBeUndefined()
    expect(js?.sourceLabel).toBe('javascript:alert(1)')
  })
})
