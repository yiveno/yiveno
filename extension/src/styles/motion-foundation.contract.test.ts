/**
 * motion-foundation-converge 契约：
 * - z 六档严格单调
 * - 裸缓动 / 裸 z 为零
 * - 扩展全局 reduced-motion 含 delay 0s
 * - stylelint 红探针（裸缓动 / 裸 z / 布局 transition / 未知时长）
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { spawnSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '../../..')
const EXT_DIR = join(REPO_ROOT, 'extension')
const BRAND = join(REPO_ROOT, 'packages/design-tokens/css/brand.css')
const MOTION = join(REPO_ROOT, 'packages/design-tokens/css/motion.css')
const EXT_UI = join(REPO_ROOT, 'extension/src/styles/extension-ui.css')

const SCAN_ROOTS = [
  join(REPO_ROOT, 'extension/src'),
  join(REPO_ROOT, 'website/src'),
  join(REPO_ROOT, 'packages/design-tokens/css')
] as const

const EXEMPT_REL = new Set([
  'packages/design-tokens/css/brand.css',
  'packages/design-tokens/css/motion.css'
])

const Z_ORDER = [
  '--z-base',
  '--z-sticky',
  '--z-dropdown',
  '--z-modal',
  '--z-popover',
  '--z-toast'
] as const

const BARE_EASING_RE = /(?<![a-zA-Z0-9_-])(ease|ease-in|ease-out|ease-in-out)(?![a-zA-Z0-9_-])/g

const BARE_Z_RE = /z-index\s*:\s*(-?\d+)\s*;/g

function walkVueCss(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkVueCss(full, out)
      continue
    }
    if (/\.(vue|css)$/.test(name) && !name.includes('.test.')) out.push(full)
  }
}

function runStylelintOnCss(css: string): { status: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), 'yiveno-motion-'))
  const file = join(dir, 'probe.css')
  writeFileSync(file, css, 'utf8')
  try {
    const result = spawnSync(
      'bunx',
      [
        'stylelint',
        file,
        '--config',
        join(EXT_DIR, 'stylelint.config.js'),
        '--formatter',
        'string'
      ],
      { cwd: EXT_DIR, encoding: 'utf8', env: process.env }
    )
    return {
      status: result.status ?? 1,
      out: `${result.stdout ?? ''}\n${result.stderr ?? ''}`
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('motion-foundation 契约', () => {
  it('z-index 六档严格单调 base<sticky<dropdown<modal<popover<toast', () => {
    const brand = readFileSync(BRAND, 'utf8')
    const values: number[] = []
    for (const name of Z_ORDER) {
      const m = brand.match(new RegExp(`${name.replace(/-/g, '\\-')}\\s*:\\s*(-?\\d+)\\s*;`))
      expect(m, `缺 ${name}`).toBeTruthy()
      values.push(Number(m![1]))
    }
    for (let i = 1; i < values.length; i++) {
      expect(values[i], `${Z_ORDER[i]} 须 > ${Z_ORDER[i - 1]}`).toBeGreaterThan(values[i - 1]!)
    }
  })

  it('motion.css 闭集：10 时长 + 4 缓动 + yiveno-spin', () => {
    const motion = readFileSync(MOTION, 'utf8')
    for (const name of [
      '--motion-duration-fast',
      '--motion-duration-short',
      '--motion-duration-panel',
      '--motion-duration-medium',
      '--motion-duration-slow',
      '--motion-duration-spin',
      '--motion-duration-pulse',
      '--motion-duration-shimmer',
      '--motion-duration-breathe',
      '--motion-stagger-step',
      '--motion-easing-standard',
      '--motion-easing-emphasized',
      '--motion-easing-symmetric',
      '--motion-easing-linear'
    ]) {
      expect(motion).toContain(`${name}:`)
    }
    expect(motion).toMatch(/@keyframes\s+yiveno-spin/)
    expect(motion).not.toMatch(/--motion-duration-(fade|skel|sheen|demo|enter|exit|pop|ink)\b/)
  })

  it('扩展全局 reduced-motion 含 delay 0s', () => {
    const css = readFileSync(EXT_UI, 'utf8')
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/)
    expect(css).toMatch(/transition-delay:\s*0s\s*!important/)
    expect(css).toMatch(/animation-delay:\s*0s\s*!important/)
  })

  it('产品面裸缓动关键字为零', () => {
    const files: string[] = []
    for (const root of SCAN_ROOTS) walkVueCss(root, files)
    const hits: string[] = []
    for (const abs of files) {
      const rel = relative(REPO_ROOT, abs)
      if (EXEMPT_REL.has(rel)) continue
      const text = readFileSync(abs, 'utf8')
      // 只扫 style 块近似：整文件亦可；排除 linear-gradient / 注释行外的关键字
      const lines = text.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!
        if (
          line.includes('linear-gradient') ||
          line.trimStart().startsWith('*') ||
          line.trimStart().startsWith('//')
        ) {
          continue
        }
        if (line.includes('--ease-out') && line.includes('@deprecated')) continue
        BARE_EASING_RE.lastIndex = 0
        if (BARE_EASING_RE.test(line)) {
          // 跳过 JS 标识符误伤（release 等已由负向断言挡住）
          hits.push(`${rel}:${i + 1}:${line.trim()}`)
        }
      }
    }
    expect(hits, hits.join('\n')).toEqual([])
  })

  it('产品面裸数字 z-index 为零', () => {
    const files: string[] = []
    for (const root of SCAN_ROOTS) walkVueCss(root, files)
    const hits: string[] = []
    for (const abs of files) {
      const rel = relative(REPO_ROOT, abs)
      if (EXEMPT_REL.has(rel)) continue
      const text = readFileSync(abs, 'utf8')
      BARE_Z_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = BARE_Z_RE.exec(text))) {
        hits.push(`${rel}: z-index ${m[1]}`)
      }
    }
    expect(hits, hits.join('\n')).toEqual([])
  })

  it('红探针：裸缓动 / 裸 z / 布局 transition / 未知时长 被拦', () => {
    const bareEase = runStylelintOnCss(`.x { transition: opacity 150ms ease-out; }`)
    expect(bareEase.status, bareEase.out).not.toBe(0)
    expect(bareEase.out).toMatch(/no-bare-motion-easing|token-lock-motion-duration/)

    const bareZ = runStylelintOnCss(`.x { z-index: 9; }`)
    expect(bareZ.status, bareZ.out).not.toBe(0)
    expect(bareZ.out).toMatch(/no-bare-z-index/)

    const layout = runStylelintOnCss(
      `.x { transition: max-width var(--motion-duration-panel) var(--motion-easing-standard); }`
    )
    expect(layout.status, layout.out).not.toBe(0)
    expect(layout.out).toMatch(/no-layout-transition/)

    const unknownDur = runStylelintOnCss(
      `.x { transition: opacity var(--motion-duration-fade) var(--motion-easing-standard); }`
    )
    expect(unknownDur.status, unknownDur.out).not.toBe(0)
    expect(unknownDur.out).toMatch(/token-lock-motion-duration/)
  })

  it('绿灯：合法 token + 白名单布局 transition 通过', () => {
    const good = runStylelintOnCss(`
.x {
  transition: opacity var(--motion-duration-short) var(--motion-easing-standard);
}

/* layout-transition 白名单：探针 */
.y {
  transition: max-width var(--motion-duration-panel) var(--motion-easing-standard);
}
`)
    expect(good.status, good.out).toBe(0)
  })
})
