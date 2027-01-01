/**
 * 全站 icon 强调色防复发门禁（批 V6 · 设计标准全站 Icon 强调色条文）。
 * 禁止 icon 组件 / icon 类样式默认吃中性色 token 或裸色值；豁免走下方登记清单。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const SRC_ROOT = join(import.meta.dirname, '..')
const REPO_ROOT = join(SRC_ROOT, '../..')
const UI_ROOT = join(import.meta.dirname)

/** 扫描根：扩展 UI / pages / content + 官网（产品面） */
const SCAN_ROOTS = [
  join(REPO_ROOT, 'extension/src/ui'),
  join(REPO_ROOT, 'extension/src/pages'),
  join(REPO_ROOT, 'extension/src/content'),
  join(REPO_ROOT, 'website/src')
] as const

/**
 * 全文件豁免（逐项登记理由）：
 * - packages/yiveno-probe：开发者探针，未接 design-tokens 产品面
 */
const EXEMPT_PATH_PREFIXES = ['packages/yiveno-probe/'] as const

/**
 * 选择器级豁免（rel 路径 + 选择器子串 → 理由）。
 * 与设计标准批 V6 豁免表对齐；新增豁免须同批改设计标准。
 */
const EXEMPT_SELECTOR_REASONS: ReadonlyArray<{
  pathIncludes: string
  selectorIncludes: string
  reason: string
}> = [
  {
    pathIncludes: 'AppIconButton.vue',
    selectorIncludes: 'app-icon-button--danger',
    reason: '语义色：删除 danger'
  },
  {
    pathIncludes: 'AppToast.vue',
    selectorIncludes: 'app-toast--info',
    reason: '语义色：Toast info'
  },
  {
    pathIncludes: 'AppToast.vue',
    selectorIncludes: 'app-toast--progress',
    reason: '语义色：Toast progress'
  },
  {
    pathIncludes: 'AppToast.vue',
    selectorIncludes: 'app-toast--success',
    reason: '语义色：Toast success'
  },
  {
    pathIncludes: 'AppToast.vue',
    selectorIncludes: 'app-toast--warning',
    reason: '语义色：Toast warning'
  },
  {
    pathIncludes: 'AppToast.vue',
    selectorIncludes: 'app-toast--error',
    reason: '语义色：Toast error'
  },
  {
    pathIncludes: 'selection-toolbar-component.css',
    selectorIncludes: 'status-button--error',
    reason: '语义色：划词 error 态'
  },
  {
    pathIncludes: 'RecallComposer.vue',
    selectorIncludes: 'recall-voice-cancel',
    reason: '听写取消非强调 CTA（设计标准豁免）'
  },
  {
    pathIncludes: 'AppVaultItemCard.vue',
    selectorIncludes: 'selected-mark',
    reason: '多选圆形底对号'
  },
  {
    pathIncludes: 'AppPageHeader.vue',
    selectorIncludes: 'avatar',
    reason: '头像 / 品牌标回退'
  },
  {
    pathIncludes: 'AppSectionTabs.vue',
    selectorIncludes: 'app-section-tabs__icon',
    reason: '未选中 tab icon 用 muted；选中态另有 --accent'
  },
  {
    pathIncludes: 'MemoryTypeIcon.vue',
    selectorIncludes: 'memory-type-icon--muted',
    reason: 'tone=muted 显式弱化；默认态走资产身份色 --asset-highlight / --asset-bookmark'
  },
  {
    pathIncludes: 'AppAccountIdentityChip.vue',
    selectorIncludes: '',
    reason: '身份签整组件豁免'
  }
]

/**
 * icon 呈现面选择器子串闭集（命中才检查 color）。
 * 故意不含纯文案 dismiss（如 `.assistant-turn-dismiss`「都不是」）。
 */
const ICON_SELECTOR_NEEDLES = [
  'app-icon-button',
  'empty-state-icon',
  'section-tabs__icon',
  'toolbar-search-icon',
  'tree-chevron',
  'offline-icon',
  'privacy-banner__icon',
  'accent-picker__chevron',
  'details__chevrons',
  'page-context__toggle',
  'scroll-jump',
  'duplicate-more',
  'type-chip',
  'banner__dismiss',
  'toast__dismiss',
  'voice-permission__dismiss',
  'voice-cancel',
  'oral-shuffle',
  'refresh-spinner',
  'input__affix',
  'menu-button__trigger--icon-only',
  '__icon',
  '-icon',
  '__chevron',
  '-chevron',
  '__spinner',
  '-spinner',
  '__affix',
  '-shuffle'
] as const

const NEUTRAL_COLOR_RE =
  /(?:^|;)\s*color\s*:\s*var\(--(?:on-surface(?:-muted)?|on-ink(?:-muted)?|chrome)\)/m

const BARE_COLOR_RE = /(?:^|;)\s*color\s*:\s*(?:#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\()/m

function walkFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) {
    return
  }
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') {
      continue
    }
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, out)
      continue
    }
    if (/\.(vue|css)$/.test(name) && !name.endsWith('.test.ts')) {
      out.push(full)
    }
  }
}

function toRepoRel(abs: string): string {
  return relative(REPO_ROOT, abs).replaceAll('\\', '/')
}

function extractStyleBodies(source: string, filePath: string): string {
  if (filePath.endsWith('.css')) {
    return source
  }
  const bodies: string[] = []
  const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) !== null) {
    bodies.push(m[1] ?? '')
  }
  return bodies.join('\n')
}

type CssRule = { selector: string; body: string }

function parseRules(css: string): CssRule[] {
  const rules: CssRule[] = []
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const flattened = noComments.replace(/@media[^{]*\{([\s\S]*?)\n\}/g, '$1')
  const re = /([^{}@]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(flattened)) !== null) {
    const selector = (m[1] ?? '').trim()
    const body = (m[2] ?? '').trim()
    if (!selector || !body) {
      continue
    }
    rules.push({ selector, body })
  }
  return rules
}

function isExempt(rel: string, selector: string): boolean {
  if (EXEMPT_PATH_PREFIXES.some(p => rel.startsWith(p))) {
    return true
  }
  for (const row of EXEMPT_SELECTOR_REASONS) {
    if (!rel.includes(row.pathIncludes)) {
      continue
    }
    if (row.selectorIncludes === '' || selector.includes(row.selectorIncludes)) {
      return true
    }
  }
  return false
}

function isIconSurfaceSelector(selector: string): boolean {
  // 去掉 :hover / :disabled / :not(...) 等伪类噪声后再启发
  const base = selector.replace(/:[a-zA-Z-]+(\([^)]*\))?/g, '').toLowerCase()
  return ICON_SELECTOR_NEEDLES.some(needle => base.includes(needle))
}

function assertIconColorOk(rel: string, rule: CssRule): string[] {
  const fails: string[] = []
  if (NEUTRAL_COLOR_RE.test(rule.body)) {
    fails.push(`${rel} :: ${rule.selector} → 禁止 icon 中性色 token（须 --accent 系）`)
  }
  if (BARE_COLOR_RE.test(rule.body)) {
    fails.push(`${rel} :: ${rule.selector} → 禁止 icon 裸色值`)
  }
  return fails
}

function scanIconAccentViolations(): string[] {
  const files: string[] = []
  for (const root of SCAN_ROOTS) {
    walkFiles(root, files)
  }
  const fails: string[] = []
  for (const abs of files) {
    const rel = toRepoRel(abs)
    if (rel.includes('.test.') || rel.endsWith('.d.ts')) {
      continue
    }
    // 整文件身份签豁免
    if (rel.includes('AppAccountIdentityChip.vue')) {
      continue
    }
    const source = readFileSync(abs, 'utf8')
    const css = extractStyleBodies(source, abs)
    if (!css.trim()) {
      continue
    }
    for (const rule of parseRules(css)) {
      if (!isIconSurfaceSelector(rule.selector)) {
        continue
      }
      if (isExempt(rel, rule.selector)) {
        continue
      }
      // 仅检查声明了 color 的规则
      if (!/(?:^|;)\s*color\s*:/m.test(rule.body)) {
        continue
      }
      fails.push(...assertIconColorOk(rel, rule))
    }
  }
  return fails
}

describe('icon-accent 契约（批 V6）', () => {
  it('红探针：中性色 / 裸色值应判违规', () => {
    const evilMuted = {
      selector: '.app-icon-button',
      body: 'color: var(--on-surface-muted);'
    }
    const evilBare = {
      selector: '.gs-recall__oral-shuffle',
      body: 'color: #586860;'
    }
    expect(assertIconColorOk('probe.vue', evilMuted).length).toBeGreaterThan(0)
    expect(assertIconColorOk('probe.vue', evilBare).length).toBeGreaterThan(0)
  })

  it('绿探针：accent 系通过', () => {
    const good = {
      selector: '.app-icon-button',
      body: 'color: var(--accent);'
    }
    const goodHover = {
      selector: '.app-icon-button:hover:not(:disabled)',
      body: 'color: var(--accent-hover);'
    }
    expect(assertIconColorOk('probe.vue', good)).toEqual([])
    expect(assertIconColorOk('probe.vue', goodHover)).toEqual([])
  })

  it('原语锚点：AppIconButton / AppEmptyState / AppMenuButton iconOnly 吃 accent', () => {
    const iconBtn = readFileSync(join(UI_ROOT, 'AppIconButton.vue'), 'utf8')
    expect(iconBtn).toMatch(
      /\.app-icon-button\s*\{[^}]*color:\s*var\((?:--app-icon-button-color,\s*var\()?--accent\)/s
    )
    expect(iconBtn).not.toMatch(
      /\.app-icon-button\s*\{[^}]*color:\s*var\(--on-surface(?:-muted)?\)/s
    )

    const empty = readFileSync(join(UI_ROOT, 'AppEmptyState.vue'), 'utf8')
    expect(empty).toMatch(/\.app-empty-state-icon-well\s*\{[^}]*color:\s*var\(--accent\)/s)

    const menu = readFileSync(join(UI_ROOT, 'AppMenuButton.vue'), 'utf8')
    expect(menu).toMatch(
      /\.app-menu-button__trigger--icon-only\.app-menu-button__trigger--outlined\s*\{[^}]*color:\s*var\(--accent\)/s
    )
  })

  it('全仓扫描：icon 选择器 color 禁止中性 token / 裸色值', () => {
    const fails = scanIconAccentViolations()
    expect(fails, fails.join('\n')).toEqual([])
  })

  it('豁免清单非空且含听写取消 / danger / Toast 语义', () => {
    const reasons = EXEMPT_SELECTOR_REASONS.map(r => r.reason).join('|')
    expect(reasons).toMatch(/听写取消/)
    expect(reasons).toMatch(/danger/)
    expect(reasons).toMatch(/Toast/)
  })
})
