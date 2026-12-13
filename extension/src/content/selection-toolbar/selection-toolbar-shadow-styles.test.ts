import { describe, expect, it } from 'vitest'

import {
  getSelectionToolbarShadowStyles,
  scopeDesignTokensToShadowHost,
  SELECTION_TOOLBAR_CHROME_CSS,
  SELECTION_TOOLBAR_COMPONENT_CSS
} from '@/content/selection-toolbar/selection-toolbar-shadow-styles'

describe('selection-toolbar-shadow-styles', () => {
  it('组件样式不含硬编码 hex（走 design token var）', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/rgb\(/i)
    expect(SELECTION_TOOLBAR_CHROME_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(SELECTION_TOOLBAR_CHROME_CSS).not.toMatch(/rgb\(/i)
  })

  it('chrome + 组件样式引用品牌 role token', () => {
    expect(SELECTION_TOOLBAR_CHROME_CSS).toContain('var(--surface-accent-soft)')
    expect(SELECTION_TOOLBAR_CHROME_CSS).toContain('var(--shadow-ink-sm)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--accent)')
  })

  it('scopeDesignTokensToShadowHost：裸 :root → :host', () => {
    const scoped = scopeDesignTokensToShadowHost(':root { --accent: red; }')
    expect(scoped).toContain(':host {')
    expect(scoped).not.toContain(':root')
  })

  it('scopeDesignTokensToShadowHost：属性选择器用 :host() 函数形式', () => {
    const dark = scopeDesignTokensToShadowHost(
      ":root[data-color-scheme='dark'] { --accent: #8fad9c; }"
    )
    expect(dark).toContain(":host([data-color-scheme='dark'])")
    expect(dark).not.toContain(':root')
    expect(dark).not.toMatch(/:host\[/)

    const accent = scopeDesignTokensToShadowHost(":root[data-accent='blue'] { --accent: #455a6e; }")
    expect(accent).toContain(":host([data-accent='blue'])")
    expect(accent).not.toContain(':root')

    const both = scopeDesignTokensToShadowHost(
      ":root[data-color-scheme='dark'][data-accent='blue'] { --accent: #8aa3b8; }"
    )
    expect(both).toContain(":host([data-color-scheme='dark'][data-accent='blue'])")
    expect(both).not.toContain(':root')
  })

  it('getSelectionToolbarShadowStyles 拼接 token、dark、accent 覆盖与组件规则', () => {
    const styles = getSelectionToolbarShadowStyles()
    expect(styles).toContain('.toolbar {')
    expect(styles).toContain('var(--accent)')
    expect(styles).toMatch(/:host\(\[data-color-scheme\s*=\s*['"]dark['"]/)
    expect(styles).toMatch(/:host\(\[data-accent\s*=\s*['"]blue['"]/)
    expect(styles).toContain('color-scheme: light')
    expect(styles).toContain('color-scheme: dark')
    expect(styles).toMatch(/:host\s*\{[^}]*all:\s*initial/s)
    // 旧字符串包含断言（:host[ 非函数）不得出现
    expect(styles).not.toMatch(/:host\[/)
    expect(styles).not.toContain(':root[')
  })

  it('附注按钮样式存在且只用 var()，无硬编码 hex', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.note-actions')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.note-action-button--primary')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--on-accent)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--accent)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
  })

  it('浮层按钮有 :focus-visible 焦点环；无预览；回响定高槽 + thumb aspect；回响钮 ≥24px', () => {
    // action-button 焦点环在共享 chrome；其它控件仍在组件 CSS
    expect(SELECTION_TOOLBAR_CHROME_CSS).toMatch(/\.action-button:focus-visible/)
    expect(SELECTION_TOOLBAR_CHROME_CSS).toContain('outline: 2px solid var(--focus-ring)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('outline: 2px solid var(--focus-ring)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toContain('.saved-preview')
    // DEF-26：saved-echo 无恒在 min-height；空态 display:none；thumb aspect 盒保留
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/\.saved-echo\s*\{[^}]*min-height\s*:/s)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.saved-echo\.is-slot-empty\s*\{[\s\S]*?display:\s*none/s
    )
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(
      /\.saved-echo\.is-slot-empty\s*\{[\s\S]*?visibility:\s*hidden/s
    )
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(
      /\.saved-echo\.is-hidden\s*\{[\s\S]*?display:\s*grid\s*!important/s
    )
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.saved-region-thumb-slot')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.region-confirm-thumb-slot')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.saved-region-thumb-slot\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/
    )
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.saved-echo-open\s*\{[^}]*min-height:\s*24px/s
    )
    // AUD-18：撤销钮触控目标 ≥28px
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.saved-undo-button\s*\{[^}]*min-height:\s*28px/s
    )
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.saved-undo-button\s*\{[^}]*min-width:\s*28px/s
    )
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toContain('.saved-hint')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toContain('.saved-recall-button')
  })
})
