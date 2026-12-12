/**
 * 划词工具条显隐契约（防 CLS 定高打穿 .is-hidden）：
 * - `.is-hidden` 必须保持 `display: none !important` 语义
 * - 定高空态不得用 `.saved-echo.is-hidden { display: grid !important }` 覆盖
 * - 空态走 `.is-slot-empty`（visibility）
 * 红绿探针：违规 CSS 片段判红；合规片段判绿。
 */
import { describe, expect, it } from 'vitest'

import { SELECTION_TOOLBAR_COMPONENT_CSS } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'

/** 是否用定高样式打穿 .is-hidden 的 display:none 语义（违规）。 */
export function punchesHiddenVisibilitySemantics(css: string): boolean {
  return /\.saved-echo\.is-hidden\s*\{[\s\S]*?display\s*:\s*(?!none)[^;]*!important/s.test(css)
}

/** 是否具备合规空态定高写法。 */
export function hasSlotEmptyReserveHeight(css: string): boolean {
  const hasMinHeight = /\.saved-echo\s*\{[\s\S]*?min-height\s*:/s.test(css)
  const hasSlotEmpty = /\.saved-echo\.is-slot-empty\s*\{[\s\S]*?visibility\s*:\s*hidden/s.test(css)
  const hasGlobalHidden = /\.is-hidden\s*\{[\s\S]*?display\s*:\s*none\s*!important/s.test(css)
  return hasMinHeight && hasSlotEmpty && hasGlobalHidden
}

describe('划词工具条显隐契约', () => {
  it('生产 CSS：.is-hidden 仍为 display:none !important；定高不打穿', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.is-hidden\s*\{[\s\S]*?display:\s*none\s*!important/s
    )
    expect(punchesHiddenVisibilitySemantics(SELECTION_TOOLBAR_COMPONENT_CSS)).toBe(false)
    expect(hasSlotEmptyReserveHeight(SELECTION_TOOLBAR_COMPONENT_CSS)).toBe(true)
  })

  it('红探针：.saved-echo.is-hidden + display:grid !important 判违规', () => {
    const bad = `
.saved-echo { display: grid; min-height: 3em; }
.saved-echo.is-hidden {
  display: grid !important;
  visibility: hidden;
}
.is-hidden { display: none !important; }
`
    expect(punchesHiddenVisibilitySemantics(bad)).toBe(true)
    expect(hasSlotEmptyReserveHeight(bad)).toBe(false)
  })

  it('绿探针：is-slot-empty + 全局 is-hidden 合规', () => {
    const good = `
.saved-echo { display: grid; min-height: calc(3 * 1.35em); }
.saved-echo.is-slot-empty { visibility: hidden; pointer-events: none; }
.is-hidden { display: none !important; }
`
    expect(punchesHiddenVisibilitySemantics(good)).toBe(false)
    expect(hasSlotEmptyReserveHeight(good)).toBe(true)
  })
})
