/**
 * 设备行「本设备」徽章契约：Accent 浅底 token 语言 + 仅 isCurrent 接线。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const settingsDir = import.meta.dirname

describe('settings 设备本设备徽章契约', () => {
  it('徽章 CSS：caption + radius-full + accent 浅底；名截断、徽章不缩', () => {
    const css = readFileSync(resolve(settingsDir, 'settings-panel.css'), 'utf8')

    expect(css).toMatch(/\.settings-device-row__name\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(css).toMatch(/\.settings-device-row__name-text\s*\{[\s\S]*?flex:\s*0\s+1\s+auto/)
    expect(css).toMatch(/\.settings-device-row__name-text\s*\{[\s\S]*?min-width:\s*0/)
    // 禁止名撑满把徽章顶到行尾
    expect(css).not.toMatch(/\.settings-device-row__name-text\s*\{[^}]*flex:\s*1\b/)
    expect(css).toMatch(/\.settings-device-row__badge\s*\{[\s\S]*?flex-shrink:\s*0/)
    expect(css).toMatch(
      /\.settings-device-row__badge\s*\{[\s\S]*?padding:\s*var\(--space-2xs\)\s+var\(--space-xs\)/
    )
    expect(css).toMatch(
      /\.settings-device-row__badge\s*\{[\s\S]*?font-size:\s*var\(--text-caption\)/
    )
    expect(css).toMatch(
      /\.settings-device-row__badge\s*\{[\s\S]*?border-radius:\s*var\(--radius-full\)/
    )
    expect(css).toMatch(/\.settings-device-row__badge\s*\{[\s\S]*?color:\s*var\(--accent\)/)
    expect(css).toMatch(
      /\.settings-device-row__badge\s*\{[\s\S]*?background:\s*var\(--surface-accent-soft\)/
    )
    // 灰字伪徽章已拆除（限定本规则块，勿跨后续选择器）
    expect(css).not.toMatch(
      /\.settings-device-row__badge\s*\{[^}]*color:\s*var\(--on-surface-muted\)/
    )
  })

  it('模板：v-if isCurrent + 复用 settings_account_devices_current，不另开键', () => {
    const vue = readFileSync(resolve(settingsDir, 'SettingsSectionPanels.vue'), 'utf8')

    expect(vue).toMatch(/v-if="device\.isCurrent"\s+class="settings-device-row__badge"/)
    expect(vue).toContain("t('settings_account_devices_current')")
    expect(vue).not.toMatch(/settings_account_devices_current_badge/)
  })
})
