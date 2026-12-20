/**
 * G-6：全语义色 WCAG 对比度（实读 brand / semantic / dark / accent）。
 * - token 集合从文件提取；禁止硬编码 hex 副本与硬编码 token 清单
 * - 文字角色 ≥4.5:1；非文本角色 ≥3.0:1；浅/深两套
 * - 配对按命名模式推断（on-* 对对应底；语义四色 / border-control / ring 对表面）
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const TOKEN_FILES = {
  brand: 'packages/design-tokens/css/brand.css',
  semantic: 'packages/design-tokens/css/semantic-colors.css',
  dark: 'packages/design-tokens/css/dark.css',
  accent: 'packages/design-tokens/css/accent.css'
} as const

/** 四档常用表面（设计标准 §3.2 #6）。 */
const SURFACE_NAME_RE = /^--surface(?:-raised|-card|-chrome)?$/

function lin(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map(c => c + c).join('') : h.slice(0, 6)
  const r = Number.parseInt(full.slice(0, 2), 16)
  const g = Number.parseInt(full.slice(2, 4), 16)
  const b = Number.parseInt(full.slice(4, 6), 16)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string): number {
  const L1 = luminance(a)
  const L2 = luminance(b)
  const hi = Math.max(L1, L2)
  const lo = Math.min(L1, L2)
  return (hi + 0.05) / (lo + 0.05)
}

function mixHex(fg: string, bg: string, p: number): string {
  const parse = (hex: string) => {
    const h = hex.replace('#', '')
    const full = h.length === 3 ? [...h].map(c => c + c).join('') : h.slice(0, 6)
    return [
      Number.parseInt(full.slice(0, 2), 16),
      Number.parseInt(full.slice(2, 4), 16),
      Number.parseInt(full.slice(4, 6), 16)
    ] as const
  }
  const f = parse(fg)
  const b = parse(bg)
  const out = f.map((v, i) => Math.round(v * p + b[i]! * (1 - p)))
  return `#${out.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

function parseDecls(css: string, selector: RegExp): Map<string, string> {
  const m = css.match(selector)
  const body = m?.[1] ?? ''
  const map = new Map<string, string>()
  for (const decl of body.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(decl[1]!, decl[2]!.trim())
  }
  return map
}

/** 从四文件提取全部自定义属性名（无硬编码清单）。 */
function extractTokenNames(files: Record<string, string>): Set<string> {
  const names = new Set<string>()
  for (const rel of Object.values(files)) {
    const text = readFileSync(resolve(root, rel), 'utf8')
    for (const m of text.matchAll(/--([a-zA-Z0-9-]+)\s*:/g)) {
      names.add(`--${m[1]}`)
    }
  }
  return names
}

type RoleKind = 'text' | 'non-text'

/**
 * 按命名模式分类角色（非闭集枚举）。
 * 返回 null = 本门禁不测（间距/字阶/阴影/品牌核原料等）。
 */
function classifyRole(name: string): RoleKind | null {
  if (/^--(space|text|font|leading|radius|ease|disabled|shadow|pro-gradient)/.test(name)) {
    return null
  }
  if (SURFACE_NAME_RE.test(name) || name === '--surface-2' || name === '--surface-ink') {
    return null
  }
  if (
    name === '--surface-accent-soft' ||
    name === '--surface-white' ||
    name === '--surface-inverse'
  ) {
    return null
  }
  // 品牌核原料：不直接作产品角色对浅/深表面扫（官网禁 color: sage-muted 另测）
  if (
    /^--(ink|ink-mid|paper|paper-dim|charcoal|muted|sage|sage-|hero-|overlay-scrim)/.test(name) ||
    /^--on-sage/.test(name) || // Brand Core 字色，不对产品 surface 扫
    name === '--border' ||
    name === '--border-strong' ||
    name === '--border-on-inverse' ||
    name === '--yiveno-primary-alpha-10' ||
    name === '--voice-meter-bar' ||
    name === '--on-inverse' ||
    name === '--on-surface-inverse'
  ) {
    return null
  }

  // Pro 胶囊炫彩专用：白字 / 半透明环只铺在 --pro-gradient 上，不对全表面扫
  if (name === '--pro-on-soft' || name === '--pro-avatar-ring') return null
  if (/^--on-/.test(name)) return 'text'
  if (/^--yiveno-semantic-/.test(name)) return 'text'
  if (name === '--danger' || name === '--accent' || name === '--accent-hover') return 'text'
  if (name === '--border-control') return 'non-text'
  if (/ring$/.test(name)) return 'non-text'
  return null
}

/** 角色应对哪些底色（命名推导；ring 不含 chrome，与 Accent 门禁同口径）。 */
function backgroundsForRole(name: string, allNames: Set<string>): string[] {
  if (name === '--on-accent') return allNames.has('--accent') ? ['--accent'] : []
  if (name === '--on-danger') return allNames.has('--danger') ? ['--danger'] : []
  if (name === '--on-ink' || name === '--on-ink-muted') {
    return allNames.has('--surface-ink') ? ['--surface-ink'] : []
  }
  if (name === '--accent' || name === '--accent-hover') {
    return ['--surface', '--surface-card'].filter(s => allNames.has(s))
  }
  if (/ring$/.test(name)) {
    return ['--surface', '--surface-raised', '--surface-card'].filter(s => allNames.has(s))
  }
  return [...allNames].filter(n => SURFACE_NAME_RE.test(n)).sort()
}

function resolveSolid(raw: string, vars: Map<string, string>, depth = 0): string | null {
  if (depth > 14) return null
  const value = raw.trim()

  const varMatch = value.match(/^var\((--[a-zA-Z0-9-]+)\)$/)
  if (varMatch) {
    const next = vars.get(varMatch[1]!)
    if (!next) return null
    return resolveSolid(next, vars, depth + 1)
  }

  if (value === 'white') return '#ffffff'
  if (value === 'black') return '#000000'
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) {
    if (value.length === 4) {
      const [, r, g, b] = value
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
    }
    return value.slice(0, 7).toLowerCase()
  }

  const rgb = value.match(
    /^rgba?\(\s*([\d.]+)\s*[,/\s]\s*([\d.]+)\s*[,/\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/
  )
  if (rgb) {
    const a =
      rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4]) / 100 : Number(rgb[4])
    if (a < 1) return null
    const channels = [rgb[1], rgb[2], rgb[3]].map(v => Math.round(Number(v)))
    return `#${channels.map(v => v.toString(16).padStart(2, '0')).join('')}`
  }

  const mix = value.match(
    /^color-mix\(\s*in\s+srgb\s*,\s*(var\(--[a-zA-Z0-9-]+\)|#[0-9a-fA-F]{3,8}|white|black)\s+(\d+(?:\.\d+)?)%\s*,\s*(var\(--[a-zA-Z0-9-]+\)|#[0-9a-fA-F]{3,8}|white|black|transparent)\s*\)$/
  )
  if (mix) {
    if (mix[3] === 'transparent') return null
    const a = resolveSolid(mix[1]!.trim(), vars, depth + 1)
    const b = resolveSolid(mix[3]!.trim(), vars, depth + 1)
    if (!a || !b) return null
    return mixHex(a, b, Number(mix[2]) / 100)
  }

  return null
}

/** 解析角色实色；transparent mix 叠到给定底色（焦点环口径）。 */
function resolveRoleOnBg(
  raw: string,
  vars: Map<string, string>,
  bgHex: string,
  depth = 0
): string | null {
  if (depth > 14) return null
  const value = raw.trim()
  const varMatch = value.match(/^var\((--[a-zA-Z0-9-]+)\)$/)
  if (varMatch) {
    const next = vars.get(varMatch[1]!)
    if (!next) return null
    return resolveRoleOnBg(next, vars, bgHex, depth + 1)
  }

  const mixTransparent = value.match(
    /^color-mix\(\s*in\s+srgb\s*,\s*(var\(--[a-zA-Z0-9-]+\)|#[0-9a-fA-F]{3,8}|white|black)\s+(\d+(?:\.\d+)?)%\s*,\s*transparent\s*\)$/
  )
  if (mixTransparent) {
    const fg = resolveSolid(mixTransparent[1]!.trim(), vars)
    if (!fg) return null
    return mixHex(fg, bgHex, Number(mixTransparent[2]) / 100)
  }

  return resolveSolid(value, vars)
}

function loadLightVars(): Map<string, string> {
  const brand = readFileSync(resolve(root, TOKEN_FILES.brand), 'utf8')
  const semantic = readFileSync(resolve(root, TOKEN_FILES.semantic), 'utf8')
  const map = parseDecls(brand, /:root\s*\{([\s\S]*)\}\s*$/)
  for (const [k, v] of parseDecls(semantic, /:root\s*\{([\s\S]*)\}\s*$/)) {
    map.set(k, v)
  }
  return map
}

/**
 * 从 light-dark(浅, 深) 抽出深色侧；非 light-dark 原样返回。
 * 括号可嵌套（如 color-mix 出现在任一枝）。
 */
function pickLightDarkBranch(raw: string, branch: 'light' | 'dark'): string {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('light-dark(')) return trimmed
  const inner = trimmed.slice('light-dark('.length, -1)
  let depth = 0
  let split = -1
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ',' && depth === 0) {
      split = i
      break
    }
  }
  if (split < 0) return trimmed
  const light = inner.slice(0, split).trim()
  const dark = inner.slice(split + 1).trim()
  return branch === 'light' ? light : dark
}

function loadDarkVars(light: Map<string, string>): Map<string, string> {
  const darkCss = readFileSync(resolve(root, TOKEN_FILES.dark), 'utf8')
  const map = new Map(light)
  // ① :root 上 light-dark(浅,深) → 取深色枝（及同文件非 light-dark 派生）
  for (const [k, v] of parseDecls(darkCss, /:root\s*\{([\s\S]*?)\}\s*(?=:root\[|$)/)) {
    map.set(k, pickLightDarkBranch(v, 'dark'))
  }
  // ② 非 <color>（渐变/阴影）仍在 data-color-scheme=dark 覆盖
  for (const [k, v] of parseDecls(
    darkCss,
    /:root\[data-color-scheme=['"]dark['"]\]\s*\{([\s\S]*)\}\s*$/
  )) {
    map.set(k, v)
  }
  return map
}

type ContrastRow = {
  scheme: string
  role: string
  kind: RoleKind
  surface: string
  ratio: number
  need: number
}

function collectRows(scheme: string, vars: Map<string, string>, names: Set<string>): ContrastRow[] {
  const rows: ContrastRow[] = []
  for (const name of [...names].sort()) {
    if (!vars.has(name)) continue
    const kind = classifyRole(name)
    if (!kind) continue
    const need = kind === 'text' ? 4.5 : 3.0
    const bgs = backgroundsForRole(name, names)
    for (const bgName of bgs) {
      const bgRaw = vars.get(bgName)
      if (!bgRaw) continue
      const bgHex = resolveSolid(bgRaw, vars)
      if (!bgHex) continue
      const roleHex = resolveRoleOnBg(vars.get(name)!, vars, bgHex)
      if (!roleHex) {
        throw new Error(`${scheme} 无法解析 ${name} on ${bgName}: ${vars.get(name)}`)
      }
      rows.push({
        scheme,
        role: name,
        kind,
        surface: bgName,
        ratio: contrast(roleHex, bgHex),
        need
      })
    }
  }
  return rows
}

/**
 * 解析 accent.css 各预设块。
 * 块内为 light-dark(浅,深)；对 light/dark 两套表面各拆一枝断言（§3.3.2 双档）。
 */
function collectAccentRows(light: Map<string, string>, dark: Map<string, string>): ContrastRow[] {
  const accentCss = readFileSync(resolve(root, TOKEN_FILES.accent), 'utf8')
  const rows: ContrastRow[] = []
  for (const m of accentCss.matchAll(/:root((?:\[[^\]]+\])+)\s*\{([\s\S]*?)\}/g)) {
    const sel = m[1]!
    const decls = parseDecls(`:root{${m[2]}}`, /:root\s*\{([\s\S]*)\}/)
    for (const scheme of ['light', 'dark'] as const) {
      const base = new Map(scheme === 'light' ? light : dark)
      for (const [k, v] of decls) {
        base.set(k, pickLightDarkBranch(v, scheme))
      }
      // dark.css 表面亦可能是 light-dark；统一再拆枝，避免叠写歧义
      for (const [k, v] of base) {
        if (v.includes('light-dark(')) {
          base.set(k, pickLightDarkBranch(v, scheme))
        }
      }
      const label = `accent${sel}/${scheme}`

      const accentHex = resolveSolid(base.get('--accent')!, base)
      const onAccentHex = resolveSolid(base.get('--on-accent')!, base)
      const hoverHex = resolveSolid(base.get('--accent-hover')!, base)
      if (!accentHex || !onAccentHex || !hoverHex) {
        throw new Error(`accent 块无法解析: ${sel}/${scheme}`)
      }
      rows.push({
        scheme: label,
        role: '--on-accent',
        kind: 'text',
        surface: '--accent',
        ratio: contrast(onAccentHex, accentHex),
        need: 4.5
      })
      for (const bgName of ['--surface', '--surface-card'] as const) {
        const bgHex = resolveSolid(pickLightDarkBranch(base.get(bgName)!, scheme), base)!
        rows.push({
          scheme: label,
          role: '--accent',
          kind: 'text',
          surface: bgName,
          ratio: contrast(accentHex, bgHex),
          need: 4.5
        })
        rows.push({
          scheme: label,
          role: '--accent-hover',
          kind: 'text',
          surface: bgName,
          ratio: contrast(hoverHex, bgHex),
          need: 4.5
        })
      }
      for (const bgName of ['--surface', '--surface-raised', '--surface-card'] as const) {
        const bgRaw = base.get(bgName)
        if (!bgRaw) continue
        const bgHex = resolveSolid(pickLightDarkBranch(bgRaw, scheme), base)
        if (!bgHex) continue
        const ringHex = resolveRoleOnBg(base.get('--focus-ring')!, base, bgHex)!
        rows.push({
          scheme: label,
          role: '--focus-ring',
          kind: 'non-text',
          surface: bgName,
          ratio: contrast(ringHex, bgHex),
          need: 3.0
        })
        // 染色底正文：全局 --on-surface 对预设 surface/card/raised ≥4.5
        const onSurfaceHex = resolveSolid(
          pickLightDarkBranch(base.get('--on-surface')!, scheme),
          base
        )
        if (onSurfaceHex) {
          rows.push({
            scheme: label,
            role: '--on-surface',
            kind: 'text',
            surface: bgName,
            ratio: contrast(onSurfaceHex, bgHex),
            need: 4.5
          })
        }
      }
    }
  }
  return rows
}

function walkWebsiteStyleFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      walkWebsiteStyleFiles(p, out)
      continue
    }
    if (/\.(css|vue)$/.test(name)) out.push(p)
  }
}

describe('G-6 全语义色 WCAG 对比度', () => {
  const names = extractTokenNames(TOKEN_FILES)
  const light = loadLightVars()
  const dark = loadDarkVars(light)
  const rows = [
    ...collectRows('light', light, names),
    ...collectRows('dark', dark, names),
    ...collectAccentRows(light, dark)
  ]

  it('token 集合从四文件提取且含语义/表面角色', () => {
    expect(names.size).toBeGreaterThan(40)
    expect([...names].some(n => n.startsWith('--yiveno-semantic-'))).toBe(true)
    expect(names.has('--on-surface')).toBe(true)
    expect(names.has('--border-control')).toBe(true)
    expect(names.has('--accent')).toBe(true)
  })

  it('浅/深 + accent 预设：文字≥4.5、非文本≥3.0', () => {
    expect(rows.length).toBeGreaterThan(20)
    const fails = rows.filter(r => r.ratio < r.need)
    if (fails.length > 0) {
      const detail = fails
        .map(
          f =>
            `${f.scheme} ${f.kind} ${f.role} / ${f.surface} = ${f.ratio.toFixed(3)} (need ${f.need})`
        )
        .join('\n')
      expect(fails, `对比度不达标:\n${detail}`).toEqual([])
    }
  })

  it('红灯：故意低对比正文应低于 4.5', () => {
    // sage-muted on paper ≈ 2.73（探针不留仓）
    expect(contrast('#82998c', '#f0f3ee')).toBeLessThan(4.5)
  })

  it('绿灯：on-surface 对 surface 达标', () => {
    const row = rows.find(
      r => r.scheme === 'light' && r.role === '--on-surface' && r.surface === '--surface'
    )
    expect(row).toBeTruthy()
    expect(row!.ratio).toBeGreaterThanOrEqual(4.5)
  })
})

describe('G-6 website 禁 color: var(--sage-muted)', () => {
  const SAGE_MUTED_COLOR_RE = /color\s*:\s*[^;]*var\(\s*--sage-muted\s*\)/

  it('官网业务样式 color 不使用 --sage-muted', () => {
    const files: string[] = []
    walkWebsiteStyleFiles(resolve(root, 'website/src'), files)
    const hits = files.filter(p => SAGE_MUTED_COLOR_RE.test(readFileSync(p, 'utf8')))
    expect(
      hits.map(p => p.replace(`${root}/`, '')),
      '禁用 color: var(--sage-muted)'
    ).toEqual([])
  })

  it('红灯：样本 color: var(--sage-muted) 可被检出', () => {
    expect(SAGE_MUTED_COLOR_RE.test('.x { color: var(--sage-muted); }')).toBe(true)
  })
})
