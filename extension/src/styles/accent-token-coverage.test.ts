/**
 * Accent 覆盖完整性：非默认预设须 light-dark 双档三元；Sage 不得另写覆盖块。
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

const REQUIRED_ACCENT_TOKENS = [
  '--accent',
  '--accent-hover',
  '--on-accent',
  '--surface',
  '--surface-card',
  '--border'
] as const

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

function lightDarkPair(body: string, token: string): { light: string; dark: string } | null {
  const re = new RegExp(
    `${token.replace(/-/g, '\\-')}\\s*:\\s*light-dark\\(\\s*(#[0-9a-fA-F]{6})\\s*,\\s*(#[0-9a-fA-F]{6})\\s*\\)`,
    'i'
  )
  const m = body.match(re)
  if (!m) {
    return null
  }
  return { light: m[1]!.toLowerCase(), dark: m[2]!.toLowerCase() }
}

describe('accent.css 覆盖完整性', () => {
  const accentCss = readFileSync(resolve(root, 'packages/design-tokens/css/accent.css'), 'utf8')

  it('Sage 不写选择器（默认吃 dark.css light-dark）', () => {
    expect(accentCss).not.toMatch(/data-accent\s*=\s*['"]sage['"]/)
  })

  it('七个非默认预设各一块选择器；强调三元+表面三档齐全且为 light-dark 双档', () => {
    const nonDefault = ACCENT_PREFERENCES.filter(id => id !== 'sage')
    for (const id of nonDefault) {
      const sel = `:root[data-accent='${id}']`
      const body = parseBlockBody(accentCss, sel)
      expect(body, `缺块 ${sel}`).not.toBeNull()
      expect(accentCss).not.toMatch(
        new RegExp(`data-color-scheme\\s*=\\s*['"]dark['"][^\\]]*data-accent\\s*=\\s*['"]${id}['"]`)
      )
      for (const token of REQUIRED_ACCENT_TOKENS) {
        expect(tokensInBlock(body!), `${id} 缺 ${token}`).toContain(token)
        const pair = lightDarkPair(body!, token)
        expect(pair, `${id} ${token} 须 light-dark(浅, 深)`).not.toBeNull()
      }
      expect(body!).toMatch(/--surface-white:\s*var\(--surface-card\)/)
    }
  })

  it('accent.css light-dark 双档与 ACCENT_TOKEN_VALUES 对齐（强调+表面）', () => {
    const nonDefault = ACCENT_PREFERENCES.filter(id => id !== 'sage') as AccentPreference[]
    const tokenMap = {
      '--accent': 'accent',
      '--accent-hover': 'accentHover',
      '--on-accent': 'onAccent',
      '--surface': 'surface',
      '--surface-card': 'surfaceCard',
      '--border': 'border'
    } as const
    for (const id of nonDefault) {
      const body = parseBlockBody(accentCss, `:root[data-accent='${id}']`)!
      for (const [cssToken, key] of Object.entries(tokenMap)) {
        const pair = lightDarkPair(body, cssToken)!
        const expected = ACCENT_TOKEN_VALUES[id]
        expect(pair.light).toBe(expected.light[key].toLowerCase())
        expect(pair.dark).toBe(expected.dark[key].toLowerCase())
      }
    }
  })

  it('dark.css 表面字面保持 sage 锚点（脚本不得改写表面段）', () => {
    const darkCss = readFileSync(resolve(root, 'packages/design-tokens/css/dark.css'), 'utf8')
    expect(darkCss).toMatch(/--surface:\s*light-dark\(\s*#f0f3ee\s*,\s*#1c2420\s*\)/)
    expect(darkCss).toMatch(/--surface-card:\s*light-dark\(\s*#ffffff\s*,\s*#222b26\s*\)/)
    expect(darkCss).toMatch(/--border:\s*light-dark\(\s*#ced8cb\s*,\s*#3d4a42\s*\)/)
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
