/**
 * 深色覆盖完整性：主题敏感语义 token 必须在 dark.css 的 dark 生效选择器内被赋值。
 * 新增语义色 token 若无 dark 值 → 本测试失败。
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
  '--pro-gradient-soft',
  '--pro-on-soft',
  '--pro-avatar-ring',
  '--shadow-ink-sm',
  '--shadow-ink-md',
  '--shadow-lift-up',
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
  '--yiveno-primary-alpha-10'
] as const

function parseDarkOverrides(css: string): Set<string> {
  const attrMatch = css.match(/:root\[data-color-scheme=['"]dark['"]\]\s*\{([\s\S]*)\}\s*$/)
  const mediaMatch = css.match(
    /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{([\s\S]*)\}\s*$/
  )
  const body = attrMatch?.[1] ?? mediaMatch?.[1] ?? css
  const found = new Set<string>()
  for (const m of body.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) {
    found.add(m[1]!)
  }
  return found
}

describe('dark.css 主题敏感 token 覆盖', () => {
  it('枚举门清单中每个 token 在 data-color-scheme=dark 选择器内均有赋值', () => {
    const darkCss = readFileSync(resolve(root, 'packages/design-tokens/css/dark.css'), 'utf8')
    expect(darkCss).toMatch(/data-color-scheme\s*=\s*['"]dark['"]/)
    const covered = parseDarkOverrides(darkCss)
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
