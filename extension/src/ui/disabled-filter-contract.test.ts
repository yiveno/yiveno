/**
 * 禁用态蒙版滤镜防复发门禁（批 V5.1 · 设计标准 §2.4 / token 表）。
 * 禁止 disabled 样式换中性色 token 或写裸透明度；必须走 `--disabled-filter`。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const SRC_ROOT = join(import.meta.dirname, '..')
const REPO_ROOT = join(SRC_ROOT, '../..')

/** 扫描根：扩展 UI + 官网 + design-tokens（探针未接 tokens，见豁免） */
const SCAN_ROOTS = [
  join(REPO_ROOT, 'extension/src'),
  join(REPO_ROOT, 'website/src'),
  join(REPO_ROOT, 'packages/design-tokens/css')
] as const

/**
 * 全文件豁免（逐项登记理由）：
 * - brand.css：定义 token 本身（校准注释含旧口径字面）
 * - packages/yiveno-probe/**：开发者探针控制台，未接 design-tokens，非产品面
 * - extension/src/dev/probe-console/**：同属开发者探针页，非产品面
 */
const EXEMPT_REL_PATHS = new Set(['packages/design-tokens/css/brand.css'])

const EXEMPT_PATH_PREFIXES = ['packages/yiveno-probe/', 'extension/src/dev/probe-console/'] as const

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

/** 粗解析顶层规则（够门禁用；不处理 @media 嵌套外的深度） */
function parseRules(css: string): CssRule[] {
  const rules: CssRule[] = []
  // 去注释，避免注释字面误入选择器
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  // 展开 @media 块内容一并扫描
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

function isDisabledSelector(selector: string): boolean {
  // 去掉 :not(:disabled) / :not(.…--disabled) 后再判定，避免误伤 hover 等
  const stripped = selector
    .replace(/:not\(\s*:disabled\s*\)/g, '')
    .replace(/:not\(\s*\.[^)]*--disabled[^)]*\)/g, '')
    .replace(/:not\([^)]*:disabled[^)]*\)/g, '')
  return (
    /:disabled\b/.test(stripped) ||
    /\[aria-disabled=['"]true['"]\]/.test(stripped) ||
    /(?:^|[\s,.>+~])[\w-]*--disabled(?=[\s,.:[{]|$)/.test(stripped)
  )
}

function isVisualDisabledBody(body: string): boolean {
  return /(?:^|;)\s*(?:color|background|background-color|opacity|filter|border-color)\s*:/m.test(
    body
  )
}

function isCursorOnly(body: string): boolean {
  const decls = body
    .split(';')
    .map(s => s.trim())
    .filter(Boolean)
  return decls.length > 0 && decls.every(d => /^cursor\s*:/.test(d))
}

function assertDisabledRuleOk(rel: string, rule: CssRule): string[] {
  const fails: string[] = []
  const { selector, body } = rule

  if (!/filter:\s*var\(--disabled-filter\)/.test(body)) {
    fails.push(`${rel} :: ${selector} → 缺 filter: var(--disabled-filter)`)
  }
  if (/color:\s*var\(--on-surface-muted\)/.test(body)) {
    fails.push(`${rel} :: ${selector} → 禁止 disabled 换 --on-surface-muted`)
  }
  if (/background(?:-color)?:\s*var\(--surface-chrome\)/.test(body)) {
    fails.push(`${rel} :: ${selector} → 禁止 disabled 换 --surface-chrome`)
  }
  if (/(?:^|;)\s*opacity\s*:/m.test(body)) {
    fails.push(`${rel} :: ${selector} → 禁止 disabled 写 opacity 属性（须走滤镜 token）`)
  }
  if (/var\(--disabled-opacity\)/.test(body)) {
    fails.push(`${rel} :: ${selector} → 禁止直接消费 --disabled-opacity`)
  }
  return fails
}

function isExemptPath(rel: string): boolean {
  if (EXEMPT_REL_PATHS.has(rel)) {
    return true
  }
  return EXEMPT_PATH_PREFIXES.some(prefix => rel.startsWith(prefix))
}

function scanDisabledViolations(): string[] {
  const files: string[] = []
  for (const root of SCAN_ROOTS) {
    walkFiles(root, files)
  }
  const fails: string[] = []
  for (const abs of files) {
    const rel = toRepoRel(abs)
    if (isExemptPath(rel)) {
      continue
    }
    if (rel.includes('.test.') || rel.endsWith('.d.ts')) {
      continue
    }
    const source = readFileSync(abs, 'utf8')
    const css = extractStyleBodies(source, abs)
    if (!css.trim()) {
      continue
    }
    for (const rule of parseRules(css)) {
      if (!isDisabledSelector(rule.selector)) {
        continue
      }
      // 仅 cursor 的 :disabled（滤镜在外壳）放行
      if (isCursorOnly(rule.body)) {
        continue
      }
      if (!isVisualDisabledBody(rule.body)) {
        continue
      }
      fails.push(...assertDisabledRuleOk(rel, rule))
    }
  }
  return fails
}

describe('disabled-filter 契约（批 V5.1）', () => {
  it('token 定义：--disabled-filter = opacity(0.55) saturate(0.65)', () => {
    const brand = readFileSync(join(REPO_ROOT, 'packages/design-tokens/css/brand.css'), 'utf8')
    expect(brand).toMatch(/--disabled-filter:\s*opacity\(0\.55\)\s+saturate\(0\.65\)/)
    // 校准分量已内联进 filter；禁止再挂独立校准常量 token
    expect(brand).not.toMatch(/--disabled-opacity\s*:/)
    expect(brand).not.toMatch(/--disabled-saturate\s*:/)
  })

  it('红探针：中性灰 / 裸 opacity 应判违规', () => {
    const evilChrome = {
      selector: '.x:disabled',
      body: 'color: var(--on-surface-muted); background: var(--surface-chrome);'
    }
    const evilOpacity = {
      selector: '.y:disabled',
      body: 'opacity: 0.5; cursor: not-allowed;'
    }
    const evilTokenOpacity = {
      selector: '.z--disabled',
      body: 'opacity: var(--disabled-opacity);'
    }
    expect(assertDisabledRuleOk('probe.vue', evilChrome).length).toBeGreaterThan(0)
    expect(assertDisabledRuleOk('probe.vue', evilOpacity).length).toBeGreaterThan(0)
    expect(assertDisabledRuleOk('probe.vue', evilTokenOpacity).length).toBeGreaterThan(0)
  })

  it('绿探针：filter token 通过', () => {
    const good = {
      selector: '.ok:disabled',
      body: 'filter: var(--disabled-filter); cursor: not-allowed;'
    }
    expect(assertDisabledRuleOk('probe.vue', good)).toEqual([])
  })

  it('全仓扫描：disabled / aria-disabled / --disabled 视觉块须走滤镜 token', () => {
    const fails = scanDisabledViolations()
    expect(fails, fails.join('\n')).toEqual([])
  })

  it('原语锚点：AppIconButton / AppButton / AppMenuButton 使用滤镜', () => {
    for (const name of ['AppIconButton.vue', 'AppButton.vue', 'AppMenuButton.vue'] as const) {
      const src = readFileSync(join(import.meta.dirname, name), 'utf8')
      expect(src).toMatch(/filter:\s*var\(--disabled-filter\)/)
      expect(src).not.toMatch(/opacity:\s*var\(--disabled-opacity\)/)
    }
  })
})
