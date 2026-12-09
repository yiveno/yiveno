import { describe, expect, it } from 'vitest'

import { parseMarkdown } from '@/pages/detail/excerpt-markdown/parse-markdown'
import type { MdBlock, MdInline } from '@/pages/detail/excerpt-markdown/types'

function collectText(nodes: readonly MdInline[]): string {
  return nodes
    .map(n => {
      if (n.type === 'text' || n.type === 'code') {
        return n.value
      }
      if (n.type === 'br') {
        return '\n'
      }
      if (n.type === 'image_chip') {
        return n.alt || n.domain || ''
      }
      if ('children' in n) {
        return collectText(n.children)
      }
      return ''
    })
    .join('')
}

function flattenBlockText(blocks: readonly MdBlock[]): string {
  const parts: string[] = []
  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
        parts.push(collectText(b.children))
        break
      case 'code':
        parts.push(b.value)
        break
      case 'hr':
        parts.push('---')
        break
      case 'blockquote':
        parts.push(flattenBlockText(b.children))
        break
      case 'ul':
      case 'ol':
        for (const item of b.items) {
          parts.push(flattenBlockText(item.children))
        }
        break
      case 'table':
        for (const cell of b.header) {
          parts.push(collectText(cell))
        }
        for (const row of b.rows) {
          for (const cell of row) {
            parts.push(collectText(cell))
          }
        }
        break
    }
  }
  return parts.join('\n')
}

describe('parseMarkdown', () => {
  it('ATX 标题', () => {
    const blocks = parseMarkdown('# Hello')
    expect(blocks).toEqual([
      { type: 'heading', level: 1, children: [{ type: 'text', value: 'Hello' }] }
    ])
  })

  it('粗斜体 / 行内代码 / 链接', () => {
    const blocks = parseMarkdown('A **bold** and *em* and `code` and [x](https://a.com)')
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('paragraph')
    if (blocks[0]?.type !== 'paragraph') {
      return
    }
    const kinds = blocks[0].children.map(c => c.type)
    expect(kinds).toContain('strong')
    expect(kinds).toContain('em')
    expect(kinds).toContain('code')
    expect(kinds).toContain('link')
    const link = blocks[0].children.find(c => c.type === 'link')
    expect(link && link.type === 'link' ? link.href : null).toBe('https://a.com')
  })

  it('嵌套无序列表 + 有序起始编号', () => {
    const src = ['1. first', '2. second', '  - nested', '  - nested2'].join('\n')
    const blocks = parseMarkdown(src)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('ol')
    if (blocks[0]?.type !== 'ol') {
      return
    }
    expect(blocks[0].start).toBe(1)
    expect(blocks[0].items).toHaveLength(2)
    const nested = blocks[0].items[1]?.children.find(c => c.type === 'ul')
    expect(nested?.type).toBe('ul')
  })

  it('引用块', () => {
    const blocks = parseMarkdown('> hello **x**')
    expect(blocks[0]?.type).toBe('blockquote')
  })

  it('GFM 表格含对齐', () => {
    const src = ['| L | C | R |', '| :--- | :---: | ---: |', '| a | b | c |'].join('\n')
    const blocks = parseMarkdown(src)
    expect(blocks[0]?.type).toBe('table')
    if (blocks[0]?.type !== 'table') {
      return
    }
    expect(blocks[0].align).toEqual(['left', 'center', 'right'])
    expect(flattenBlockText(blocks)).toContain('a')
  })

  it('表格缺分隔行 → 按段落字面', () => {
    const src = ['| a | b |', '| 1 | 2 |'].join('\n')
    const blocks = parseMarkdown(src)
    expect(blocks.every(b => b.type === 'paragraph')).toBe(true)
    expect(flattenBlockText(blocks)).toContain('| a | b |')
  })

  it('围栏代码；围栏内 Markdown 字面不解析', () => {
    const src = ['```', '**not bold**', '# not heading', '```'].join('\n')
    const blocks = parseMarkdown(src)
    expect(blocks).toEqual([{ type: 'code', lang: '', value: '**not bold**\n# not heading' }])
  })

  it('未闭合围栏延至文末', () => {
    const src = ['```js', 'const a = 1', 'still code'].join('\n')
    const blocks = parseMarkdown(src)
    expect(blocks).toEqual([{ type: 'code', lang: 'js', value: 'const a = 1\nstill code' }])
  })

  it('分隔线', () => {
    expect(parseMarkdown('---')[0]?.type).toBe('hr')
    expect(parseMarkdown('***')[0]?.type).toBe('hr')
    expect(parseMarkdown('___')[0]?.type).toBe('hr')
  })

  it('安全：script / javascript: / img onerror / 图片语法不产生可执行节点', () => {
    const src = [
      '<script>alert(1)</script>',
      '[x](javascript:alert(1))',
      '<img src=x onerror=alert(1)>',
      '![alt text](https://evil.example/a.png)'
    ].join('\n\n')
    const blocks = parseMarkdown(src)
    const json = JSON.stringify(blocks)
    expect(json).not.toMatch(/"type":"html"/i)
    expect(json).toContain('<script>')
    const allInlines: MdInline[] = []
    const walk = (bs: readonly MdBlock[]) => {
      for (const b of bs) {
        if (b.type === 'paragraph' || b.type === 'heading') {
          allInlines.push(...b.children)
        } else if (b.type === 'blockquote') {
          walk(b.children)
        }
      }
    }
    walk(blocks)
    const links = allInlines.filter(n => n.type === 'link')
    expect(
      links.every(l => l.type === 'link' && !l.href.toLowerCase().startsWith('javascript:'))
    ).toBe(true)
    const chips = allInlines.filter(n => n.type === 'image_chip')
    expect(chips.length).toBeGreaterThanOrEqual(1)
    expect(chips.every(c => c.type === 'image_chip' && c.href?.startsWith('http'))).toBe(true)
  })

  it('反斜杠转义按字面', () => {
    const blocks = parseMarkdown('\\*not em\\*')
    expect(flattenBlockText(blocks)).toContain('*not em*')
  })

  it('裸 http URL 自动链接', () => {
    const blocks = parseMarkdown('see https://example.com/x end')
    const para = blocks[0]
    expect(para?.type).toBe('paragraph')
    if (para?.type !== 'paragraph') {
      return
    }
    const link = para.children.find(c => c.type === 'link')
    expect(link && link.type === 'link' ? link.href : null).toBe('https://example.com/x')
  })
})
