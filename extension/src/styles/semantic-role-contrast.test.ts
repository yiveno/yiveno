/**
 * 语义角色对比度：success / border-control 相对四档表面 ≥ 3.0:1。
 * 色值从 brand / dark / semantic-colors 实读，禁止硬编码副本。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const SURFACE_TOKENS = [
  '--surface',
  '--surface-raised',
  '--surface-card',
  '--surface-chrome'
] as const

const ROLE_TOKENS = ['--yiveno-semantic-success', '--border-control'] as const

function lin(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const r = Number.parseInt(h.slice(0, 2), 16)
  const g = Number.parseInt(h.slice(2, 4), 16)
  const b = Number.parseInt(h.slice(4, 6), 16)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string): number {
  const L1 = luminance(a)
  const L2 = luminance(b)
  const hi = Math.max(L1, L2)
  const lo = Math.min(L1, L2)
  return (hi + 0.05) / (lo + 0.05)
}

function parseRootBlock(css: string, selector: RegExp): Map<string, string> {
  const m = css.match(selector)
  const body = m?.[1] ?? ''
  const map = new Map<string, string>()
  for (const decl of body.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(decl[1]!, decl[2]!.trim())
  }
  return map
}

function mixHex(fg: string, bg: string, p: number): string {
  const parse = (hex: string) => {
    const h = hex.replace('#', '')
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16)
    ] as const
  }
  const f = parse(fg)
  const b = parse(bg)
  const out = f.map((v, i) => Math.round(v * p + b[i]! * (1 - p)))
  return `#${out.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

function resolveColor(raw: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 12) throw new Error(`token 解析过深: ${raw}`)
  const value = raw.trim()

  const varMatch = value.match(/^var\((--[a-zA-Z0-9-]+)\)$/)
  if (varMatch) {
    const next = vars.get(varMatch[1]!)
    if (!next) throw new Error(`缺少变量 ${varMatch[1]}`)
    return resolveColor(next, vars, depth + 1)
  }

  if (/^#[0-9a-fA-F]{3,8}$/.test(value) || value === 'white' || value === 'black') {
    if (value === 'white') return '#ffffff'
    if (value === 'black') return '#000000'
    if (value.length === 4) {
      const [, r, g, b] = value
      return `#${r}${r}${g}${g}${b}${b}`
    }
    return value.toLowerCase()
  }

  // 支持 color-mix(in srgb, var(--x) N%, var(--y)|white|hex)
  const mix = value.match(
    /^color-mix\(\s*in\s+srgb\s*,\s*(var\(--[a-zA-Z0-9-]+\)|#[0-9a-fA-F]{3,8}|white|black)\s+(\d+(?:\.\d+)?)%\s*,\s*(var\(--[a-zA-Z0-9-]+\)|#[0-9a-fA-F]{3,8}|white|black)\s*\)$/
  )
  if (mix) {
    const a = resolveColor(mix[1]!.trim(), vars, depth + 1)
    const b = resolveColor(mix[3]!.trim(), vars, depth + 1)
    const p = Number(mix[2]!) / 100
    return mixHex(a, b, p)
  }

  throw new Error(`无法解析色值: ${value}`)
}

function loadLightVars(): Map<string, string> {
  const brand = readFileSync(resolve(root, 'packages/design-tokens/css/brand.css'), 'utf8')
  const semantic = readFileSync(
    resolve(root, 'packages/design-tokens/css/semantic-colors.css'),
    'utf8'
  )
  const map = parseRootBlock(brand, /:root\s*\{([\s\S]*)\}\s*$/)
  for (const [k, v] of parseRootBlock(semantic, /:root\s*\{([\s\S]*)\}\s*$/)) {
    map.set(k, v)
  }
  return map
}

function loadDarkVars(light: Map<string, string>): Map<string, string> {
  const darkCss = readFileSync(resolve(root, 'packages/design-tokens/css/dark.css'), 'utf8')
  const map = new Map(light)
  for (const [k, v] of parseRootBlock(
    darkCss,
    /:root\[data-color-scheme=['"]dark['"]\]\s*\{([\s\S]*)\}\s*$/
  )) {
    map.set(k, v)
  }
  return map
}

describe('语义角色对比度（success / border-control）', () => {
  it('浅/深两套相对四档表面均 ≥ 3.0:1（实读 token 文件）', () => {
    const light = loadLightVars()
    const dark = loadDarkVars(light)

    for (const [scheme, vars] of [
      ['light', light],
      ['dark', dark]
    ] as const) {
      for (const role of ROLE_TOKENS) {
        expect(vars.has(role), `${scheme} 缺少 ${role}`).toBe(true)
        const roleHex = resolveColor(vars.get(role)!, vars)
        for (const surface of SURFACE_TOKENS) {
          const surfaceHex = resolveColor(vars.get(surface)!, vars)
          const ratio = contrast(roleHex, surfaceHex)
          expect(
            ratio,
            `${scheme} ${role} / ${surface} = ${roleHex} on ${surfaceHex} → ${ratio.toFixed(3)}`
          ).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })
})
