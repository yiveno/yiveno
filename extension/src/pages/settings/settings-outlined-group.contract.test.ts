/**
 * Settings 描边分组三修契约：组间距 token、label 不裁、右栏分区同源组件。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const uiDir = resolve(import.meta.dirname, '../../infrastructure/ui')
const settingsDir = import.meta.dirname

function readUi(name: string): string {
  return readFileSync(resolve(uiDir, name), 'utf8')
}

function readSettings(name: string): string {
  return readFileSync(resolve(settingsDir, name), 'utf8')
}

/** 右栏内容区分区标题（须全部走 AppOutlinedGroupLabel；漏项 = 未完成） */
const RIGHT_SECTION_LABEL_KEYS = [
  'settings_capture_group_save',
  'settings_capture_group_chrome_bookmarks',
  'settings_account_details_heading',
  'settings_account_devices_heading',
  'settings_usage_current_plan',
  'settings_usage_limits',
  'settings_usage_vault',
  'settings_data_group_adaptation',
  'settings_behavior_group_label',
  'settings_data_group_backup',
  'settings_data_group_remove',
  'settings_tab_help',
  'settings_tab_legal',
  'settings_reminders_group_capture_echo',
  'settings_reminders_group_voice_notification',
  'settings_language_legend',
  'settings_personalization_block_notes',
  'settings_personalization_block_understanding',
  'settings_personalization_block_export'
] as const

describe('Settings 描边分组契约（三修）', () => {
  it('组间距 token：--app-outlined-group-gap > 组内 --space-2xs；左右同吃', () => {
    const shared = readUi('app-outlined-group.css')
    const tabs = readUi('AppSectionTabs.vue')
    const panelCss = readSettings('settings-panel.css')

    expect(shared).toMatch(/--app-outlined-group-gap:\s*var\(--space-lg\)/)
    expect(tabs).toMatch(/gap:\s*var\(--app-outlined-group-gap\)/)
    expect(tabs).toMatch(
      /\.app-section-tabs--plain\s+\.app-section-tabs__group\s*\{[\s\S]*?gap:\s*var\(--space-2xs\)/
    )
    expect(panelCss).toMatch(
      /\.settings-card-stack\s*\{[\s\S]*?gap:\s*var\(--app-outlined-group-gap/
    )
  })

  it('label 不裁：嵌边 overhang 顶距 + sticky 栏不裁首组', () => {
    const shared = readUi('app-outlined-group.css')
    const tabs = readUi('AppSectionTabs.vue')
    const settingsPage = readSettings('Settings.vue')

    expect(shared).toMatch(/--app-outlined-group-label-overhang:\s*calc\(/)
    expect(tabs).toMatch(/padding:\s*var\(--app-outlined-group-label-overhang\)\s+0\s+0/)
    expect(settingsPage).toMatch(/overflow:\s*hidden\s+auto/)
    expect(settingsPage).toContain('--app-outlined-group-label-overhang')
  })

  it('右侧分区 label 同源组件：AppOutlinedGroupLabel 枚举无漏项；深色同构 --surface', () => {
    const shared = readUi('app-outlined-group.css')
    const panels = readSettings('SettingsSectionPanels.vue')
    const personalization = readSettings('SettingsPersonalizationPanel.vue')
    const combined = `${panels}\n${personalization}`

    expect(panels).toContain(
      "import AppOutlinedGroupLabel from '@/infrastructure/ui/AppOutlinedGroupLabel.vue'"
    )
    expect(personalization).toContain(
      "import AppOutlinedGroupLabel from '@/infrastructure/ui/AppOutlinedGroupLabel.vue'"
    )
    // label 背景取页面底色 token（深浅同构，禁写死色）
    expect(shared).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?background:\s*var\(--surface\)/)
    expect(shared).not.toMatch(/background:\s*#/)

    for (const key of RIGHT_SECTION_LABEL_KEYS) {
      // 组件内容槽内须出现该 key（允许换行 / tag="legend"）
      const wrapped = new RegExp(
        `<AppOutlinedGroupLabel[^>]*>\\s*(?:\\{\\{\\s*)?t\\('${key}'\\)`,
        'm'
      )
      expect(combined, `漏项分区标题 key=${key}`).toMatch(wrapped)
    }

    // 禁止残留旧 class 当分区标题
    expect(combined).not.toMatch(/class="settings-group__label"/)
    expect(combined).not.toMatch(/class="settings-language-legend"/)
  })

  it('底部圆角：右栏抬升底挂组框；卡透明不盖直角', () => {
    const panelCss = readSettings('settings-panel.css')
    expect(panelCss).toMatch(
      /\.settings-group\.app-outlined-group\s*\{[\s\S]*?background:\s*var\(--surface-raised\)/
    )
    expect(panelCss).toMatch(
      /\.settings-group\.app-outlined-group\s*>\s*\.settings-group__card\s*\{[\s\S]*?background:\s*transparent/
    )
    expect(panelCss).toMatch(
      /\.settings-group\.app-outlined-group\s*>\s*\.settings-group__card\s*\{[\s\S]*?border-radius:\s*0/
    )
  })

  it('字阶单调：分组标题 --text-body ≥ 行 label --text-body（同档 OK）；禁 caption 父级', () => {
    const shared = readUi('app-outlined-group.css')
    const panelCss = readSettings('settings-panel.css')

    expect(shared).toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?font-size:\s*var\(--text-body\)/
    )
    expect(shared).toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?font-weight:\s*var\(--font-weight-semibold\)/
    )
    expect(shared).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?letter-spacing:\s*0\.04em/)
    expect(shared).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?padding:\s*0\s+2px/)
    expect(shared).toMatch(/\.app-outlined-group__label\s*\{[\s\S]*?background:\s*var\(--surface\)/)
    expect(shared).not.toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?font-size:\s*var\(--text-caption\)/
    )
    expect(shared).not.toMatch(
      /\.app-outlined-group__label\s*\{[\s\S]*?font-size:\s*var\(--text-title\)/
    )
    expect(panelCss).toMatch(
      /\.settings-field-row__label\s*\{[\s\S]*?font-size:\s*var\(--text-body\)/
    )
  })
})
