/**
 * list-selection 共享契约：token 存在、关键选择器、短条几何不变量。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const cssPath = resolve(import.meta.dirname, 'list-selection.css')

describe('list-selection 共享契约', () => {
  const css = readFileSync(cssPath, 'utf8')

  it('关键 token 存在于 :root', () => {
    expect(css).toMatch(/--list-selection-accent-width:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-accent-inset-inline:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-accent-height-ratio:\s*0\.6/)
    expect(css).toMatch(/--list-selection-fill:\s*color-mix/)
    expect(css).toMatch(/--list-selection-row-min-height:\s*36px/)
    expect(css).toMatch(/--list-selection-row-pad-block:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-row-pad-inline:\s*var\(--space-sm\)/)
    expect(css).toMatch(/--list-selection-accent-to-icon-gap:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-indicator-radius:\s*var\(--radius-sm\)/)
    expect(css).toMatch(/--list-selection-anchor-name:\s*--list-selection-tab-anchor/)
  })

  it('关键选择器：指示层 / 选中锚 / 焦点合 / icon 光学', () => {
    expect(css).toMatch(/\.list-selection-indicator\s*\{/)
    expect(css).toMatch(/\.list-selection-indicator::before\s*\{/)
    expect(css).toMatch(/\.list-selection-item--selected\s*\{/)
    expect(css).toMatch(/anchor-name:\s*var\(--list-selection-anchor-name\)/)
    expect(css).toMatch(/position-anchor:\s*var\(--list-selection-anchor-name\)/)
    expect(css).toMatch(/\.list-selection-item:focus-visible/)
    expect(css).toMatch(/\.list-selection-item__icon\s*\{/)
    expect(css).toMatch(/translate:\s*0\s+-1px/)
  })

  it('短条几何不变量：inset + width + gap ≤ pad-inline（注释契约 + token 同阶）', () => {
    // 4+4+4 = 12 = --space-sm；三档均绑 --space-2xs / pad 绑 --space-sm
    expect(css).toMatch(/accent-inset \+ accent-width \+ accent-to-icon-gap ≤ pad-inline/)
    expect(css).toMatch(/--list-selection-accent-inset-inline:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-accent-width:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-accent-to-icon-gap:\s*var\(--space-2xs\)/)
    expect(css).toMatch(/--list-selection-row-pad-inline:\s*var\(--space-sm\)/)
    // 短条相对指示层居中：top = (1-ratio)*50%；高 = ratio*100%
    expect(css).toMatch(
      /top:\s*calc\(\(1\s*-\s*var\(--list-selection-accent-height-ratio\)\)\s*\*\s*50%\)/
    )
    expect(css).toMatch(/height:\s*calc\(var\(--list-selection-accent-height-ratio\)\s*\*\s*100%\)/)
    expect(css).toMatch(/border-radius:\s*var\(--radius-full\)/)
  })

  it('禁 JS 量测 / 旧 accent-pill 类名', () => {
    expect(css).not.toMatch(/list-selection-accent-pill/)
    expect(css).not.toMatch(/getBoundingClientRect/)
    expect(css).not.toMatch(/ResizeObserver/)
  })
})
