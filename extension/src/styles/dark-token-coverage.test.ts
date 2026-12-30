/**
 * 深色覆盖完整性：主题敏感语义 token 必须在 dark.css 内被赋值
 *（light-dark() 合并色 或 data-color-scheme=dark 非色覆盖）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** 主题敏感语义 token（颜色 / 阴影 / 遮罩）；与本批枚举门清单对齐。 */
export const THEME_SENSITIVE_TOKENS = [
  '--surface',
  '--surface-2',
  '--surface-ink',
  '--surface-raised',
  '--surface-card',
  '--surface-white',
  '--surface-chrome',
  '--surface-accent-soft',
  '--on-surface',
  '--on-surface-muted',
  '--on-ink',
  '--on-ink-muted',
  '--on-inverse',
  '--border',
  '--border-strong',
  '--border-control',
  '--accent',
  '--accent-hover',
  '--on-accent',
  '--danger',
  '--on-danger',
  '--focus-ring',
  '--danger-ring',
  '--voice-meter-bar',
  '--pro-gradient',
  '--pro-on-soft',
  '--pro-avatar-ring',
  '--shadow-ink-sm',
  '--shadow-ink-md',
  '--shadow-popover-sm',
  '--shadow-card-xs',
  '--shadow-card-xs-soft',
  '--shadow-card-sm',
  '--shadow-menu',
  '--overlay-scrim',
  '--surface-inverse',
  '--on-surface-inverse',
  '--border-on-inverse',
  '--yiveno-semantic-info',
  '--yiveno-semantic-success',
  '--yiveno-semantic-warning',
  '--yiveno-semantic-error',
  '--yiveno-primary-alpha-10',
  '--asset-highlight',
  '--asset-highlight-hover',
  '--asset-highlight-on',
  '--asset-highlight-bg',
  '--asset-highlight-bg-hover',
  '--asset-highlight-border',
  '--asset-highlight-border-hover',
  '--asset-highlight-rail',
  '--asset-highlight-note-bg',
  '--asset-highlight-note-border',
  '--asset-highlight-note-text',
  '--asset-highlight-meta-muted',
  '--asset-highlight-action-tray-bg',
  '--asset-highlight-selected-bg',
  '--asset-highlight-selected-border',
  '--asset-highlight-selected-note-bg',
  '--asset-highlight-selected-note-border',
  '--asset-highlight-control-border',
  '--asset-highlight-hit-bg',
  '--asset-highlight-hit-fg',
  '--asset-bookmark',
  '--asset-bookmark-hover',
  '--asset-bookmark-on',
  '--asset-bookmark-bg',
  '--asset-bookmark-bg-hover',
  '--asset-bookmark-border',
  '--asset-bookmark-border-hover',
  '--asset-bookmark-preview-bg',
  '--asset-bookmark-note-bg',
  '--asset-bookmark-note-border',
  '--asset-bookmark-note-text',
  '--asset-bookmark-meta-muted',
  '--asset-bookmark-action-tray-bg',
  '--asset-bookmark-selected-bg',
  '--asset-bookmark-selected-border',
  '--asset-bookmark-control-border',
  '--asset-bookmark-hit-bg',
  '--asset-bookmark-hit-fg'
] as const

/** 任意选择器内出现 `--token:` 即视为已覆盖。 */
function parseAssignedTokens(css: string): Set<string> {
  const found = new Set<string>()
  for (const m of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) {
    found.add(m[1]!)
  }
  return found
}

describe('dark.css 主题敏感 token 覆盖', () => {
  it('枚举门清单中每个 token 均在 dark.css 内有赋值（light-dark 或 dark 覆盖）', () => {
    const darkCss = readFileSync(resolve(root, 'packages/design-tokens/css/dark.css'), 'utf8')
    expect(darkCss).toMatch(/light-dark\s*\(/)
    expect(darkCss).toMatch(/data-color-scheme\s*=\s*['"]dark['"]/)
    const covered = parseAssignedTokens(darkCss)
    const missing = THEME_SENSITIVE_TOKENS.filter(t => !covered.has(t))
    expect(missing, `缺少 dark 覆盖: ${missing.join(', ')}`).toEqual([])
  })

  it('dark.css 不出现在 website 源码引用中', () => {
    // 防官网误接：website 不得 import dark.css / prefers-color-scheme 块污染 brand
    const brand = readFileSync(resolve(root, 'packages/design-tokens/css/brand.css'), 'utf8')
    expect(brand).not.toMatch(/prefers-color-scheme/)
    expect(brand).not.toMatch(/dark\.css/)
    expect(brand).not.toMatch(/data-color-scheme/)
  })
})
