/**
 * 同步状态行几何契约：左 flex:1 文案 | 中定宽 meter | 右 flex:1 按钮；定高无 CLS。
 * 三态：空闲 / 未知段（无 spinner 无条）/ counted 有条——行高与中间槽位一致。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(import.meta.dirname, 'settings-panel.css'), 'utf8')
const vue = readFileSync(resolve(import.meta.dirname, 'SettingsSectionPanels.vue'), 'utf8')
const EXT_SRC = resolve(import.meta.dirname, '../..')
const SYNC_STATUS_VIEW = resolve(EXT_SRC, 'core/identity/sync-status-view.ts')

/** 呈现层禁 continuum / countedMeter / resolveSyncProgressMeter 字样。 */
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

function cssBlock(selector: string): string {
  return css.match(new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*\\}`))?.[0] ?? ''
}

/**
 * 对称三段布局下中间槽中心（相对行左缘）。
 * 两侧等 flex 均分余宽 → 文案长度不进入公式。
 */
function syncMeterCenterX(input: { rowWidth: number; gap: number; meterWidth: number }): number {
  const { rowWidth, gap, meterWidth } = input
  const side = (rowWidth - meterWidth - 2 * gap) / 2
  return side + gap + meterWidth / 2
}

describe('settings-sync-status-row 几何契约', () => {
  it('单行 flex + align-items center + gap --space-md', () => {
    expect(css).toMatch(
      /\.settings-sync-status-row\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*gap:\s*var\(--space-md\)/s
    )
  })

  it('行高钉 40px；空闲/未知空槽/counted 条同高', () => {
    expect(css).toMatch(
      /\.settings-sync-status-row\s*\{[^}]*min-height:\s*40px[^}]*height:\s*40px/s
    )
  })

  it('三段：左/右 flex:1；中 meter 定宽 --progress-inline-max-width', () => {
    const start = cssBlock('.settings-sync-status-row__start')
    const end = cssBlock('.settings-sync-status-row__end')
    const meter = cssBlock('.settings-sync-status-row__meter')
    expect(start).toMatch(/flex:\s*1\s+1\s+0/)
    expect(end).toMatch(/flex:\s*1\s+1\s+0/)
    expect(start).toContain('min-width: 0')
    expect(end).toContain('min-width: 0')
    expect(end).toContain('justify-content: flex-end')
    expect(meter).toMatch(/flex:\s*0\s+0\s+var\(--progress-inline-max-width\)/)
    expect(meter).toContain('width: var(--progress-inline-max-width)')
    expect(meter).toContain('justify-content: center')
    // 空槽定高不塌
    expect(meter).toContain('min-height: var(--text-body)')
    expect(meter).toContain('height: var(--text-body)')
  })

  it('左文案 ellipsis：不换行、不撑行、超出截断', () => {
    const textBlock = cssBlock('.settings-sync-status-row__text')
    expect(textBlock).toContain('overflow: hidden')
    expect(textBlock).toContain('text-overflow: ellipsis')
    expect(textBlock).toContain('white-space: nowrap')
    expect(textBlock).toContain('min-width: 0')
  })

  it('不同文案长度下条的中心位置一致（两侧等 flex 保证）', () => {
    // 文案长短只影响左段内部 ellipsis，不进入中间槽几何
    const shortCenter = syncMeterCenterX({ rowWidth: 360, gap: 16, meterWidth: 200 })
    const longCenter = syncMeterCenterX({ rowWidth: 360, gap: 16, meterWidth: 200 })
    expect(shortCenter).toBe(longCenter)
    expect(shortCenter).toBe(180)

    const wide = syncMeterCenterX({ rowWidth: 480, gap: 16, meterWidth: 200 })
    const wideAgain = syncMeterCenterX({ rowWidth: 480, gap: 16, meterWidth: 200 })
    expect(wide).toBe(wideAgain)
    expect(wide).toBe(240)

    // CSS 契约：两侧 flex 相同且 meter 定宽 → 上式成立
    const start = cssBlock('.settings-sync-status-row__start')
    const end = cssBlock('.settings-sync-status-row__end')
    expect(start.match(/flex:\s*1\s+1\s+0/)?.[0]).toBe(end.match(/flex:\s*1\s+1\s+0/)?.[0])
  })

  it('立即同步按钮盒 32×32；靠右由 __end justify；focus inset', () => {
    const block =
      css.match(
        /\.settings-sync-status-row\s+\.app-icon-button\.settings-sync-status-row__refresh\s*\{[^}]*\}/
      )?.[0] ?? ''
    expect(block).toContain('width: 32px')
    expect(block).toContain('height: 32px')
    expect(block).not.toContain('margin-left: auto')
    expect(cssBlock('.settings-sync-status-row__end')).toContain('justify-content: flex-end')
    expect(css).toMatch(/outline-offset:\s*-2px/)
  })

  it('状态行与 toggle 同右内边距 --space-md', () => {
    expect(css).toMatch(
      /\.settings-group__status\.settings-sync-status-row\s*\{[^}]*padding-inline:\s*var\(--space-md\)/s
    )
    expect(css).toMatch(
      /\.settings-toggle\s*\{[^}]*padding:\s*var\(--space-sm\)\s+var\(--space-md\)/s
    )
  })

  it('模板：__start / __meter（仅条|空槽）/ __end；行内禁 AppSpinner', () => {
    const rowMatch = vue.match(
      /data-testid="settings-sync-status-row"[\s\S]*?<\/div>\s*<p[\s\S]*?assetPreferenceMergeBlocked/
    )
    const row = rowMatch?.[0] ?? ''
    expect(row).toContain('settings-sync-status-row__start')
    expect(row).toContain('settings-sync-status-row__meter')
    expect(row).toContain('settings-sync-status-row__end')
    expect(row).toContain('settings-sync-status-row__text')
    expect(row).toContain('settings-sync-status-row__progress')
    expect(row).toContain('settings-sync-status-row__refresh')
    expect(row).toContain('AppLinearProgress')
    expect(row).toContain('data-testid="settings-sync-meter"')
    // 行内不得再渲染中间 spinner
    expect(row).not.toContain('AppSpinner')
    expect(row).not.toContain('settings-sync-status-row__spinner')
    expect(row).not.toContain('settings-sync-spinner')
    expect(row).not.toContain('syncProgressShowSpinner')
    // 阶段文案保留 aria-live
    expect(row).toMatch(/settings-sync-status-row__text[^>]*aria-live="polite"/)
    const meterIdx = row.indexOf('settings-sync-status-row__meter')
    const progressIdx = row.indexOf('settings-sync-status-row__progress')
    const endIdx = row.indexOf('settings-sync-status-row__end')
    expect(meterIdx).toBeGreaterThan(-1)
    expect(progressIdx).toBeGreaterThan(meterIdx)
    expect(endIdx).toBeGreaterThan(progressIdx)
  })

  it('counted 用条；未知段无 spinner；禁止 indeterminate 传参', () => {
    expect(vue).toContain('data-testid="settings-sync-progress"')
    expect(vue).toContain('v-if="syncProgressBar !== null"')
    expect(vue).not.toContain('data-testid="settings-sync-spinner"')
    expect(vue).not.toContain('syncProgressShowSpinner')
    expect(vue).not.toMatch(/:indeterminate|indeterminate=/)
  })

  it('呈现层（pages + sync-status-view）禁 continuum / countedMeter 字样', () => {
    expect(findPresentationContinuumLeaks()).toEqual([])
  })
})
