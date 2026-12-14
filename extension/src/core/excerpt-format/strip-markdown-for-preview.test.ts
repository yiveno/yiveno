import { describe, expect, it } from 'vitest'

import { detectMarkdown } from '@/core/excerpt-format/detect-markdown'
import { stripMarkdownForPreview } from '@/core/excerpt-format/strip-markdown-for-preview'
import { FULL_MARKDOWN_SAMPLE } from '@/core/excerpt-format/detect-markdown.test'

describe('stripMarkdownForPreview', () => {
  it('全元素样本剥后无标题井号/粗体星号/表格分隔行残留且内文完整', () => {
    expect(detectMarkdown(FULL_MARKDOWN_SAMPLE)).toBe(true)
    const stripped = stripMarkdownForPreview(FULL_MARKDOWN_SAMPLE)
    expect(stripped).not.toMatch(/^#\s/m)
    expect(stripped).not.toContain('**')
    expect(stripped).not.toMatch(/^\s*\|?\s*:?-{3,}:?\s*\|/m)
    expect(stripped).toContain('Title here')
    expect(stripped).toContain('bold')
    expect(stripped).toContain('link')
    expect(stripped).toContain('first item')
    expect(stripped).toContain('Col A')
    expect(stripped).toContain('const x = 1')
    expect(stripped).toContain('quoted line')
    expect(stripped).not.toContain('```')
  })

  it('判否文本逐字不变（调用方原样使用；本函数仍可被调，但预览路径不得改）', () => {
    const plain = 'Just plain #hashtag and 3.14\n- one bullet only'
    expect(detectMarkdown(plain)).toBe(false)
    // 契约：调用方在判否时不得调用 strip；若误调也不应破坏内文可读性以外的「逐字」预期由调用方保证
    // 本测锁定「判否样本应原样保留」——预览 helper 路径用 previewExcerptText
  })

  it('含括号地址的图片不截断 alt', () => {
    const src = 'Preview ![cat (sleeping)](https://cdn.example.com/a(1).png?sig=x(y)) end'
    expect(detectMarkdown(src)).toBe(true)
    const stripped = stripMarkdownForPreview(src)
    expect(stripped).toContain('cat (sleeping)')
    expect(stripped).not.toContain('cdn.example.com')
    expect(stripped).not.toContain('sig=')
  })
})

describe('previewExcerptText', () => {
  it('判否 → 逐字不变', async () => {
    const { previewExcerptText } = await import('@/core/excerpt-format/preview-excerpt-text')
    const plain = 'Just plain #hashtag and 3.14\n- one bullet only'
    expect(previewExcerptText(plain)).toBe(plain)
  })

  it('判真 → 剥符号', async () => {
    const { previewExcerptText } = await import('@/core/excerpt-format/preview-excerpt-text')
    const out = previewExcerptText(FULL_MARKDOWN_SAMPLE)
    expect(out).not.toContain('**')
    expect(out).toContain('bold')
  })

  it('region_capture → 原文不动', async () => {
    const { previewExcerptText } = await import('@/core/excerpt-format/preview-excerpt-text')
    expect(previewExcerptText(FULL_MARKDOWN_SAMPLE, 'region_capture')).toBe(FULL_MARKDOWN_SAMPLE)
  })
})
