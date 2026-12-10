/**
 * G-5：遮罩类样式禁 var(--on-surface) / var(--ink)，须 --overlay-scrim。
 * 红绿探针走 stylelint 临时文件（不留仓）；全仓扫描复用规则选择器口径。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const EXT_DIR = join(REPO_ROOT, 'extension')

function runStylelintOnTempCss(css: string): { status: number; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), 'yiveno-g5-'))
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
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? ''
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('G-5 遮罩色 --overlay-scrim', () => {
  it('红灯：.modal-overlay 用 --on-surface 被拦', () => {
    const bad = `
.modal-overlay {
  background: color-mix(in srgb, var(--on-surface) 45%, transparent);
}
`
    const result = runStylelintOnTempCss(bad)
    const out = `${result.stdout}\n${result.stderr}`
    expect(result.status).not.toBe(0)
    expect(out).toMatch(/no-on-surface-overlay|overlay-scrim/)
  })

  it('绿灯：.modal-overlay 用 --overlay-scrim 通过', () => {
    const good = `
.modal-overlay {
  background: var(--overlay-scrim);
}
`
    const result = runStylelintOnTempCss(good)
    expect(result.status).toBe(0)
  })
})
