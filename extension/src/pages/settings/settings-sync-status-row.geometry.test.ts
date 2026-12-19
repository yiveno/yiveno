/**
 * 同步状态行几何契约：文案左 | 条中 | 按钮右钉；与开关同右内边距；定高无 CLS。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(import.meta.dirname, 'settings-panel.css'), 'utf8')
const vue = readFileSync(resolve(import.meta.dirname, 'SettingsSectionPanels.vue'), 'utf8')

describe('settings-sync-status-row 几何契约', () => {
  it('单行 flex + align-items center + gap --space-md', () => {
    expect(css).toMatch(
      /\.settings-sync-status-row\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*gap:\s*var\(--space-md\)/s
    )
  })

  it('行高钉 40px；条出现/消失同高', () => {
    expect(css).toMatch(
      /\.settings-sync-status-row\s*\{[^}]*min-height:\s*40px[^}]*height:\s*40px/s
    )
  })

  it('进度条 max-width 走 --progress-inline-max-width（200px）', () => {
    expect(css).toContain('max-width: var(--progress-inline-max-width)')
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

  it('模板：文案 / 进度条 / refresh 为状态行直接子节点（无双列包裹）', () => {
    const rowMatch = vue.match(
      /data-testid="settings-sync-status-row"[\s\S]*?<\/div>\s*<p[\s\S]*?assetPreferenceMergeBlocked/
    )
    expect(rowMatch?.[0] ?? '').toContain('settings-sync-status-row__text')
    expect(rowMatch?.[0] ?? '').toContain('settings-sync-status-row__progress')
    expect(rowMatch?.[0] ?? '').toContain('settings-sync-status-row__refresh')
    expect(rowMatch?.[0] ?? '').not.toContain('settings-sync-status-row__main')
  })

  it('进行中仅 counted：:value + :sheen；同步行禁止 indeterminate', () => {
    expect(vue).toContain(':value="syncProgressBar.value"')
    expect(vue).toContain(':sheen="syncProgressBar.sheen"')
    const progressBlock =
      vue.match(/data-testid="settings-sync-progress"[\s\S]*?<\/AppLinearProgress>/)?.[0] ?? ''
    expect(progressBlock).not.toContain('indeterminate')
  })
})
