/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'

import { extractRichSelectionFromSelection } from '@/core/capture/extract-rich-selection'
import {
  HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS,
  HIGHLIGHT_ANCHOR_NORM_VERSION,
  buildNodeXPath,
  extractHighlightAnchorFromRange,
  normalizeAnchorTextV1,
  sanitizeHighlightAnchor
} from '@/core/capture/highlight-anchor'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { MemoryItemSchema } from '@/core/memory/memory-item'
import { HighlightAnchorSchema, TextExcerptPayloadSchema } from '@/core/memory/payload'
import { buildDetailExport, parseDetailExport } from '@/core/recall/detail-export'
import { extractSelectionContextOnPage } from '@/infrastructure/browser/selection-context-page'

describe('highlight-anchor (capture-side in-situ anchor)', () => {
  it('提取完整三件套 + normVersion=1，且不包含 textFragment', () => {
    document.body.innerHTML = `
      <main>
        <p id="p1">Alpha beta gamma delta.</p>
        <p id="p2">Before target phrase and <em>important insight</em> after target phrase.</p>
        <p id="p3">Omega tail paragraph.</p>
      </main>
    `
    const emText = document.querySelector('#p2 em')!.firstChild!
    const range = document.createRange()
    range.setStart(emText, 0)
    range.setEnd(emText, emText.textContent!.length)

    const anchor = extractHighlightAnchorFromRange(range)
    expect(anchor).toBeDefined()
    expect(anchor!.normVersion).toBe(HIGHLIGHT_ANCHOR_NORM_VERSION)
    expect(anchor!.quote.exact).toBe('important insight')
    expect(anchor!.quote.prefix.endsWith('Before target phrase and ')).toBe(true)
    expect(anchor!.quote.suffix.startsWith(' after target phrase.')).toBe(true)
    expect(anchor!.quote.prefix.length).toBeLessThanOrEqual(HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)
    expect(anchor!.quote.suffix.length).toBeLessThanOrEqual(HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)

    expect(anchor!.position.start).toBeGreaterThan(0)
    expect(anchor!.position.end - anchor!.position.start).toBe('important insight'.length)

    expect(anchor!.xpath.startContainer).toContain('/html[1]/body[1]/main[1]/p[2]/em[1]/text()[1]')
    expect(anchor!.xpath.startOffset).toBe(0)
    expect(anchor!.xpath.endContainer).toBe(anchor!.xpath.startContainer)
    expect(anchor!.xpath.endOffset).toBe('important insight'.length)

    expect('textFragment' in (anchor as unknown as Record<string, unknown>)).toBe(false)
    expect(HighlightAnchorSchema.safeParse(anchor).success).toBe(true)
  })

  it('prefix 与 suffix 严格封顶 64 字符（prefix 取紧邻末尾、suffix 取紧邻开头）', () => {
    const longBefore = 'A'.repeat(120) + 'NEAR_BEFORE_'
    const target = 'CORE_HIGHLIGHT'
    const longAfter = '_NEAR_AFTER' + 'Z'.repeat(120)
    document.body.innerHTML = `<article><p>${longBefore}${target}${longAfter}</p></article>`

    const textNode = document.querySelector('article p')!.firstChild!
    const startIdx = longBefore.length
    const range = document.createRange()
    range.setStart(textNode, startIdx)
    range.setEnd(textNode, startIdx + target.length)

    const anchor = extractHighlightAnchorFromRange(range)
    expect(anchor).toBeDefined()
    expect(anchor!.quote.exact).toBe(target)
    expect(anchor!.quote.prefix).toHaveLength(HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)
    expect(anchor!.quote.suffix).toHaveLength(HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)
    expect(anchor!.quote.prefix.endsWith('NEAR_BEFORE_')).toBe(true)
    expect(anchor!.quote.suffix.startsWith('_NEAR_AFTER')).toBe(true)
    expect(anchor!.position.start).toBe(longBefore.length)
    expect(anchor!.position.end).toBe(longBefore.length + target.length)
  })

  it('跨节点选区 + script/style 跳过 + 空白折叠与 NFKC 规范化保持全局偏移一致', () => {
    document.body.innerHTML = `
      <style>.hidden { display: none; }</style>
      <script>const ignored = "should not appear";</script>
      <div>
        <p>First   line\n\twith   spaces</p>
        <p>Second <strong>ﬁeld</strong>\u00a0value here</p>
      </div>
    `
    const p1Text = document.querySelectorAll('p')[0]!.firstChild!
    const p2TextAfter = document.querySelectorAll('p')[1]!.lastChild!
    const range = document.createRange()
    range.setStart(p1Text, 0)
    range.setEnd(p2TextAfter, 6) // "\u00a0value"

    const anchor = extractHighlightAnchorFromRange(range)
    expect(anchor).toBeDefined()
    expect(anchor!.quote.exact).toBe('First line with spaces Second field value')
    expect(anchor!.quote.exact).not.toContain('ignored')
    expect(anchor!.quote.exact).not.toContain('hidden')
    expect(anchor!.position.start).toBe(0)
    expect(anchor!.position.end).toBe(anchor!.quote.exact.length)
    expect(anchor!.xpath.startContainer).not.toBe(anchor!.xpath.endContainer)
    expect(normalizeAnchorTextV1('  ﬁeld\u00a0\t\nvalue  ')).toBe('field value')
  })

  it('extractRichSelectionFromSelection 与自包含 extractSelectionContextOnPage 均产出一致锚点', () => {
    document.body.innerHTML = `
      <section>
        <p>Lead context before the selected sentence.</p>
        <p>This is the exact highlighted passage inside the page.</p>
        <p>Trailing context after the selected sentence.</p>
      </section>
    `
    const targetNode = document.querySelectorAll('p')[1]!.firstChild!
    const range = document.createRange()
    range.setStart(targetNode, 8)
    range.setEnd(targetNode, 37) // "the exact highlighted passage"

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    const rich = extractRichSelectionFromSelection(selection, 'https://example.com/article')
    const fallback = extractSelectionContextOnPage()

    expect(rich?.anchor).toBeDefined()
    expect(fallback?.anchor).toBeDefined()
    expect(rich!.anchor).toEqual(fallback!.anchor)
    // 历史字段：按 Range 边界前后遍历文本节点（可跨出原 commonAncestor 文本节点）
    expect(rich!.contextBefore).toBeTruthy()
    expect(rich!.contextAfter).toBeTruthy()
    expect(rich!.contextBefore).toContain('This is')
    expect(rich!.contextAfter).toContain('inside the page.')
    expect(rich!.contextBefore!.length).toBeLessThanOrEqual(80)
    expect(rich!.contextAfter!.length).toBeLessThanOrEqual(80)
    expect(rich!.anchor!.quote.prefix).toContain('Lead context')
  })

  it('sanitizeHighlightAnchor 强制截断超长 prefix/suffix 并剥离非法 textFragment', () => {
    const sanitized = sanitizeHighlightAnchor({
      normVersion: 1,
      quote: {
        exact: 'hello',
        prefix: 'P'.repeat(100) + 'TAIL',
        suffix: 'HEAD' + 'S'.repeat(100)
      },
      position: { start: 10, end: 15 },
      xpath: {
        startContainer: '/html[1]/body[1]/p[1]/text()[1]',
        startOffset: 0,
        endContainer: '/html[1]/body[1]/p[1]/text()[1]',
        endOffset: 5
      },
      textFragment: '#:~:text=hello'
    })
    expect(sanitized).toBeDefined()
    expect(sanitized!.quote.prefix).toHaveLength(64)
    expect(sanitized!.quote.prefix.endsWith('TAIL')).toBe(true)
    expect(sanitized!.quote.suffix).toHaveLength(64)
    expect(sanitized!.quote.suffix.startsWith('HEAD')).toBe(true)
    expect('textFragment' in (sanitized as unknown as Record<string, unknown>)).toBe(false)
  })

  it('Zod schema 拒绝超长 prefix/suffix 或倒置 position', () => {
    const badPrefix = TextExcerptPayloadSchema.safeParse({
      selectedText: 'hi',
      pageTitle: 't',
      anchor: {
        normVersion: 1,
        quote: { exact: 'hi', prefix: 'x'.repeat(65), suffix: '' },
        position: { start: 0, end: 2 },
        xpath: {
          startContainer: '/html[1]/body[1]/p[1]/text()[1]',
          startOffset: 0,
          endContainer: '/html[1]/body[1]/p[1]/text()[1]',
          endOffset: 2
        }
      }
    })
    expect(badPrefix.success).toBe(false)

    const badPos = HighlightAnchorSchema.safeParse({
      normVersion: 1,
      quote: { exact: 'hi', prefix: '', suffix: '' },
      position: { start: 10, end: 5 },
      xpath: {
        startContainer: '/html[1]/body[1]/p[1]/text()[1]',
        startOffset: 0,
        endContainer: '/html[1]/body[1]/p[1]/text()[1]',
        endOffset: 2
      }
    })
    expect(badPos.success).toBe(false)
  })

  it('存量无锚点摘录读取、校验与导出均合法不报错、不回填', () => {
    const legacy = createTextExcerptMemoryItem({
      ownerId: '11111111-1111-4111-8111-111111111111',
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: {
        selectedText: 'legacy highlight without anchor',
        sourceUrl: 'https://example.com/old',
        pageTitle: 'Old Page',
        contextBefore: 'before legacy',
        contextAfter: 'after legacy'
      },
      captureEntry: 'selection_toolbar'
    })
    expect(legacy.payload.anchor).toBeUndefined()
    expect(MemoryItemSchema.safeParse(legacy).success).toBe(true)

    const exported = buildDetailExport([legacy], '2026-08-03T00:00:00.000Z')
    const reparsed = parseDetailExport(exported)
    expect(reparsed.items[0]?.type).toBe('text_excerpt')
    if (reparsed.items[0]?.type === 'text_excerpt') {
      expect(reparsed.items[0].anchor).toBeUndefined()
    }
  })

  it('带锚点的新摘录经 DetailExport 导出保留完整锚点', () => {
    const anchor = {
      normVersion: 1,
      quote: { exact: 'anchored text', prefix: 'prev ', suffix: ' next' },
      position: { start: 5, end: 18 },
      xpath: {
        startContainer: '/html[1]/body[1]/p[1]/text()[1]',
        startOffset: 5,
        endContainer: '/html[1]/body[1]/p[1]/text()[1]',
        endOffset: 18
      }
    }
    const item = createTextExcerptMemoryItem({
      ownerId: '11111111-1111-4111-8111-111111111111',
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: {
        selectedText: 'anchored text',
        sourceUrl: 'https://example.com/new',
        pageTitle: 'New Page',
        anchor
      },
      captureEntry: 'selection_toolbar'
    })
    expect(item.payload.anchor).toEqual(anchor)

    const exported = buildDetailExport([item], '2026-08-03T00:00:00.000Z')
    const reparsed = parseDetailExport(exported)
    expect(reparsed.items[0]?.type).toBe('text_excerpt')
    if (reparsed.items[0]?.type === 'text_excerpt') {
      expect(reparsed.items[0].anchor).toEqual(anchor)
    }
  })

  it('游离节点 buildNodeXPath 返回 null', () => {
    const detached = document.createElement('p')
    expect(buildNodeXPath(detached)).toBeNull()
  })
})
