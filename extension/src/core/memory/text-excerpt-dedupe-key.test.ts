import { describe, expect, it } from 'vitest'

import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { buildTextExcerptDedupeKey } from '@/core/memory/text-excerpt-dedupe-key'

describe('text-excerpt-dedupe-key', () => {
  it('仅空白差异的正文视为不同键（不折叠内部空白）', () => {
    const a = buildTextExcerptDedupeKey({ selectedText: 'hello world' })
    const b = buildTextExcerptDedupeKey({ selectedText: 'hello  world' })
    expect(a).not.toBe(b)
  })

  it('sourceLabel 不同视为不同键', () => {
    const a = buildTextExcerptDedupeKey({ selectedText: 't', sourceLabel: 'notes-a' })
    const b = buildTextExcerptDedupeKey({ selectedText: 't', sourceLabel: 'notes-b' })
    expect(a).not.toBe(b)
  })

  it('正文前一万字相同、尾部不同视为重复键', () => {
    const prefix = 'x'.repeat(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
    const a = buildTextExcerptDedupeKey({ selectedText: `${prefix}tail-a` })
    const b = buildTextExcerptDedupeKey({ selectedText: `${prefix}tail-b` })
    expect(a).toBe(b)
  })

  it('sourceUrl 优先于 sourceLabel 作来源身份', () => {
    const url = buildTextExcerptDedupeKey({
      selectedText: 't',
      sourceUrl: 'https://a.com',
      sourceLabel: 'ignored'
    })
    const labelOnly = buildTextExcerptDedupeKey({ selectedText: 't', sourceLabel: 'ignored' })
    expect(url).not.toBe(labelOnly)
  })
})
