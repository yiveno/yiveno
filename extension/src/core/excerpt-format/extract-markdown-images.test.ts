import { describe, expect, it } from 'vitest'

import {
  extractMarkdownImages,
  findMarkdownImagesAll,
  hasParseableHttpMarkdownImage,
  normalizeMarkdownImageUrl,
  parseMarkdownLinkDestination,
  replaceMarkdownImagesWithAlt
} from '@/core/excerpt-format/extract-markdown-images'

/** ChatGPT 复制形态：无感叹号、images.openai.com、purpose=inline、后跟来源域名链。 */
const CHATGPT_LINK_IMAGE_GOLD = [
  '[Chart of regional coverage](https://images.openai.com/static-rsc/img-aaa?purpose=inline&sig=1)',
  '',
  '[publinews.gt](https://publinews.gt/story/regional-coverage)',
  '',
  '[Second figure](https://images.openai.com/static-rsc/img-bbb?purpose=inline)',
  '',
  '[publinews.gt](https://publinews.gt/story/regional-coverage#fig2)'
].join('\n')

describe('extractMarkdownImages', () => {
  it('普通图片：alt / 地址 / 起止位置 / sourceKind=syntax', () => {
    const text = 'before ![diagram](https://cdn.example.com/a.png) after'
    const hits = extractMarkdownImages(text)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      alt: 'diagram',
      rawUrl: 'https://cdn.example.com/a.png',
      title: null,
      wrapperHref: null,
      sourceKind: 'syntax'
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
      wrapperHref: 'https://cdn.example.com/post',
      sourceKind: 'syntax'
    })
    expect(text.slice(hits[0]!.start, hits[0]!.end)).toBe(text)

    // 内外同址时也不得误判成链接图
    const same = extractMarkdownImages(
      '[![shot](https://cdn.example.com/a.png)](https://cdn.example.com/a.png)'
    )
    expect(same).toHaveLength(1)
    expect(same[0]?.sourceKind).toBe('syntax')
    expect(same[0]?.rawUrl).toBe('https://cdn.example.com/a.png')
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

  it('金样本链接图：无感叹号、images.openai.com、purpose=inline、后跟来源域名 → 提取两图', () => {
    const hits = extractMarkdownImages(CHATGPT_LINK_IMAGE_GOLD)
    expect(hits).toHaveLength(2)
    expect(hits.every(h => h.sourceKind === 'link')).toBe(true)
    expect(hits[0]).toMatchObject({
      alt: 'Chart of regional coverage',
      rawUrl: 'https://images.openai.com/static-rsc/img-aaa?purpose=inline&sig=1',
      wrapperHref: null
    })
    expect(hits[1]?.rawUrl).toContain('img-bbb')
  })

  it('扩展名链接独立成段 → 判图；句中普通链接 / 普通网页链不误判', () => {
    expect(extractMarkdownImages('[shot](https://cdn.example.com/a.png)')).toHaveLength(1)
    expect(extractMarkdownImages('[shot](https://cdn.example.com/a.png)')[0]?.sourceKind).toBe(
      'link'
    )

    expect(
      extractMarkdownImages(
        'See [this chart](https://images.openai.com/x?purpose=inline) in context.'
      )
    ).toEqual([])
    expect(extractMarkdownImages('[article](https://example.com/news/story)')).toEqual([])
    expect(findMarkdownImagesAll('before [mid](https://cdn.example.com/a.png) after')).toEqual([])
  })

  it('svg 链接不抓存（不提取）', () => {
    expect(extractMarkdownImages('[icon](https://cdn.example.com/a.svg)')).toEqual([])
    expect(extractMarkdownImages('[icon](https://images.openai.com/a.svg)')).toEqual([])
  })

  it('段内链接图 + 同域来源 → wrapperHref；跨域来源归因仅提图', () => {
    const sameHost = extractMarkdownImages(
      '[x](https://cdn.example.com/a.png) [cdn.example.com](https://cdn.example.com/page)'
    )
    expect(sameHost).toHaveLength(1)
    expect(sameHost[0]?.wrapperHref).toBe('https://cdn.example.com/page')

    const cross = extractMarkdownImages(
      [
        '[x](https://images.openai.com/static-rsc/a?purpose=inline)',
        '[publinews.gt](https://publinews.gt/story)'
      ].join('\n')
    )
    expect(cross).toHaveLength(1)
    expect(cross[0]?.wrapperHref).toBeNull()
  })
})

describe('hasParseableHttpMarkdownImage / replaceMarkdownImagesWithAlt', () => {
  it('http(s) 图片为真；非 http 图为假；独立链接图为真；普通链为假', () => {
    expect(hasParseableHttpMarkdownImage('![a](https://cdn.example.com/a.png)')).toBe(true)
    expect(hasParseableHttpMarkdownImage('![a](http://cdn.example.com/a.png)')).toBe(true)
    expect(hasParseableHttpMarkdownImage('![a](javascript:alert(1))')).toBe(false)
    expect(hasParseableHttpMarkdownImage('[link](https://example.com)')).toBe(false)
    expect(hasParseableHttpMarkdownImage('[shot](https://cdn.example.com/a.png)')).toBe(true)
  })

  it('投影留 alt、去地址；空 alt 收敛空白；链接图同口径', () => {
    expect(replaceMarkdownImagesWithAlt('see ![cats](https://cdn.example.com/a.png) here')).toBe(
      'see cats here'
    )
    expect(replaceMarkdownImagesWithAlt('![x](https://cdn.example.com/a(1).png?s=1) end')).toBe(
      'x end'
    )
    expect(replaceMarkdownImagesWithAlt('![](https://cdn.example.com/a.png)\nnext')).toBe('next')
    expect(replaceMarkdownImagesWithAlt('[diagram](https://cdn.example.com/a.png)\n\nnext')).toBe(
      'diagram\n\nnext'
    )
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
