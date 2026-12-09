import { describe, expect, it } from 'vitest'

import {
  DEFAULT_COLOR_MODE_PREFERENCE,
  parseColorModePreference,
  resolveEffectiveColorScheme
} from '@/core/settings/color-mode'

describe('color-mode', () => {
  it('默认偏好为 system', () => {
    expect(DEFAULT_COLOR_MODE_PREFERENCE).toBe('system')
  })

  it('parseColorModePreference：合法三档透传；非法/缺省回退 system', () => {
    expect(parseColorModePreference('system')).toBe('system')
    expect(parseColorModePreference('light')).toBe('light')
    expect(parseColorModePreference('dark')).toBe('dark')
    expect(parseColorModePreference(undefined)).toBe('system')
    expect(parseColorModePreference(null)).toBe('system')
    expect(parseColorModePreference('auto')).toBe('system')
    expect(parseColorModePreference(1)).toBe('system')
  })

  it('resolveEffectiveColorScheme：system 跟随媒体', () => {
    expect(resolveEffectiveColorScheme('system', true)).toBe('dark')
    expect(resolveEffectiveColorScheme('system', false)).toBe('light')
  })

  it('resolveEffectiveColorScheme：light/dark 强制覆盖媒体', () => {
    expect(resolveEffectiveColorScheme('light', true)).toBe('light')
    expect(resolveEffectiveColorScheme('light', false)).toBe('light')
    expect(resolveEffectiveColorScheme('dark', false)).toBe('dark')
    expect(resolveEffectiveColorScheme('dark', true)).toBe('dark')
  })
})
