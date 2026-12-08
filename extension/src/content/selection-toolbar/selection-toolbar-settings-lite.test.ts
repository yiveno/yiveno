import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SELECTION_TOOLBAR_ENABLED,
  readSelectionToolbarEnabled,
  readUiLocalePreference,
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
})
