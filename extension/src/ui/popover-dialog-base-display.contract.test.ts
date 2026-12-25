/**
 * 契约：popover / dialog 基座选择器不得写非 none 的 display（会盖掉 UA 关闭态隐藏）。
 * 仅允许 :popover-open / [open] / :not([open]) 限定选择器设 display。
 * 扫描 extension/src + website/src 的 .vue style 与 .css；豁免须登记理由。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')
const SCAN_ROOTS = [join(REPO_ROOT, 'extension/src'), join(REPO_ROOT, 'website/src')] as const

const SKIP_DIR_NAMES = new Set(['node_modules', 'dist', 'dist-prod'])

/** 豁免：基座仍写了非 none display，但本批不改或有独立理由。空 = 无豁免。 */
const EXEMPTIONS: ReadonlyArray<{
  /** 相对仓根路径 */
  rel: string
  /** 选择器片段（用于匹配命中行） */
  selectorIncludes: string
  reason: string
}> = []

type Violation = {
  rel: string
  selector: string
  display: string
}

function listStyleSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR_NAMES.has(name)) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      out.push(...listStyleSourceFiles(full))
      continue
    }
    if (name.includes('.test.') || name.endsWith('.test.ts') || name.endsWith('.spec.ts')) {
      continue
    }
    if (name.endsWith('.vue') || name.endsWith('.css')) {
      out.push(full)
    }
  }
  return out
}

/** 从模板里收集带 popover= 或 <dialog 的元素上的静态 class。 */
function collectOverlayClasses(vueSource: string): Set<string> {
  const classes = new Set<string>()
  const tagRe = /<(?:div|span|dialog|menu|ul|aside|section|header|footer|nav|form)[^>]*>/gi
  for (const m of vueSource.matchAll(tagRe)) {
    const tag = m[0]
    const isDialog = /^<dialog\b/i.test(tag)
    const hasPopover = /\bpopover\s*=/.test(tag)
    if (!isDialog && !hasPopover) continue
    const classMatch = tag.match(/\bclass\s*=\s*"([^"]*)"/)
    if (!classMatch?.[1]) continue
    for (const raw of classMatch[1].split(/\s+/)) {
      const c = raw.trim()
      if (!c || c.startsWith(':') || c.includes('{')) continue
      classes.add(c)
    }
  }
  return classes
}

function extractStyleText(source: string, path: string): string {
  if (path.endsWith('.css')) return source
  const blocks = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1] ?? '')
  return blocks.join('\n')
}

/** 去掉注释，便于规则切块。 */
function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function parseDisplayRules(css: string): Array<{ selector: string; display: string }> {
  const cleaned = stripCssComments(css)
  const out: Array<{ selector: string; display: string }> = []
  for (const m of cleaned.matchAll(/([^{}/]+)\{([^{}]*)\}/g)) {
    const selector = m[1]?.trim() ?? ''
    const body = m[2] ?? ''
    if (!selector || selector.startsWith('@')) continue
    const dm = body.match(/\bdisplay\s*:\s*([^;]+)/i)
    if (!dm?.[1]) continue
    const display = dm[1].trim().replace(/\s+/g, ' ')
    out.push({ selector, display })
  }
  return out
}

function selectorIsOpenGated(selector: string): boolean {
  return (
    selector.includes(':popover-open') ||
    /\[open\]/.test(selector) ||
    selector.includes(':not([open])')
  )
}

/** 选择器末段（逗号分支各自）是否以 overlay class / dialog / :host 为 subject。 */
function selectorTargetsOverlay(
  selector: string,
  overlayClasses: Set<string>,
  cssFileIsPopoverHost: boolean
): boolean {
  for (const branch of selector.split(',')) {
    const last = branch.trim().split(/\s+/).at(-1) ?? ''
    if (/^:host\b/.test(last) && cssFileIsPopoverHost) return true
    if (/^dialog\b/i.test(last)) return true
    for (const c of overlayClasses) {
      if (new RegExp(`\\.${escapeRegExp(c)}(?![\\w-])`).test(last)) return true
    }
  }
  return false
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function cssFileLooksLikePopoverHost(css: string): boolean {
  return css.includes(':popover-open') || /\[popover\b/.test(css)
}

function findViolations(): Violation[] {
  const violations: Violation[] = []
  for (const root of SCAN_ROOTS) {
    for (const file of listStyleSourceFiles(root)) {
      const rel = relative(REPO_ROOT, file).split('\\').join('/')
      const source = readFileSync(file, 'utf8')
      const style = extractStyleText(source, file)
      if (!style.trim()) continue

      let overlayClasses = new Set<string>()
      let cssPopoverHost = false
      if (file.endsWith('.vue')) {
        if (!/\bpopover\s*=/.test(source) && !/<dialog\b/i.test(source)) continue
        overlayClasses = collectOverlayClasses(source)
        if (overlayClasses.size === 0) continue
      } else {
        cssPopoverHost = cssFileLooksLikePopoverHost(style)
        if (!cssPopoverHost && !/\bdialog\b/i.test(style)) continue
      }

      for (const rule of parseDisplayRules(style)) {
        if (rule.display === 'none') continue
        if (selectorIsOpenGated(rule.selector)) continue
        if (!selectorTargetsOverlay(rule.selector, overlayClasses, cssPopoverHost)) continue
        violations.push({ rel, selector: rule.selector, display: rule.display })
      }
    }
  }
  return violations
}

function isExempted(v: Violation): boolean {
  return EXEMPTIONS.some(e => v.rel === e.rel && v.selector.includes(e.selectorIncludes))
}

describe('popover/dialog 基座 display 契约', () => {
  it('豁免表路径存在且理由非空', () => {
    for (const e of EXEMPTIONS) {
      expect(e.reason.trim().length).toBeGreaterThan(8)
      expect(statSync(join(REPO_ROOT, e.rel)).isFile()).toBe(true)
    }
  })

  it('未豁免的 popover/dialog 基座不得写非 none display', () => {
    const all = findViolations()
    const open = all.filter(v => !isExempted(v))
    expect(
      open,
      open.map(v => `${v.rel} :: ${v.selector} { display: ${v.display} }`).join('\n')
    ).toEqual([])
  })

  it('RecallPageContextControls：基座无 display，仅 [open] 设 flex；无 :not([open]) 补偿', () => {
    const rel = 'extension/src/pages/sidepanel/components/RecallPageContextControls.vue'
    const source = readFileSync(join(REPO_ROOT, rel), 'utf8')
    const style = extractStyleText(source, rel)
    const rules = parseDisplayRules(style)
    const base = rules.filter(r => r.selector.trim() === '.page-context__panel')
    const open = rules.filter(r => r.selector.includes('.page-context__panel[open]'))
    const notOpen = rules.filter(r => r.selector.includes(':not([open])'))
    expect(base.every(r => r.display === 'none' || !r.display)).toBe(true)
    expect(base).toEqual([])
    expect(open.some(r => r.display.includes('flex'))).toBe(true)
    expect(notOpen).toEqual([])
  })
})
