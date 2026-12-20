/**
 * Accent 覆盖完整性：非默认预设 × 浅/深 必须写齐强调三元；Sage 不得另写覆盖块。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  ACCENT_PREFERENCES,
  ACCENT_TOKEN_VALUES,
  type AccentPreference
} from '@/core/settings/accent-preference'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const REQUIRED_ACCENT_TOKENS = ['--accent', '--accent-hover', '--on-accent'] as const

function parseBlockBody(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm')
  const m = css.match(re)
  return m?.[1] ?? null
}

function tokensInBlock(body: string): Set<string> {
  const found = new Set<string>()
  for (const m of body.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) {
    found.add(m[1]!)
  }
  return found
}

describe('accent.css 覆盖完整性', () => {
  const accentCss = readFileSync(resolve(root, 'packages/design-tokens/css/accent.css'), 'utf8')

  it('Sage 不写选择器（默认吃 brand/dark）', () => {
    expect(accentCss).not.toMatch(/data-accent\s*=\s*['"]sage['"]/)
  })

  it('七个非默认预设 × 浅/深 各有选择器且三元齐全', () => {
    const nonDefault = ACCENT_PREFERENCES.filter(id => id !== 'sage')
    for (const id of nonDefault) {
      const lightSel = `:root[data-accent='${id}']`
      const darkSel = `:root[data-color-scheme='dark'][data-accent='${id}']`
      const lightBody = parseBlockBody(accentCss, lightSel)
      const darkBody = parseBlockBody(accentCss, darkSel)
      expect(lightBody, `缺浅色块 ${lightSel}`).not.toBeNull()
      expect(darkBody, `缺深色块 ${darkSel}`).not.toBeNull()
      for (const token of REQUIRED_ACCENT_TOKENS) {
        expect(tokensInBlock(lightBody!), `浅色 ${id} 缺 ${token}`).toContain(token)
        expect(tokensInBlock(darkBody!), `深色 ${id} 缺 ${token}`).toContain(token)
      }
    }
  })

  it('accent.css 色值与 ACCENT_TOKEN_VALUES 对齐', () => {
    const nonDefault = ACCENT_PREFERENCES.filter(id => id !== 'sage') as AccentPreference[]
    for (const id of nonDefault) {
      for (const scheme of ['light', 'dark'] as const) {
        const sel =
          scheme === 'light'
            ? `:root[data-accent='${id}']`
            : `:root[data-color-scheme='dark'][data-accent='${id}']`
        const body = parseBlockBody(accentCss, sel)!
        const expected = ACCENT_TOKEN_VALUES[id][scheme]
        expect(body).toContain(`--accent: ${expected.accent}`)
        expect(body).toContain(`--accent-hover: ${expected.accentHover}`)
        expect(body).toContain(`--on-accent: ${expected.onAccent}`)
      }
    }
  })

  it('accent.css 不出现在 website 源码引用中', () => {
    const brand = readFileSync(resolve(root, 'packages/design-tokens/css/brand.css'), 'utf8')
    expect(brand).not.toMatch(/accent\.css/)
    expect(brand).not.toMatch(/data-accent/)
  })

  it('深色 Pro 炫彩渐变钉死提亮 hex，不跟 var(--accent)', () => {
    const darkCss = readFileSync(resolve(root, 'packages/design-tokens/css/dark.css'), 'utf8')
    expect(darkCss).toMatch(/--pro-gradient:\s*linear-gradient\(120deg,\s*#14a39a/)
    expect(darkCss).not.toMatch(/--pro-gradient:\s*linear-gradient\([^)]*var\(--accent\)/)
  })
})
