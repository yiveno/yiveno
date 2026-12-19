/**
 * 同步状态行几何契约：文案左 | spinner（同步中）| 按钮右钉；与开关同右内边距；定高无 CLS。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(import.meta.dirname, 'settings-panel.css'), 'utf8')
const vue = readFileSync(resolve(import.meta.dirname, 'SettingsSectionPanels.vue'), 'utf8')
const EXT_SRC = resolve(import.meta.dirname, '../..')
const SYNC_STATUS_VIEW = resolve(EXT_SRC, 'core/identity/sync-status-view.ts')

/** 呈现层禁 continuum / countedMeter 字样（引擎侧 continuum 文件不在扫描范围）。 */
const PRESENTATION_CONTINUUM_LEAK_RE =
  /\b(?:SYNC_PROGRESS_CONTINUUM_SCALE|countedMeter|resolveSyncProgressMeter)\b/

function walkPresentationSources(dir: string, out: string[]): void {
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
      walkPresentationSources(full, out)
      continue
    }
    if (/\.(vue|ts)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
}

function findPresentationContinuumLeaks(): string[] {
  const files: string[] = []
  walkPresentationSources(join(EXT_SRC, 'pages'), files)
  if (existsSync(SYNC_STATUS_VIEW)) {
    files.push(SYNC_STATUS_VIEW)
  }
  const violations: string[] = []
  for (const abs of files) {
    const text = readFileSync(abs, 'utf8')
    if (PRESENTATION_CONTINUUM_LEAK_RE.test(text)) {
      violations.push(relative(EXT_SRC, abs).replaceAll('\\', '/'))
    }
  }
  return violations
}

describe('settings-sync-status-row 几何契约', () => {
  it('单行 flex + align-items center + gap --space-md', () => {
    expect(css).toMatch(
      /\.settings-sync-status-row\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*gap:\s*var\(--space-md\)/s
    )
  })

  it('行高钉 40px；spinner 出现/消失同高', () => {
    expect(css).toMatch(
      /\.settings-sync-status-row\s*\{[^}]*min-height:\s*40px[^}]*height:\s*40px/s
    )
  })

  it('无进度条槽；spinner 为 flex 0 0 auto', () => {
    expect(css).not.toContain('settings-sync-status-row__progress')
    expect(css).toContain('.settings-sync-status-row__spinner')
    expect(css).not.toContain('settings-sync-status-row__main')
  })

  it('立即同步按钮 margin-left:auto 钉右；盒 32×32；focus inset', () => {
    const block =
      css.match(
        /\.settings-sync-status-row\s+\.app-icon-button\.settings-sync-status-row__refresh\s*\{[^}]*\}/
      )?.[0] ?? ''
    expect(block).toContain('margin-left: auto')
    expect(block).toContain('width: 32px')
    expect(block).toContain('height: 32px')
    expect(css).toMatch(/outline-offset:\s*-2px/)
  })

  it('状态行与 toggle 同右内边距 --space-md；文案不 ellipsis 截断', () => {
    expect(css).toMatch(
      /\.settings-group__status\.settings-sync-status-row\s*\{[^}]*padding-inline:\s*var\(--space-md\)/s
    )
    expect(css).toMatch(
      /\.settings-toggle\s*\{[^}]*padding:\s*var\(--space-sm\)\s+var\(--space-md\)/s
    )
    const textBlock = css.match(/\.settings-sync-status-row__text\s*\{[^}]*\}/)?.[0] ?? ''
    expect(textBlock).toContain('flex: 0 0 auto')
    expect(textBlock).not.toContain('text-overflow: ellipsis')
  })

  it('模板：文案 / spinner / refresh 为状态行直接子节点（无进度条）', () => {
    const rowMatch = vue.match(
      /data-testid="settings-sync-status-row"[\s\S]*?<\/div>\s*<p[\s\S]*?assetPreferenceMergeBlocked/
    )
    expect(rowMatch?.[0] ?? '').toContain('settings-sync-status-row__text')
    expect(rowMatch?.[0] ?? '').toContain('settings-sync-status-row__spinner')
    expect(rowMatch?.[0] ?? '').toContain('settings-sync-status-row__refresh')
    expect(rowMatch?.[0] ?? '').not.toContain('settings-sync-progress')
    expect(rowMatch?.[0] ?? '').not.toContain('AppLinearProgress')
    expect(rowMatch?.[0] ?? '').not.toContain('settings-sync-status-row__main')
  })

  it('同步中仅 AppSpinner；禁止 indeterminate / 进度条', () => {
    expect(vue).toContain('data-testid="settings-sync-spinner"')
    expect(vue).toContain('v-if="syncStatusView.kind === \'running\'"')
    expect(vue).not.toContain('settings-sync-progress')
    expect(vue).not.toContain('syncProgressBar')
  })

  it('呈现层（pages + sync-status-view）禁 continuum / countedMeter 字样', () => {
    expect(findPresentationContinuumLeaks()).toEqual([])
  })
})
