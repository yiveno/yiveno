/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'

import { extractRichSelectionFromSelection } from '@/core/capture/extract-rich-selection'
import { extractMarkdownImages } from '@/core/excerpt-format/extract-markdown-images'
import { TEXT_EXCERPT_CONTEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'

describe('extractRichSelectionFromSelection', () => {
  it('选区含 figure 图时正文含媒体引用', () => {
    document.body.innerHTML = `
      <p>Lead</p>
      <figure>
        <img src="https://cdn.example.com/cat.png" alt="Cats" />
        <figcaption>Various types of cats</figcaption>
      </figure>
      <p>Tail</p>
    `
    const root = document.body
    const range = document.createRange()
    range.selectNodeContents(root)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)

    const extracted = extractRichSelectionFromSelection(selection, 'https://example.com/page')
    expect(extracted).not.toBeNull()
    expect(extractMarkdownImages(extracted!.selectedText)).toHaveLength(1)
    expect(extracted!.selectedText).toContain('Lead')
    expect(extracted!.selectedText).toContain('Tail')
  })

  it('无选区返回 null', () => {
    window.getSelection()?.removeAllRanges()
    expect(
      extractRichSelectionFromSelection(window.getSelection(), 'https://example.com/')
    ).toBeNull()
  })

  it('短句单节点：contextBefore/After 不回归', () => {
    document.body.innerHTML = `<p>This is the exact highlighted passage inside the page.</p>`
    const targetNode = document.querySelector('p')!.firstChild!
    const range = document.createRange()
    range.setStart(targetNode, 8)
    range.setEnd(targetNode, 37) // "the exact highlighted passage"

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    const extracted = extractRichSelectionFromSelection(selection, 'https://example.com/article')
    expect(extracted).not.toBeNull()
    expect(extracted!.selectedText).toContain('the exact highlighted passage')
    expect(extracted!.contextBefore).toBe('This is')
    expect(extracted!.contextAfter).toBe('inside the page.')
  })

  it('长段落跨多节点：Range 边界仍产出 contextBefore/After', () => {
    // 长前缀/后缀拆进多个 inline 节点；选区落在中间 <em>，禁止依赖整串 indexOf
    const beforeParts = [
      'Alpha prefix block one with enough characters. ',
      'Beta prefix block two continues the long lead-in. ',
      'Gamma prefix block three reaches the selection. '
    ]
    const afterParts = [
      ' Delta suffix block one trails the selection. ',
      'Epsilon suffix block two keeps going further. ',
      'Zeta suffix block three finishes the paragraph.'
    ]
    document.body.innerHTML = `
      <p>
        <span>${beforeParts[0]}</span><span>${beforeParts[1]}</span><span>${beforeParts[2]}</span>
        <em>TARGET_CROSS_NODE</em>
        <span>${afterParts[0]}</span><span>${afterParts[1]}</span><span>${afterParts[2]}</span>
      </p>
    `
    const emText = document.querySelector('em')!.firstChild!
    const range = document.createRange()
    range.setStart(emText, 0)
    range.setEnd(emText, emText.textContent!.length)

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    const extracted = extractRichSelectionFromSelection(selection, 'https://example.com/long')
    expect(extracted).not.toBeNull()
    expect(extracted!.selectedText).toContain('TARGET_CROSS_NODE')
    expect(extracted!.contextBefore).toBeTruthy()
    expect(extracted!.contextAfter).toBeTruthy()
    expect(extracted!.contextBefore!.length).toBeGreaterThan(0)
    expect(extracted!.contextAfter!.length).toBeGreaterThan(0)
    expect(extracted!.contextBefore!.length).toBeLessThanOrEqual(TEXT_EXCERPT_CONTEXT_MAX_LENGTH)
    expect(extracted!.contextAfter!.length).toBeLessThanOrEqual(TEXT_EXCERPT_CONTEXT_MAX_LENGTH)
    // 紧邻选区：before 末尾、after 开头应对上相邻片段
    expect(
      extracted!.contextBefore!.endsWith('selection.') ||
        extracted!.contextBefore!.includes('Gamma')
    ).toBe(true)
    expect(
      extracted!.contextAfter!.includes('Delta') || extracted!.contextAfter!.startsWith('Delta')
    ).toBe(true)
  })

  it('空白差异：selection 字面与 textContent 不一致时仍能取上下文', () => {
    // 选区文本节点含 NBSP / 多空格；toString().trim() 与 ancestor.textContent 整串 indexOf 易失败
    document.body.innerHTML = `
      <p>
        <span>Lead context before.</span>
        <strong>selected\u00a0\u00a0phrase</strong>
        <span>Trail context after.</span>
      </p>
    `
    const strongText = document.querySelector('strong')!.firstChild as Text
    const range = document.createRange()
    range.setStart(strongText, 0)
    range.setEnd(strongText, strongText.data.length)

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    const extracted = extractRichSelectionFromSelection(selection, 'https://example.com/ws')
    expect(extracted).not.toBeNull()
    expect(extracted!.contextBefore).toBeTruthy()
    expect(extracted!.contextAfter).toBeTruthy()
    expect(extracted!.contextBefore).toContain('Lead context before.')
    expect(extracted!.contextAfter).toContain('Trail context after.')
  })
})
