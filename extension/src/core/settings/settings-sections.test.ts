import { describe, expect, it } from 'vitest'

import {
  buildSettingsSectionLocationSearch,
  DEFAULT_SETTINGS_SECTION,
  hasSettingsSectionInLocationSearch,
  parseSettingsSectionFromLocationSearch,
  resolveSettingsSectionTab,
  SETTINGS_SECTION_TABS
} from '@/core/settings/settings-sections'

describe('settings-sections', () => {
  it('默认分区为保存与导入，且侧栏顺序固定（三组十三栏）', () => {
    expect(DEFAULT_SETTINGS_SECTION).toBe('capture')
    expect(SETTINGS_SECTION_TABS.map(tab => tab.id)).toEqual([
      'account',
      'plan_usage',
      'sync',
      'capture',
      'ai',
      'personalization',
      'shortcuts',
      'appearance',
      'reminders',
      'language',
      'privacy',
      'data_management',
      'help_legal'
    ])
  })

  it('左栏分组标题挂在组内首栏：账户 / 应用 / 数据与支持', () => {
    expect(SETTINGS_SECTION_TABS.find(tab => tab.id === 'account')?.groupLabelKey).toBe(
      'settings_nav_group_account'
    )
    expect(SETTINGS_SECTION_TABS.find(tab => tab.id === 'capture')?.groupLabelKey).toBe(
      'settings_nav_group_app'
    )
    expect(SETTINGS_SECTION_TABS.find(tab => tab.id === 'privacy')?.groupLabelKey).toBe(
      'settings_nav_group_data_support'
    )
    expect(SETTINGS_SECTION_TABS.filter(tab => tab.groupLabelKey).map(tab => tab.id)).toEqual([
      'account',
      'capture',
      'privacy'
    ])
  })

  it('十三栏左栏图标单点映射齐全', () => {
    expect(SETTINGS_SECTION_TABS.map(tab => ({ id: tab.id, icon: tab.icon }))).toEqual([
      { id: 'account', icon: 'account_circle' },
      { id: 'plan_usage', icon: 'gauge' },
      { id: 'sync', icon: 'refresh' },
      { id: 'capture', icon: 'inbox' },
      { id: 'ai', icon: 'sparkles' },
      { id: 'personalization', icon: 'user' },
      { id: 'shortcuts', icon: 'keyboard' },
      { id: 'appearance', icon: 'contrast' },
      { id: 'reminders', icon: 'bell' },
      { id: 'language', icon: 'globe' },
      { id: 'privacy', icon: 'shield' },
      { id: 'data_management', icon: 'database' },
      { id: 'help_legal', icon: 'info' }
    ])
  })

  it('账户组三栏在前；应用组 capture→ai→personalization→…；数据组 privacy→data_management→help_legal', () => {
    const ids = SETTINGS_SECTION_TABS.map(tab => tab.id)
    expect(ids.indexOf('plan_usage')).toBe(ids.indexOf('account') + 1)
    expect(ids.indexOf('sync')).toBe(ids.indexOf('plan_usage') + 1)
    expect(ids.indexOf('ai')).toBe(ids.indexOf('capture') + 1)
    expect(ids.indexOf('personalization')).toBe(ids.indexOf('ai') + 1)
    expect(ids.indexOf('shortcuts')).toBe(ids.indexOf('personalization') + 1)
    expect(ids.indexOf('appearance')).toBe(ids.indexOf('shortcuts') + 1)
    expect(ids.indexOf('reminders')).toBe(ids.indexOf('appearance') + 1)
    expect(ids.indexOf('language')).toBe(ids.indexOf('reminders') + 1)
    expect(ids.indexOf('privacy')).toBe(ids.indexOf('language') + 1)
    expect(ids.indexOf('data_management')).toBe(ids.indexOf('privacy') + 1)
    expect(ids.indexOf('help_legal')).toBe(ids.indexOf('data_management') + 1)
  })

  it('resolveSettingsSectionTab 非法值回退保存与导入；兼容旧别名含 third_party', () => {
    expect(resolveSettingsSectionTab('shortcuts').id).toBe('shortcuts')
    expect(resolveSettingsSectionTab('appearance').id).toBe('appearance')
    expect(resolveSettingsSectionTab('account').id).toBe('account')
    expect(resolveSettingsSectionTab('plan_usage').id).toBe('plan_usage')
    expect(resolveSettingsSectionTab('sync').id).toBe('sync')
    expect(resolveSettingsSectionTab('account_sync').id).toBe('account')
    expect(resolveSettingsSectionTab('privacy').id).toBe('privacy')
    expect(resolveSettingsSectionTab('data_management').id).toBe('data_management')
    expect(resolveSettingsSectionTab('ai').id).toBe('ai')
    expect(resolveSettingsSectionTab('personalization').id).toBe('personalization')
    expect(resolveSettingsSectionTab('help_legal').id).toBe('help_legal')
    expect(resolveSettingsSectionTab('help').id).toBe('help_legal')
    expect(resolveSettingsSectionTab('legal').id).toBe('help_legal')
    expect(resolveSettingsSectionTab('data').id).toBe('data_management')
    // usage / third_party 别名仍指向保存与导入，不改指 plan_usage
    expect(resolveSettingsSectionTab('usage').id).toBe('capture')
    expect(resolveSettingsSectionTab('third_party').id).toBe('capture')
    expect(resolveSettingsSectionTab('nope').id).toBe('capture')
    expect(resolveSettingsSectionTab(undefined).id).toBe('capture')
  })

  it('parseSettingsSectionFromLocationSearch 从 query 恢复分区', () => {
    expect(parseSettingsSectionFromLocationSearch('?section=shortcuts')).toBe('shortcuts')
    expect(parseSettingsSectionFromLocationSearch('?section=appearance')).toBe('appearance')
    expect(parseSettingsSectionFromLocationSearch('?section=account_sync')).toBe('account')
    expect(parseSettingsSectionFromLocationSearch('?section=account')).toBe('account')
    expect(parseSettingsSectionFromLocationSearch('?section=plan_usage')).toBe('plan_usage')
    expect(parseSettingsSectionFromLocationSearch('?section=sync')).toBe('sync')
    expect(parseSettingsSectionFromLocationSearch('?section=privacy')).toBe('privacy')
    expect(parseSettingsSectionFromLocationSearch('?section=data_management')).toBe(
      'data_management'
    )
    expect(parseSettingsSectionFromLocationSearch('?section=personalization')).toBe(
      'personalization'
    )
    expect(parseSettingsSectionFromLocationSearch('?section=third_party')).toBe('capture')
    expect(parseSettingsSectionFromLocationSearch('?section=help')).toBe('help_legal')
    expect(parseSettingsSectionFromLocationSearch('?section=legal')).toBe('help_legal')
    expect(parseSettingsSectionFromLocationSearch('?section=help_legal')).toBe('help_legal')
    expect(parseSettingsSectionFromLocationSearch('?section=data')).toBe('data_management')
    expect(parseSettingsSectionFromLocationSearch('section=ai')).toBe('ai')
    expect(parseSettingsSectionFromLocationSearch('')).toBe('capture')
    expect(parseSettingsSectionFromLocationSearch('?section=nope')).toBe('capture')
  })

  it('hasSettingsSectionInLocationSearch 识别显式 section', () => {
    expect(hasSettingsSectionInLocationSearch('?section=sync')).toBe(true)
    expect(hasSettingsSectionInLocationSearch('?section=')).toBe(false)
    expect(hasSettingsSectionInLocationSearch('')).toBe(false)
  })

  it('buildSettingsSectionLocationSearch 默认保存与导入不写 section', () => {
    expect(buildSettingsSectionLocationSearch('capture')).toBe('')
    expect(buildSettingsSectionLocationSearch('shortcuts')).toBe('?section=shortcuts')
    expect(buildSettingsSectionLocationSearch('appearance')).toBe('?section=appearance')
    expect(buildSettingsSectionLocationSearch('account')).toBe('?section=account')
    expect(buildSettingsSectionLocationSearch('plan_usage')).toBe('?section=plan_usage')
    expect(buildSettingsSectionLocationSearch('sync')).toBe('?section=sync')
    expect(buildSettingsSectionLocationSearch('personalization')).toBe('?section=personalization')
    expect(buildSettingsSectionLocationSearch('data_management')).toBe('?section=data_management')
    expect(buildSettingsSectionLocationSearch('capture', '?section=ai&x=1')).toBe('?x=1')
  })
})
