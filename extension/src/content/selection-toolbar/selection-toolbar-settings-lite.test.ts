import { describe, expect, it } from 'vitest'

import {
  DEFAULT_CAPTURE_ECHO_ENABLED,
  DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE,
  DEFAULT_SELECTION_TOOLBAR_ENABLED,
  readAccentPreference,
  readCaptureEchoEnabled,
  readColorModePreference,
  readInterfaceAnimationPreference,
  readSelectionToolbarActions,
  readSelectionToolbarEnabled,
  readUiLocalePreference,
  resolveSelectionToolbarColorScheme,
  resolveSelectionToolbarLocale
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'

describe('selection-toolbar-settings-lite', () => {
  it('缺省 / 非法 → 浮层默认开；旧总开关 false → 关', () => {
    expect(readSelectionToolbarEnabled(undefined)).toBe(DEFAULT_SELECTION_TOOLBAR_ENABLED)
    expect(readSelectionToolbarEnabled(null)).toBe(true)
    expect(readSelectionToolbarEnabled({})).toBe(true)
    expect(readSelectionToolbarEnabled({ selectionToolbarEnabled: false })).toBe(false)
  })

  it('划选动作：默认 / 容错 / 全关保留 / 旧 enabled 迁移（无 Zod）', () => {
    expect(readSelectionToolbarActions(undefined)).toEqual(DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE)
    expect(readSelectionToolbarActions({})).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
    expect(
      readSelectionToolbarActions({
        selectionToolbarActions: [
          { id: 'note', visible: true },
          { id: 'copy', visible: true },
          { id: 'save', visible: false }
        ]
      })
    ).toEqual([
      { id: 'note', visible: true },
      { id: 'find', visible: true },
      { id: 'save', visible: false }
    ])
    expect(
      readSelectionToolbarActions({
        selectionToolbarActions: [
          { id: 'save', visible: false },
          { id: 'find', visible: false },
          { id: 'note', visible: false }
        ]
      })
    ).toEqual([
      { id: 'save', visible: false },
      { id: 'find', visible: false },
      { id: 'note', visible: false }
    ])
    expect(
      readSelectionToolbarActions({
        selectionToolbarEnabled: false,
        selectionToolbarActions: [
          { id: 'note', visible: true },
          { id: 'save', visible: true }
        ]
      })
    ).toEqual([
      { id: 'note', visible: false },
      { id: 'find', visible: false },
      { id: 'save', visible: false }
    ])
  })

  it('缺省 / 非法 → 保存时回响默认开；可关', () => {
    expect(readCaptureEchoEnabled(undefined)).toBe(DEFAULT_CAPTURE_ECHO_ENABLED)
    expect(readCaptureEchoEnabled({})).toBe(true)
    expect(readCaptureEchoEnabled({ captureEchoEnabled: false })).toBe(false)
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

  it('界面动画：缺省 / 非法 → system；合法三档', () => {
    expect(readInterfaceAnimationPreference(undefined)).toBe('system')
    expect(readInterfaceAnimationPreference({})).toBe('system')
    expect(readInterfaceAnimationPreference({ interfaceAnimationPreference: 'off' })).toBe('off')
    expect(readInterfaceAnimationPreference({ interfaceAnimationPreference: 'on' })).toBe('on')
    expect(readInterfaceAnimationPreference({ interfaceAnimationPreference: 'nope' })).toBe(
      'system'
    )
  })
})
