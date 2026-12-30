/**
 * 资产身份色底层契约：
 * 1) design token 层完整定义 --asset-highlight*（赭黄系）与 --asset-bookmark*（青玉系），
 *    浅/深双档齐全，且旧 --highlight-paper-* / --highlight-hit-* 已清零不留双轨；
 * 2) 身份色 token 与 --accent 重点色彻底分离：不读 --accent / --surface / --border 等
 *    可随重点色预设漂移的变量，且 accent.css 不得覆写任何 --asset-*；
 * 3) 浅/深双档（含全部 8 套 accent 预设表面）WCAG 对比度达标（文字≥4.5、非文本≥3.0）；
 * 4) 两类资产全部表面组件（列表卡/详情/Recall/悬停工具条/批注块/表单暖纸卡/类型 icon）
 *    不引用 --accent* / --surface-accent-soft，且上层样式无硬编码裸色值。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const BRAND_CSS_PATH = 'packages/design-tokens/css/brand.css'
const DARK_CSS_PATH = 'packages/design-tokens/css/dark.css'
const ACCENT_CSS_PATH = 'packages/design-tokens/css/accent.css'

const REQUIRED_HIGHLIGHT_TOKENS = [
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
  '--asset-highlight-hit-fg'
] as const

const REQUIRED_BOOKMARK_TOKENS = [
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

const ALL_ASSET_TOKENS = [...REQUIRED_HIGHLIGHT_TOKENS, ...REQUIRED_BOOKMARK_TOKENS] as const

/** 覆盖两类资产全部表面（列表卡/详情/Recall/悬停工具条/批注块/表单暖纸卡/类型 icon）。 */
const ASSET_SURFACE_FILES = [
  'extension/src/ui/AppVaultItemCard.vue',
  'extension/src/ui/TypeCard.vue',
  'extension/src/ui/TypeCardBookmarkDocument.vue',
  'extension/src/ui/TypeCardHighlightQuote.vue',
  'extension/src/ui/type-card-form.css',
  'extension/src/ui/type-card-chrome.css',
  'extension/src/ui/vault-item-card-content.css',
  'extension/src/ui/VaultHighlightText.vue',
  'extension/src/ui/MemoryTypeIcon.vue',
  'extension/src/ui/MemoryCloudSyncIcon.vue',
  'extension/src/ui/delete-shredder-ritual.css',
  'extension/src/pages/vault/ExcerptVaultList.vue',
  'extension/src/pages/vault/BookmarkVaultTreeRow.vue',
  'extension/src/pages/vault/ManualExcerptCaptureModal.vue',
  'extension/src/pages/detail/Detail.vue',
  'extension/src/pages/detail/DetailNoteTimeline.vue',
  'extension/src/pages/detail/excerpt-markdown/excerpt-markdown.css',
  'extension/src/pages/sidepanel/RecallResultCard.vue',
  'extension/src/pages/sidepanel/RecallCardHoverPreview.vue',
  'extension/src/pages/sidepanel/RecallHighlightText.vue'
] as const

const FORBIDDEN_ACCENT_REF_RE = /var\(\s*--(?:accent(?:-hover)?|on-accent|surface-accent-soft)\b/
const FORBIDDEN_TOKEN_DEP_RE =
  /var\(\s*--(?:accent(?:-hover)?|on-accent|surface(?:-accent-soft|-card|-raised|-2|-chrome|-white)?|border(?:-strong|-control)?|focus-ring)\b/
const BARE_COLOR_RE = /(?:^|[;:\s(])(?:#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?|oklch)\s*\()/m

function readRepo(rel: string): string {
  return readFileSync(resolve(ROOT, rel), 'utf8')
}

function extractStyleCss(source: string, rel: string): string {
  if (rel.endsWith('.css')) {
    return source
  }
  const chunks: string[] = []
  for (const m of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    chunks.push(m[1] ?? '')
  }
  return chunks.join('\n')
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function parseRootDecls(css: string): Map<string, string> {
  const m = css.match(/:root\s*\{([\s\S]*?)\}\s*(?=:root\[|$)/)
  const body = m?.[1] ?? ''
  const map = new Map<string, string>()
  for (const decl of body.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(decl[1]!, decl[2]!.trim())
  }
  return map
}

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
  return (branch === 'light' ? inner.slice(0, split) : inner.slice(split + 1)).trim()
}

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
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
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
  return `#${f
    .map((v, i) =>
      Math.round(v * p + b[i]! * (1 - p))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

function resolveColor(raw: string): string | null {
  const v = raw.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase()
  const mix = v.match(
    /^color-mix\(\s*in\s+srgb\s*,\s*(#[0-9a-fA-F]{6})\s+(\d+(?:\.\d+)?)%\s*,\s*(#[0-9a-fA-F]{6})\s*\)$/
  )
  if (mix) {
    return mixHex(mix[1]!, mix[3]!, Number(mix[2]) / 100)
  }
  return null
}

function checkAssetSurfaceCss(rel: string, css: string): string[] {
  const stripped = stripCssComments(css)
  const fails: string[] = []
  if (FORBIDDEN_ACCENT_REF_RE.test(stripped)) {
    fails.push(`${rel} 禁止引用 --accent* / --surface-accent-soft`)
  }
  if (/--highlight-(?:paper|hit)-/.test(stripped)) {
    fails.push(`${rel} 禁止残留旧 --highlight-paper-* / --highlight-hit-* 引用`)
  }
  if (BARE_COLOR_RE.test(stripped)) {
    fails.push(`${rel} 禁止上层硬编码裸色值（hex / rgb / hsl / oklch）`)
  }
  return fails
}

function checkIdentityTokenIndependence(decls: Map<string, string>, label: string): string[] {
  const fails: string[] = []
  for (const [name, value] of decls) {
    if (!name.startsWith('--asset-highlight') && !name.startsWith('--asset-bookmark')) {
      continue
    }
    if (FORBIDDEN_TOKEN_DEP_RE.test(value)) {
      fails.push(`${label} :: ${name} 不得依赖重点色或随预设漂移变量 (${value})`)
    }
  }
  return fails
}

describe('资产身份色底层契约（--asset-highlight / --asset-bookmark）', () => {
  const brandCss = readRepo(BRAND_CSS_PATH)
  const darkCss = readRepo(DARK_CSS_PATH)
  const accentCss = readRepo(ACCENT_CSS_PATH)
  const brandDecls = parseRootDecls(brandCss)
  const darkDecls = parseRootDecls(darkCss)

  it('brand.css 与 dark.css 齐全定义两类资产身份色 token，且旧 --highlight-paper-* 清零', () => {
    for (const token of ALL_ASSET_TOKENS) {
      expect(brandDecls.has(token), `brand.css 缺 ${token}`).toBe(true)
      expect(darkDecls.has(token), `dark.css 缺 ${token}`).toBe(true)
      expect(darkDecls.get(token)!, `dark.css ${token} 须使用 light-dark()`).toMatch(
        /^light-dark\(/
      )
    }
    expect(brandCss).not.toMatch(/--highlight-(?:paper|hit)-/)
    expect(darkCss).not.toMatch(/--highlight-(?:paper|hit)-/)
  })

  it('身份色 token 不依赖重点色变量，且 accent.css 切色在变量层够不着资产', () => {
    expect(checkIdentityTokenIndependence(brandDecls, BRAND_CSS_PATH)).toEqual([])
    expect(checkIdentityTokenIndependence(darkDecls, DARK_CSS_PATH)).toEqual([])
    expect(accentCss).not.toMatch(/--asset-(?:highlight|bookmark)/)
  })

  it('浅/深双档 WCAG 对比度达标（含跨全部 8 套 accent 预设底面）', () => {
    const presetSurfaces: Record<'light' | 'dark', Array<{ label: string; hex: string }>> = {
      light: [
        { label: 'sage/--surface', hex: '#f0f3ee' },
        { label: 'sage/--surface-card', hex: '#ffffff' }
      ],
      dark: [
        { label: 'sage/--surface', hex: '#1c2420' },
        { label: 'sage/--surface-card', hex: '#222b26' }
      ]
    }
    for (const m of accentCss.matchAll(/:root\[data-accent='([^']+)'\]\s*\{([\s\S]*?)\}/g)) {
      const preset = m[1]!
      const body = m[2]!
      for (const token of ['--surface', '--surface-card'] as const) {
        const tm = body.match(
          new RegExp(
            `${token}\\s*:\\s*light-dark\\(\\s*(#[0-9a-fA-F]{6})\\s*,\\s*(#[0-9a-fA-F]{6})\\s*\\)`
          )
        )
        if (tm) {
          presetSurfaces.light.push({ label: `${preset}/${token}`, hex: tm[1]!.toLowerCase() })
          presetSurfaces.dark.push({ label: `${preset}/${token}`, hex: tm[2]!.toLowerCase() })
        }
      }
    }

    const fails: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      const getHex = (token: string): string => {
        const raw = pickLightDarkBranch(darkDecls.get(token)!, scheme)
        const hex = resolveColor(raw)
        if (!hex) {
          throw new Error(`无法解析 ${scheme} ${token}: ${raw}`)
        }
        return hex
      }

      const checkPairs: Array<[string, string, string, number]> = [
        // 划重点（赭黄系）
        ['--asset-highlight', '--asset-highlight-bg', 'text', 4.5],
        ['--asset-highlight-hover', '--asset-highlight-bg', 'text', 4.5],
        ['--asset-highlight-on', '--asset-highlight', 'text', 4.5],
        ['--asset-highlight-note-text', '--asset-highlight-note-bg', 'text', 4.5],
        ['--asset-highlight-meta-muted', '--asset-highlight-bg', 'text', 4.5],
        ['--asset-highlight-hit-fg', '--asset-highlight-hit-bg', 'text', 4.5],
        ['--asset-highlight-control-border', '--asset-highlight-bg', 'non-text', 3.0],
        // 书签（青玉系）
        ['--asset-bookmark', '--asset-bookmark-bg', 'text', 4.5],
        ['--asset-bookmark-hover', '--asset-bookmark-bg', 'text', 4.5],
        ['--asset-bookmark-on', '--asset-bookmark', 'text', 4.5],
        ['--asset-bookmark-note-text', '--asset-bookmark-note-bg', 'text', 4.5],
        ['--asset-bookmark-meta-muted', '--asset-bookmark-bg', 'text', 4.5],
        ['--asset-bookmark-hit-fg', '--asset-bookmark-hit-bg', 'text', 4.5],
        ['--asset-bookmark-control-border', '--asset-bookmark-bg', 'non-text', 3.0],
        ['--asset-bookmark-selected-border', '--asset-bookmark-selected-bg', 'non-text', 3.0]
      ]

      for (const [fg, bg, kind, need] of checkPairs) {
        const ratio = contrast(getHex(fg), getHex(bg))
        if (ratio < need) {
          fails.push(`${scheme} ${kind} ${fg} / ${bg} = ${ratio.toFixed(2)} (need ${need})`)
        }
      }

      // 两类资产主色铺在任意重点色预设页面底面上均须 ≥ 4.5
      for (const assetToken of ['--asset-highlight', '--asset-bookmark'] as const) {
        const fgHex = getHex(assetToken)
        for (const surface of presetSurfaces[scheme]) {
          const ratio = contrast(fgHex, surface.hex)
          if (ratio < 4.5) {
            fails.push(
              `${scheme} text ${assetToken} / ${surface.label} = ${ratio.toFixed(2)} (need 4.5)`
            )
          }
        }
      }
    }

    expect(fails, fails.join('\n')).toEqual([])
  })

  it('全资产组件锁：禁止引用 --accent* / --surface-accent-soft，禁止硬编码裸色值', () => {
    const fails: string[] = []
    for (const rel of ASSET_SURFACE_FILES) {
      const css = extractStyleCss(readRepo(rel), rel)
      if (!css.trim()) continue
      fails.push(...checkAssetSurfaceCss(rel, css))
    }
    expect(fails, fails.join('\n')).toEqual([])
  })

  it('Recall 结果卡（Side Panel / 悬停预览 / Getting Started）同资产同身份色，零预设表面/边框漂移', () => {
    const recallCardCss = stripCssComments(
      extractStyleCss(
        readRepo('extension/src/pages/sidepanel/RecallResultCard.vue'),
        'extension/src/pages/sidepanel/RecallResultCard.vue'
      )
    )
    const hoverPreviewCss = stripCssComments(
      extractStyleCss(
        readRepo('extension/src/pages/sidepanel/RecallCardHoverPreview.vue'),
        'extension/src/pages/sidepanel/RecallCardHoverPreview.vue'
      )
    )
    const gsRecallCss = stripCssComments(
      extractStyleCss(
        readRepo('extension/src/pages/getting-started/GettingStartedRecallPanel.vue'),
        'extension/src/pages/getting-started/GettingStartedRecallPanel.vue'
      )
    )

    // RecallResultCard & RecallCardHoverPreview 自身不得再引用随 accent 预设漂移的 --border / --surface-card / --surface-chrome / --surface-2
    const presetDriftingSurfaceRe = /var\(\s*--(?:border|surface-card|surface-chrome|surface-2)\b/
    expect(recallCardCss).not.toMatch(presetDriftingSurfaceRe)
    expect(hoverPreviewCss).not.toMatch(presetDriftingSurfaceRe)

    // 两类资产主卡、sibling、悬停预览均绑定 --asset-bookmark-* / --asset-highlight-*
    expect(recallCardCss).toMatch(
      /\.recall-card-shell--bookmark\s*\{[\s\S]*?border-color:\s*var\(--asset-bookmark-border\)[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(recallCardCss).toMatch(
      /\.recall-card-shell--excerpt\s*\{[\s\S]*?border-color:\s*var\(--asset-highlight-border\)[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )
    expect(recallCardCss).toMatch(
      /\.recall-card--sibling\.recall-card--bookmark\s*\{[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(recallCardCss).toMatch(
      /\.recall-card--sibling\.recall-card--excerpt\s*\{[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )
    expect(hoverPreviewCss).toMatch(
      /\.recall-card-hover-preview--ready\s*\{[\s\S]*?border:\s*1px solid var\(--asset-bookmark-border\)[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(hoverPreviewCss).toMatch(
      /\.recall-card-hover-preview--ready\.recall-card-hover-preview--excerpt\s*\{[\s\S]*?border-color:\s*var\(--asset-highlight-border\)[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )

    // Getting Started 页内 Recall 结果卡按 itemKind 分书签青玉 / 划重点赭黄
    expect(gsRecallCss).toMatch(
      /\.gs-recall__card\s*\{[\s\S]*?border:\s*1px solid var\(--asset-bookmark-border\)[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(gsRecallCss).toMatch(
      /\.gs-recall__card--excerpt\s*\{[\s\S]*?border-color:\s*var\(--asset-highlight-border\)[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )
  })

  it('划词保存回响类型图标走资产身份色，不引用 --accent', () => {
    const css = readRepo('extension/src/content/selection-toolbar/selection-toolbar-component.css')
    expect(css).toMatch(/\.saved-echo-type-icon\s*\{[^}]*color:\s*var\(--asset-highlight\)/s)
    expect(css).toMatch(
      /\.saved-echo-type-icon\[data-asset-kind=['"]bookmark['"]\]\s*\{[^}]*color:\s*var\(--asset-bookmark\)/s
    )
    expect(css).not.toMatch(/\.saved-echo-type-icon\s*\{[^}]*var\(--accent/s)
  })

  it('红探针：资产组件回退 --accent / 裸色值，或身份 token 读重点色，均须判违规', () => {
    expect(
      checkAssetSurfaceCss('probe.vue', '.x { color: var(--accent); }').length
    ).toBeGreaterThan(0)
    expect(
      checkAssetSurfaceCss('probe.vue', '.x { background: var(--surface-accent-soft); }').length
    ).toBeGreaterThan(0)
    expect(checkAssetSurfaceCss('probe.vue', '.x { color: #c9973b; }').length).toBeGreaterThan(0)
    expect(
      checkIdentityTokenIndependence(new Map([['--asset-bookmark', 'var(--accent)']]), 'probe.css')
        .length
    ).toBeGreaterThan(0)
  })
})
