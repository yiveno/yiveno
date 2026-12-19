/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'

import { extractRichSelectionFromSelection } from '@/core/capture/extract-rich-selection'
import { extractMarkdownImages } from '@/core/excerpt-format/extract-markdown-images'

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
})
