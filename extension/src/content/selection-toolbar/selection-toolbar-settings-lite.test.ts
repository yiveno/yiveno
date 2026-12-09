import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SELECTION_TOOLBAR_ENABLED,
  readAccentPreference,
  readColorModePreference,
  readSelectionToolbarEnabled,
  readUiLocalePreference,
  resolveSelectionToolbarColorScheme,
  resolveSelectionToolbarLocale
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'

describe('selection-toolbar-settings-lite', () => {
  it('缺省 / 非法 → 浮层默认开', () => {
    expect(readSelectionToolbarEnabled(undefined)).toBe(DEFAULT_SELECTION_TOOLBAR_ENABLED)
    expect(readSelectionToolbarEnabled(null)).toBe(true)
    expect(readSelectionToolbarEnabled({})).toBe(true)
    expect(readSelectionToolbarEnabled({ selectionToolbarEnabled: false })).toBe(false)
  })

  it('locale 偏好解析', () => {
    expect(readUiLocalePreference(undefined)).toBe('system')
    expect(readUiLocalePreference({ uiLocalePreference: 'zh_CN' })).toBe('zh_CN')
    expect(resolveSelectionToolbarLocale({ uiLocalePreference: 'en' }, 'zh-CN')).toBe('en')
    expect(resolveSelectionToolbarLocale({ uiLocalePreference: 'system' }, 'zh-CN')).toBe('zh_CN')
  })

  it('颜色模式：缺省 system；light/dark 强制覆盖媒体', () => {
    expect(readColorModePreference(undefined)).toBe('system')
    expect(readColorModePreference({})).toBe('system')
    expect(readColorModePreference({ colorModePreference: 'dark' })).toBe('dark')
    expect(resolveSelectionToolbarColorScheme({ colorModePreference: 'light' }, true)).toBe('light')
    expect(resolveSelectionToolbarColorScheme({ colorModePreference: 'dark' }, false)).toBe('dark')
    expect(resolveSelectionToolbarColorScheme({ colorModePreference: 'system' }, true)).toBe('dark')
  })

  it('Accent：缺省 sage；合法预设可解析', () => {
    expect(readAccentPreference(undefined)).toBe('sage')
    expect(readAccentPreference({})).toBe('sage')
    expect(readAccentPreference({ accentPreference: 'violet' })).toBe('violet')
    expect(readAccentPreference({ accentPreference: 'custom' })).toBe('sage')
  })
})
