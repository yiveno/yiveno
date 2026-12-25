/**
 * SL-3：注入面样式字符串契约——对三大 COMPONENT_CSS 常量跑 extension stylelint
 *（含 SL-1 系统色 / SL-2 间距字阶）。红绿探针走临时文件（不留仓）。
 *
 * 注：历史名 REGION_CAPTURE_TOKEN_STYLE 已收敛为 REGION_CAPTURE_COMPONENT_CSS。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

import { REGION_CAPTURE_COMPONENT_CSS } from '@/content/selection-toolbar/region-capture'
import { SELECTION_TOOLBAR_COMPONENT_CSS } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'
import { VOICE_FEEDBACK_BANNER_COMPONENT_CSS } from '@/content/selection-toolbar/voice-feedback-banner'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const EXT_DIR = join(REPO_ROOT, 'extension')

/**
 * 注入面无法用 token、且 stylelint 亦不拦的几何例外（触控目标 / 层叠 / 视口钳制）。
 * 若 stylelint 硬命中须修或升本表并写理由；本批清零后无 stylelint 豁免条。
 */
export const SL3_GEOMETRY_ALLOWLIST = [
  {
    source: 'VOICE_FEEDBACK_BANNER_COMPONENT_CSS',
    pattern: 'width|height|min-width|min-height: 28px',
    reason: '关闭钮触控目标 ≥28px（对齐 Toast / AUD-18）；非 spacing 属性，SL-2 不锁'
  },
  {
    source: 'VOICE_FEEDBACK_BANNER_COMPONENT_CSS / SELECTION_TOOLBAR_COMPONENT_CSS',
    pattern: 'max-width: min(…px, calc(100vw - …))',
    reason: '视口钳制几何；非 spacing token 语义'
  }
] as const

function runStylelintOnCss(css: string): { status: number; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), 'yiveno-sl3-'))
  const file = join(dir, 'inject-probe.css')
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
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? ''
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const INJECT_CSS = [
  { name: 'SELECTION_TOOLBAR_COMPONENT_CSS', css: SELECTION_TOOLBAR_COMPONENT_CSS },
  { name: 'VOICE_FEEDBACK_BANNER_COMPONENT_CSS', css: VOICE_FEEDBACK_BANNER_COMPONENT_CSS },
  {
    name: 'REGION_CAPTURE_COMPONENT_CSS',
    css: REGION_CAPTURE_COMPONENT_CSS
  }
] as const

describe('SL-3 注入面样式 stylelint 契约', () => {
  it('几何 allowlist 每条有理由', () => {
    expect(SL3_GEOMETRY_ALLOWLIST.length).toBeGreaterThan(0)
    for (const row of SL3_GEOMETRY_ALLOWLIST) {
      expect(row.reason.trim().length).toBeGreaterThan(8)
    }
  })

  for (const entry of INJECT_CSS) {
    it(`${entry.name} 通过 extension stylelint（含 SL-1/SL-2）`, () => {
      expect(entry.css.trim().length).toBeGreaterThan(20)
      const result = runStylelintOnCss(entry.css)
      const out = `${result.stdout}\n${result.stderr}`
      expect(result.status, out).toBe(0)
    })
  }

  it('红灯：gap 字面量 10px 被 SL-2 拦', () => {
    const bad = `
.banner {
  gap: 10px;
  color: var(--on-surface);
}
`
    const result = runStylelintOnCss(bad)
    const out = `${result.stdout}\n${result.stderr}`
    expect(result.status).not.toBe(0)
    expect(out).toMatch(/token-lock-spacing-radius-font|10px/)
  })

  it('绿灯：gap 使用 space token 通过', () => {
    const good = `
.banner {
  gap: var(--space-xs);
  color: var(--on-surface);
}
`
    const result = runStylelintOnCss(good)
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0)
  })

  it('F-12：注入面走 Top Layer（:popover-open），禁 2147483646/7 拼杀', () => {
    for (const entry of INJECT_CSS) {
      expect(entry.css, entry.name).toMatch(/:host\(:popover-open\)/)
      expect(entry.css, entry.name).not.toMatch(/214748364[67]/)
    }
  })
})
