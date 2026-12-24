/**
 * 划词工具条显隐契约（DEF-26 · 注入面回响零占高）：
 * - `.is-hidden` 必须保持 `display: none !important` 语义
 * - 不得用 `.saved-echo.is-hidden { display: grid !important }` 打穿
 * - 无回响：`.is-slot-empty` → `display: none`（零占高）；禁止恒在 min-height / visibility 空行盒
 * 红绿探针：违规 CSS 片段判红；合规片段判绿。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { SELECTION_TOOLBAR_COMPONENT_CSS } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'

const dir = dirname(fileURLToPath(import.meta.url))
const mainSource = readdirSync(dir)
  .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map(f => readFileSync(join(dir, f), 'utf8'))
  .join('\n')

/** 是否用定高样式打穿 .is-hidden 的 display:none 语义（违规）。 */
export function punchesHiddenVisibilitySemantics(css: string): boolean {
  return /\.saved-echo\.is-hidden\s*\{[\s\S]*?display\s*:\s*(?!none)[^;]*!important/s.test(css)
}

/**
 * DEF-26：无回响零占高。
 * - `.saved-echo` 规则块无恒在 min-height
 * - `.is-slot-empty` 为 display:none（非 visibility:hidden 保几何）
 */
export function hasEchoEmptyZeroLayout(css: string): boolean {
  const echoBlock = css.match(/\.saved-echo\s*\{[^}]*\}/)?.[0] ?? ''
  const hasAlwaysMinHeight = /min-height\s*:/.test(echoBlock)
  const emptyBlock = css.match(/\.saved-echo\.is-slot-empty\s*\{[^}]*\}/)?.[0] ?? ''
  const emptyDisplayNone = /display\s*:\s*none/.test(emptyBlock)
  const emptyVisibilityHidden = /visibility\s*:\s*hidden/.test(emptyBlock)
  const hasGlobalHidden = /\.is-hidden\s*\{[\s\S]*?display\s*:\s*none\s*!important/s.test(css)
  return !hasAlwaysMinHeight && emptyDisplayNone && !emptyVisibilityHidden && hasGlobalHidden
}

/** 主路径是否用 is-slot-empty 做无回响条件态（挂载后零布局）。 */
export function hasEchoConditionalEmptyClass(source: string): boolean {
  return (
    source.includes("className = 'saved-echo is-slot-empty'") &&
    source.includes("classList.add('is-slot-empty')") &&
    source.includes("classList.remove('is-slot-empty')")
  )
}

describe('划词工具条显隐契约', () => {
  it('生产 CSS：无回响零占高；.is-hidden 仍为 display:none；不打穿', () => {
    expect(SELECTION_TOOLBAR_COMPONENT_CSS).toMatch(
      /\.is-hidden\s*\{[\s\S]*?display:\s*none\s*!important/s
    )
    expect(punchesHiddenVisibilitySemantics(SELECTION_TOOLBAR_COMPONENT_CSS)).toBe(false)
    expect(hasEchoEmptyZeroLayout(SELECTION_TOOLBAR_COMPONENT_CSS)).toBe(true)
    expect(hasEchoConditionalEmptyClass(mainSource)).toBe(true)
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
    expect(hasEchoEmptyZeroLayout(bad)).toBe(false)
  })

  it('红探针：恒在 min-height + visibility 空行盒判违规（DEF-26）', () => {
    const badReserve = `
.saved-echo { display: grid; min-height: calc(3 * 1.35em + 24px + var(--space-2xs)); }
.saved-echo.is-slot-empty { visibility: hidden; pointer-events: none; }
.is-hidden { display: none !important; }
`
    expect(punchesHiddenVisibilitySemantics(badReserve)).toBe(false)
    expect(hasEchoEmptyZeroLayout(badReserve)).toBe(false)
  })

  it('绿探针：is-slot-empty display:none + 无恒在 min-height 合规', () => {
    const good = `
.saved-echo { display: grid; gap: var(--space-2xs); }
.saved-echo.is-slot-empty { display: none; }
.is-hidden { display: none !important; }
`
    expect(punchesHiddenVisibilitySemantics(good)).toBe(false)
    expect(hasEchoEmptyZeroLayout(good)).toBe(true)
  })
})
