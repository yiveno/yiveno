/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'

import { extractSelectionContextOnPage } from '@/infrastructure/browser/selection-context-page'

describe('extractSelectionContextOnPage', () => {
  it('短句单节点：contextBefore/After 不回归', () => {
    document.body.innerHTML = `<p>This is the exact highlighted passage inside the page.</p>`
    const targetNode = document.querySelector('p')!.firstChild!
    const range = document.createRange()
    range.setStart(targetNode, 8)
    range.setEnd(targetNode, 37) // "the exact highlighted passage"

    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    const extracted = extractSelectionContextOnPage()
    expect(extracted).not.toBeNull()
    expect(extracted!.selectedText).toContain('the exact highlighted passage')
    expect(extracted!.contextBefore).toBe('This is')
    expect(extracted!.contextAfter).toBe('inside the page.')
    expect(extracted!.anchor).toBeDefined()
  })

  it('长段落跨多节点：规范化 Range 切片仍产出 contextBefore/After', () => {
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

    const extracted = extractSelectionContextOnPage()
    expect(extracted).not.toBeNull()
    expect(extracted!.selectedText).toContain('TARGET_CROSS_NODE')
    expect(extracted!.contextBefore).toBeTruthy()
    expect(extracted!.contextAfter).toBeTruthy()
    expect(extracted!.contextBefore!.length).toBeLessThanOrEqual(80)
    expect(extracted!.contextAfter!.length).toBeLessThanOrEqual(80)
    expect(extracted!.contextBefore).toContain('Gamma')
    expect(extracted!.contextAfter).toContain('Delta')
    expect(extracted!.anchor?.quote.exact).toBe('TARGET_CROSS_NODE')
  })

  it('空白差异：NBSP 折叠后仍能取上下文（不依赖 indexOf selectedText）', () => {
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

    const extracted = extractSelectionContextOnPage()
    expect(extracted).not.toBeNull()
    expect(extracted!.contextBefore).toContain('Lead context before.')
    expect(extracted!.contextAfter).toContain('Trail context after.')
    // 规范化：连续 NBSP 折叠为单空格
    expect(extracted!.anchor?.quote.exact).toBe('selected phrase')
  })
})
