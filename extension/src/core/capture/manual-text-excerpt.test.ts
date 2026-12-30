import { describe, expect, it } from 'vitest'

import {
  deriveManualExcerptTitle,
  extractUrlFromManualPaste,
  MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH,
  MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH,
  normalizeManualTextExcerpt
} from '@/core/capture/manual-text-excerpt'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'

describe('normalizeManualTextExcerpt', () => {
  it('正文 trim 后为空 → null', () => {
    expect(normalizeManualTextExcerpt({ text: '   \n  ' })).toBeNull()
  })

  it('正文截断至 10000；标题取首非空行截断 80 并带省略号；pageTitle 恒空', () => {
    const long = `${'A'.repeat(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)}XYZ`
    const firstLine = `Title line ${'x'.repeat(100)}`
    const result = normalizeManualTextExcerpt({
      text: `\n  ${firstLine}\nsecond line\n${long}`
    })
    expect(result).not.toBeNull()
    expect(result!.selectedText).toHaveLength(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
    expect(result!.pageTitle).toBe('')
    expect(result!.title.endsWith('…')).toBe(true)
    expect(result!.title).toHaveLength(MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH)
    expect(result!.title).toBe(deriveManualExcerptTitle(firstLine))
    expect(result!.titleSource).toBe('derived')
    expect(result!.sourceUrl).toBeUndefined()
    expect(result!.sourceLabel).toBeUndefined()
  })

  it('用户填了标题 → titleSource=user；留空 → derived', () => {
    const withUser = normalizeManualTextExcerpt({
      text: 'body first line\nmore',
      title: '  My locked title  '
    })
    expect(withUser?.title).toBe('My locked title')
    expect(withUser?.titleSource).toBe('user')

    const empty = normalizeManualTextExcerpt({ text: 'body first line', title: '   ' })
    expect(empty?.titleSource).toBe('derived')
    expect(empty?.title).toBe('body first line')
  })

  it('显式 titleSource=llm / user / derived 三分支', () => {
    const llm = normalizeManualTextExcerpt({
      text: 'body first line\nmore',
      title: 'Imaging: echo to maps',
      titleSource: 'llm'
    })
    expect(llm?.title).toBe('Imaging: echo to maps')
    expect(llm?.titleSource).toBe('llm')

    const user = normalizeManualTextExcerpt({
      text: 'body first line',
      title: 'My edit',
      titleSource: 'user'
    })
    expect(user?.titleSource).toBe('user')

    const derivedExplicit = normalizeManualTextExcerpt({
      text: 'body first line',
      title: 'ignored when derived',
      titleSource: 'derived'
    })
    expect(derivedExplicit?.title).toBe('body first line')
    expect(derivedExplicit?.titleSource).toBe('derived')
  })

  it('deriveManualExcerptTitle 未超长不加省略号', () => {
    expect(deriveManualExcerptTitle('short title')).toBe('short title')
  })

  it('首行图片语法 → 用 alt；绝不写图片语法原文', () => {
    expect(deriveManualExcerptTitle('![cats diagram](https://cdn.example.com/a.png)\nmore')).toBe(
      'cats diagram'
    )
    expect(deriveManualExcerptTitle('![](https://cdn.example.com/a.png)\nSecond line title')).toBe(
      'Second line title'
    )
    const onlyEmptyAlt = deriveManualExcerptTitle('![](https://cdn.example.com/a.png)')
    expect(onlyEmptyAlt).toBe('')
    expect(onlyEmptyAlt).not.toContain('![')
    expect(onlyEmptyAlt).not.toContain('cdn.example.com')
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

  it('附注非空 → trim 后带 note；空/纯空白不带 note；不静默截断超长', () => {
    expect(normalizeManualTextExcerpt({ text: 'body', note: '  keep  ' })?.note).toBe('keep')
    expect(normalizeManualTextExcerpt({ text: 'body', note: '   \n ' })?.note).toBeUndefined()
    expect(normalizeManualTextExcerpt({ text: 'body' })?.note).toBeUndefined()
    const long = 'x'.repeat(600)
    expect(normalizeManualTextExcerpt({ text: 'body', note: long })?.note).toBe(long)
  })
})

describe('extractUrlFromManualPaste', () => {
  it('识别段落末尾或行内首个 http(s) 链接并剥离尾标点', () => {
    expect(
      extractUrlFromManualPaste('先留档，再重逢。\n\nhttps://yiveno.com/notes/capture。')
    ).toEqual({
      href: 'https://yiveno.com/notes/capture',
      domain: 'yiveno.com'
    })

    expect(extractUrlFromManualPaste('参考（https://www.example.com/a?x=1），再看第二段')).toEqual({
      href: 'https://www.example.com/a?x=1',
      domain: 'www.example.com'
    })
  })

  it('无链接、非 http(s) 或超来源上限返回 null', () => {
    expect(extractUrlFromManualPaste('纯文字没有链接')).toBeNull()
    expect(extractUrlFromManualPaste('example.com/no-scheme')).toBeNull()
    expect(extractUrlFromManualPaste('javascript:alert(1)')).toBeNull()
    const tooLong = `https://example.com/${'a'.repeat(MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH)}`
    expect(extractUrlFromManualPaste(tooLong)).toBeNull()
  })
})
