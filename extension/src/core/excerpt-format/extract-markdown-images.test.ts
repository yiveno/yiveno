import { describe, expect, it } from 'vitest'

import {
  extractMarkdownImages,
  hasParseableHttpMarkdownImage,
  normalizeMarkdownImageUrl,
  parseMarkdownLinkDestination,
  replaceMarkdownImagesWithAlt
} from '@/core/excerpt-format/extract-markdown-images'

describe('extractMarkdownImages', () => {
  it('普通图片：alt / 地址 / 起止位置', () => {
    const text = 'before ![diagram](https://cdn.example.com/a.png) after'
    const hits = extractMarkdownImages(text)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      alt: 'diagram',
      rawUrl: 'https://cdn.example.com/a.png',
      title: null,
      wrapperHref: null
    })
    expect(text.slice(hits[0]!.start, hits[0]!.end)).toBe(
      '![diagram](https://cdn.example.com/a.png)'
    )
  })

  it('尖括号包裹地址', () => {
    const hits = extractMarkdownImages('![x](<https://cdn.example.com/a.png>)')
    expect(hits[0]?.rawUrl).toBe('https://cdn.example.com/a.png')
  })

  it('三种 title 定界：双引号 / 单引号 / 圆括号', () => {
    const dq = extractMarkdownImages('![a](https://cdn.example.com/a.png "t1")')
    expect(dq[0]).toMatchObject({ rawUrl: 'https://cdn.example.com/a.png', title: 't1' })

    const sq = extractMarkdownImages("![a](https://cdn.example.com/a.png 't2')")
    expect(sq[0]).toMatchObject({ rawUrl: 'https://cdn.example.com/a.png', title: 't2' })

    const pq = extractMarkdownImages('![a](https://cdn.example.com/a.png (t3))')
    expect(pq[0]).toMatchObject({ rawUrl: 'https://cdn.example.com/a.png', title: 't3' })
  })

  it('地址含平衡括号不截断', () => {
    const url = 'https://cdn.example.com/a(1).png?sig=x(y)'
    const hits = extractMarkdownImages(`![paren](${url})`)
    expect(hits[0]?.rawUrl).toBe(url)
    expect(hits[0]?.alt).toBe('paren')
  })

  it('外层链接包裹图片', () => {
    const text = '[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/post)'
    const hits = extractMarkdownImages(text)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      alt: 'shot',
      rawUrl: 'https://cdn.example.com/a.png',
      wrapperHref: 'https://cdn.example.com/post'
    })
    expect(text.slice(hits[0]!.start, hits[0]!.end)).toBe(text)
  })

  it('围栏与行内代码内字面语法不解析', () => {
    const fenced = ['```', '![no](https://cdn.example.com/in-fence.png)', '```'].join('\n')
    expect(extractMarkdownImages(fenced)).toEqual([])

    const inline = 'see `![no](https://cdn.example.com/in-code.png)` here'
    expect(extractMarkdownImages(inline)).toEqual([])

    const mixed = [
      '![yes](https://cdn.example.com/ok.png)',
      '```',
      '![no](https://cdn.example.com/fence.png)',
      '```'
    ].join('\n')
    const hits = extractMarkdownImages(mixed)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.rawUrl).toBe('https://cdn.example.com/ok.png')
  })

  it('同地址去重保留首次；规范化只去 fragment 保留 query', () => {
    const text = [
      '![a](https://cdn.example.com/a.png?x=1#frag1)',
      '![b](https://cdn.example.com/a.png?x=1#frag2)',
      '![c](https://cdn.example.com/other.png)'
    ].join('\n')
    const hits = extractMarkdownImages(text)
    expect(hits).toHaveLength(2)
    expect(hits[0]?.alt).toBe('a')
    expect(hits[0]?.rawUrl).toBe('https://cdn.example.com/a.png?x=1#frag1')
    expect(hits[1]?.alt).toBe('c')
    expect(normalizeMarkdownImageUrl('https://cdn.example.com/a.png?x=1#frag')).toBe(
      'https://cdn.example.com/a.png?x=1'
    )
  })

  it('alt 含嵌套方括号：按平衡括号取 label', () => {
    const hits = extractMarkdownImages('![foo [bar] baz](https://cdn.example.com/a.png)')
    expect(hits[0]?.alt).toBe('foo [bar] baz')
    expect(hits[0]?.rawUrl).toBe('https://cdn.example.com/a.png')
  })
})

describe('hasParseableHttpMarkdownImage / replaceMarkdownImagesWithAlt', () => {
  it('http(s) 图片为真；非 http 图为假', () => {
    expect(hasParseableHttpMarkdownImage('![a](https://cdn.example.com/a.png)')).toBe(true)
    expect(hasParseableHttpMarkdownImage('![a](http://cdn.example.com/a.png)')).toBe(true)
    expect(hasParseableHttpMarkdownImage('![a](javascript:alert(1))')).toBe(false)
    expect(hasParseableHttpMarkdownImage('[link](https://example.com)')).toBe(false)
  })

  it('投影留 alt、去地址；空 alt 收敛空白', () => {
    expect(replaceMarkdownImagesWithAlt('see ![cats](https://cdn.example.com/a.png) here')).toBe(
      'see cats here'
    )
    expect(replaceMarkdownImagesWithAlt('![x](https://cdn.example.com/a(1).png?s=1) end')).toBe(
      'x end'
    )
    expect(replaceMarkdownImagesWithAlt('![](https://cdn.example.com/a.png)\nnext')).toBe('next')
  })
})

describe('parseMarkdownLinkDestination', () => {
  it('title 不并入 href', () => {
    const src = '(https://cdn.example.com/a.png "hello")'
    const dest = parseMarkdownLinkDestination(src, 0)
    expect(dest).toMatchObject({
      href: 'https://cdn.example.com/a.png',
      title: 'hello'
    })
  })
})
