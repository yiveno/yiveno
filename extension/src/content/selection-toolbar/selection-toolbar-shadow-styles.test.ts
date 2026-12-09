import { describe, expect, it } from 'vitest'

import {
  getSelectionToolbarShadowStyles,
  scopeDesignTokensToShadowHost,
  SELECTION_TOOLBAR_COMPONENT_CSS
} from '@/content/selection-toolbar/selection-toolbar-shadow-styles'
import { ECHO_SLOT_MIN_HEIGHT_PX } from '@/core/recall/capture-echo-ui'

describe('selection-toolbar-shadow-styles', () => {
  it('组件样式不含硬编码 hex（走 design token var）', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/rgb\(/i)
  })

  it('组件样式引用品牌 role token', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--accent)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--surface-accent-soft)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--shadow-ink-sm)')
  })

  it('scopeDesignTokensToShadowHost 将 :root 换成 :host', () => {
    const scoped = scopeDesignTokensToShadowHost(':root { --accent: red; }')
    expect(scoped).toContain(':host {')
    expect(scoped).not.toContain(':root {')
  })

  it('getSelectionToolbarShadowStyles 拼接 token、dark、accent 覆盖与组件规则', () => {
    const styles = getSelectionToolbarShadowStyles()
    expect(styles).toContain('.toolbar {')
    expect(styles).toContain('var(--accent)')
    expect(styles).toMatch(/data-color-scheme\s*=\s*['"]dark['"]/)
    expect(styles).toMatch(/data-accent\s*=\s*['"]blue['"]/)
    expect(styles).toContain('color-scheme: light')
    expect(styles).toContain('color-scheme: dark')
    expect(styles).toMatch(/:host\s*\{[^}]*all:\s*initial/s)
  })

  it('附注按钮样式存在且只用 var()，无硬编码 hex', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.note-actions')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.note-action-button--primary')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--on-accent)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('var(--accent)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
  })

  it('浮层按钮有 :focus-visible 焦点环；回响槽预留高度；回响钮 ≥24px', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(/\.action-button:focus-visible/)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('outline: 2px solid var(--focus-ring)')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain('.saved-echo-slot')
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toContain(`min-height: ${ECHO_SLOT_MIN_HEIGHT_PX}px`)
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.saved-echo-open\s*\{[^}]*min-height:\s*24px/s
    )
  })
})
