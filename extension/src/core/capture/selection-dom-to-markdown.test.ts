/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'

import {
  SELECTION_MISSING_IMAGE_URL,
  pickMeaningfulImageAlt,
  resolveHtmlImageUrl,
  serializeRangeToMarkdown,
  serializeRootToMarkdown,
  toAbsoluteHttpUrl
} from '@/core/capture/selection-dom-to-markdown'
import { detectMarkdown } from '@/core/excerpt-format/detect-markdown'
import { extractMarkdownImages } from '@/core/excerpt-format/extract-markdown-images'
import { projectRemoteImages } from '@/pages/detail/excerpt-markdown/project-remote-images'
import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'

function mount(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

function selectAll(root: HTMLElement): Range {
  const range = document.createRange()
  range.selectNodeContents(root)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  return range
}

function placeholders(blocks: ReturnType<typeof projectRemoteImages>) {
  return blocks.filter(b => b.type === 'remote_image_placeholder')
}

describe('selection-dom-to-markdown', () => {
  it('figure + figcaption：保留图片引用与顺序，有意义 alt 来自 figcaption', () => {
    const root = mount(`
      <p>Before cats.</p>
      <figure>
        <img src="/wiki/cat.jpg" alt="" />
        <figcaption>Various types of cats</figcaption>
      </figure>
      <p>After cats.</p>
    `)
    const md = serializeRootToMarkdown(root, 'https://en.wikipedia.org/wiki/Cat')
    const images = extractMarkdownImages(md)
    expect(images).toHaveLength(1)
    expect(images[0]?.alt).toBe('Various types of cats')
    expect(images[0]?.rawUrl).toBe('https://en.wikipedia.org/wiki/cat.jpg')
    expect(md.indexOf('Before cats')).toBeLessThan(md.indexOf('!['))
    expect(md.indexOf('![')).toBeLessThan(md.indexOf('After cats'))
    // 不把长 figcaption 再当正文重复堆一遍
    expect(md.match(/Various types of cats/g)?.length).toBe(1)

    const projected = projectRemoteImages(parseMarkdown(md))
    expect(placeholders(projected)).toHaveLength(1)
    root.remove()
  })

  it('段落内裸 img：原顺序保留媒体引用', () => {
    const root = mount(`
      <p>Hello <img src="https://cdn.example.com/a.png" alt="chart" /> world</p>
    `)
    const md = serializeRootToMarkdown(root, 'https://example.com/page')
    expect(md).toContain('Hello')
    expect(md).toContain('![chart](https://cdn.example.com/a.png)')
    expect(md).toContain('world')
    expect(extractMarkdownImages(md)).toHaveLength(1)
    root.remove()
  })

  it('表格 / infobox 式容器内 img：保留引用且不丢邻接文本', () => {
    const root = mount(`
      <table class="infobox">
        <tr><th>Conservation status</th></tr>
        <tr>
          <td>
            <img src="//upload.wikimedia.org/cat.png" alt="Domesticated" />
            <div>Domesticated</div>
          </td>
        </tr>
        <tr><td>Scientific classification</td></tr>
      </table>
    `)
    const md = serializeRootToMarkdown(root, 'https://en.wikipedia.org/wiki/Cat')
    const images = extractMarkdownImages(md)
    expect(images).toHaveLength(1)
    expect(images[0]?.rawUrl).toBe('https://upload.wikimedia.org/cat.png')
    expect(md).toContain('Conservation status')
    expect(md).toContain('Scientific classification')
    expect(md.indexOf('Conservation status')).toBeLessThan(md.indexOf('!['))
    expect(md.indexOf('![')).toBeLessThan(md.indexOf('Scientific classification'))
    root.remove()
  })

  it('失败形态：无真实地址 → 缺失哨兵，详情可投影占位而非丢弃', () => {
    const root = mount(`<p><img alt="gone" data-src="" /></p>`)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(md).toContain(`![gone](${SELECTION_MISSING_IMAGE_URL})`)
    const projected = projectRemoteImages(parseMarkdown(md))
    const ph = placeholders(projected)[0]
    expect(ph?.type).toBe('remote_image_placeholder')
    if (ph?.type === 'remote_image_placeholder') {
      expect(ph.imageHref).toBeNull()
      expect(ph.alt).toBe('gone')
    }
    root.remove()
  })

  it('失败形态：javascript 协议不当真图地址，走缺失哨兵', () => {
    const root = mount(`<img src="javascript:alert(1)" alt="x" />`)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(md).toContain(`![x](${SELECTION_MISSING_IMAGE_URL})`)
    expect(md).not.toContain('javascript:')
    root.remove()
  })

  it('图注口径：有意义 alt 保留；空 alt 不造假；不堆重复域名正文', () => {
    expect(pickMeaningfulImageAlt('Cats', 'long caption')).toBe('Cats')
    expect(pickMeaningfulImageAlt('', 'Short caption')).toBe('Short caption')
    expect(pickMeaningfulImageAlt('   ', '   ')).toBe('')
    const long = 'x'.repeat(200)
    expect(pickMeaningfulImageAlt('', long)).toBe('')

    const root = mount(`
      <figure>
        <img src="https://cdn.example.com/a.png" alt="Cats" />
        <figcaption>Cats — see cdn.example.com for more</figcaption>
      </figure>
    `)
    const md = serializeRootToMarkdown(root, 'https://cdn.example.com/page')
    expect(extractMarkdownImages(md)[0]?.alt).toBe('Cats')
    // figcaption 全文不另落正文（避免长描边 + 域名重复）
    expect(md).not.toContain('see cdn.example.com')
    const projected = projectRemoteImages(parseMarkdown(md))
    const ph = placeholders(projected)[0]
    expect(ph?.type).toBe('remote_image_placeholder')
    if (ph?.type === 'remote_image_placeholder') {
      expect(ph.domain).toBe('cdn.example.com')
      expect(ph.alt).toBe('Cats')
    }
    root.remove()
  })

  it('负例：纯文本选区不含图片语法', () => {
    const root = mount(`<p>Only plain text here.</p>`)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(md).toBe('Only plain text here.')
    expect(extractMarkdownImages(md)).toHaveLength(0)
    root.remove()
  })

  it('负例：选区只含 figcaption 不含 img → 文本，不造假图', () => {
    const root = mount(`<figure><figcaption>Caption only</figcaption></figure>`)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(md).toContain('Caption only')
    expect(extractMarkdownImages(md)).toHaveLength(0)
    root.remove()
  })

  it('Range 序列化与 script/事件净化：不保存 script 内容', () => {
    const root = mount(`
      <p>Safe</p>
      <script>window.evil=1</script>
      <img src="https://cdn.example.com/a.png" alt="ok" onclick="evil()" />
    `)
    const range = selectAll(root)
    const md = serializeRangeToMarkdown(range, 'https://example.com/')
    expect(md).toContain('Safe')
    expect(md).toContain('![ok](https://cdn.example.com/a.png)')
    expect(md).not.toContain('evil')
    expect(md).not.toContain('onclick')
    root.remove()
  })

  it('srcset / 相对地址 / 懒加载属性取真实地址', () => {
    const img = document.createElement('img')
    img.setAttribute('srcset', '/img/a-large.png 2x, /img/a.png 1x')
    expect(resolveHtmlImageUrl(img, 'https://cdn.example.com/page')).toBe(
      'https://cdn.example.com/img/a-large.png'
    )

    const lazy = document.createElement('img')
    lazy.setAttribute('data-src', 'https://cdn.example.com/lazy.png')
    expect(resolveHtmlImageUrl(lazy, 'https://example.com/')).toBe(
      'https://cdn.example.com/lazy.png'
    )

    expect(toAbsoluteHttpUrl('/r.png', 'https://ex.com/a/b')).toBe('https://ex.com/r.png')
    expect(toAbsoluteHttpUrl('javascript:alert(1)', 'https://ex.com/')).toBeNull()
  })

  it('picture > img 计入选区', () => {
    const root = mount(`
      <picture>
        <source srcset="https://cdn.example.com/a.webp" type="image/webp" />
        <img src="https://cdn.example.com/a.png" alt="pic" />
      </picture>
    `)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(extractMarkdownImages(md)).toEqual([
      expect.objectContaining({
        alt: 'pic',
        rawUrl: 'https://cdn.example.com/a.png'
      })
    ])
    root.remove()
  })

  it('H1–H6 输出 ATX # 标题（非 setext）', () => {
    const root = mount(`
      <h1>One</h1>
      <h2>Two</h2>
      <h3>Three</h3>
      <h6>Six</h6>
    `)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(md).toContain('# One')
    expect(md).toContain('## Two')
    expect(md).toContain('### Three')
    expect(md).toContain('###### Six')
    expect(md).not.toMatch(/^One\n=+/m)
    expect(md).not.toMatch(/^Two\n-+/m)
    root.remove()
  })

  it('标题 + 图：保序且标题为 ATX（复制原文/去重键吃 selectedText 字面）', () => {
    const root = mount(`
      <h2>Cats</h2>
      <p>Before</p>
      <img src="https://cdn.example.com/a.png" alt="chart" />
      <p>After</p>
    `)
    const md = serializeRootToMarkdown(root, 'https://example.com/')
    expect(md).toContain('## Cats')
    expect(md.indexOf('## Cats')).toBeLessThan(md.indexOf('Before'))
    expect(md.indexOf('Before')).toBeLessThan(md.indexOf('!['))
    expect(md.indexOf('![')).toBeLessThan(md.indexOf('After'))
    // 去重键 / 复制原文均以 selectedText 字面为准：含 ATX 前缀
    expect(md.startsWith('## Cats') || md.includes('\n## Cats')).toBe(true)
    root.remove()
  })
})

describe('detectMarkdown · 含图选区（含 region_capture）', () => {
  it('region_capture 含可解析图片时须进 Markdown 详情投影（不得恒否导致静默无图）', () => {
    const text = '![diagram](https://cdn.example.com/a.png)\n\nBody'
    expect(detectMarkdown(text, 'region_capture')).toBe(true)
    expect(detectMarkdown(text, 'selection_toolbar')).toBe(true)
  })
})
