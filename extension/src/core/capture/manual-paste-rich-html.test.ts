/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'

import { SELECTION_MISSING_IMAGE_URL } from '@/core/capture/selection-dom-to-markdown'
import { convertPastedRichHtmlToMarkdown } from '@/core/capture/manual-paste-rich-html'

describe('convertPastedRichHtmlToMarkdown', () => {
  it('维基式图文段：文-图-文顺序与 alt 保留', () => {
    const html = `
      <p>Before cats.</p>
      <figure>
        <img src="https://upload.example.org/cat.jpg" alt="Various cats" />
      </figure>
      <p>After cats.</p>
    `
    const md = convertPastedRichHtmlToMarkdown(html)
    expect(md).not.toBeNull()
    expect(md).toContain('![Various cats](https://upload.example.org/cat.jpg)')
    expect(md!.indexOf('Before cats')).toBeLessThan(md!.indexOf('!['))
    expect(md!.indexOf('![')).toBeLessThan(md!.indexOf('After cats'))
  })

  it('富文本粘贴复用同链路：H2 输出 ATX ##', () => {
    const html = `
      <h2>Section</h2>
      <p>Lead</p>
      <img src="https://cdn.example.com/a.png" alt="a" />
    `
    const md = convertPastedRichHtmlToMarkdown(html)
    expect(md).not.toBeNull()
    expect(md).toContain('## Section')
    expect(md).toContain('![a](https://cdn.example.com/a.png)')
  })

  it('协议相对地址解析为 https', () => {
    const html = `<p>x</p><img src="//upload.example.org/a.png" alt="a" /><p>y</p>`
    const md = convertPastedRichHtmlToMarkdown(html)
    expect(md).toContain('![a](https://upload.example.org/a.png)')
  })

  it('相对地址 + base 元素 href → 按 base 解析', () => {
    const html = `
      <base href="https://en.wikipedia.org/wiki/Cat" />
      <p>Before</p>
      <img src="/wiki/cat.jpg" alt="cat" />
      <p>After</p>
    `
    const md = convertPastedRichHtmlToMarkdown(html, 'https://ignored.example/')
    expect(md).toContain('![cat](https://en.wikipedia.org/wiki/cat.jpg)')
  })

  it('相对地址 + baseHrefHint（无 base 元素）→ 按 hint 解析', () => {
    const html = `<p>Before</p><img src="/wiki/cat.jpg" alt="cat" /><p>After</p>`
    const md = convertPastedRichHtmlToMarkdown(html, 'https://en.wikipedia.org/wiki/Cat')
    expect(md).toContain('![cat](https://en.wikipedia.org/wiki/cat.jpg)')
  })

  it('无 img 的富文本 → null', () => {
    const html = `<p>Hello <a href="https://example.com">link</a> <strong>bold</strong></p>`
    expect(convertPastedRichHtmlToMarkdown(html)).toBeNull()
  })

  it('data: 图片 → 缺失哨兵，不含 base64 原文', () => {
    const html = `<p>x</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="x" /><p>y</p>`
    const md = convertPastedRichHtmlToMarkdown(html)
    expect(md).not.toBeNull()
    expect(md).toContain(SELECTION_MISSING_IMAGE_URL)
    expect(md).not.toContain('data:image')
    expect(md).not.toContain('iVBORw0KGgo')
  })

  it('含 script/style/onerror 时跳过脚本样式文本，图片仍转换', () => {
    const html = `
      <style>.x{color:red}</style>
      <script>alert(1)</script>
      <p>Before</p>
      <img src="https://cdn.example.com/a.png" alt="chart" onerror="alert(2)" />
      <p>After</p>
    `
    const md = convertPastedRichHtmlToMarkdown(html)
    expect(md).toContain('![chart](https://cdn.example.com/a.png)')
    expect(md).not.toContain('alert')
    expect(md).not.toContain('color:red')
    expect(md).not.toContain('.x{')
  })

  it('空字符串与超长 html → null', () => {
    expect(convertPastedRichHtmlToMarkdown('')).toBeNull()
    const oversized = `<img src="https://cdn.example.com/a.png" alt="a" />${'x'.repeat(2_000_001)}`
    expect(oversized.length).toBeGreaterThan(2_000_000)
    expect(convertPastedRichHtmlToMarkdown(oversized)).toBeNull()
  })

  it('链接包裹图片 → 结果含图片语法', () => {
    const html = `<p>Before <a href="https://example.com/page"><img src="https://cdn.example.com/a.png" alt="linked" /></a> After</p>`
    const md = convertPastedRichHtmlToMarkdown(html)
    expect(md).toContain('![linked](https://cdn.example.com/a.png)')
  })
})
