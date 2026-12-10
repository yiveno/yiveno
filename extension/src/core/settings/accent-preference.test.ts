import { describe, expect, it } from 'vitest'

import {
  ACCENT_PREFERENCES,
  ACCENT_TOKEN_VALUES,
  DEFAULT_ACCENT_PREFERENCE,
  parseAccentPreference
} from '@/core/settings/accent-preference'

describe('accent-preference', () => {
  it('默认 sage；非法值回退 sage', () => {
    expect(DEFAULT_ACCENT_PREFERENCE).toBe('sage')
    expect(parseAccentPreference(undefined)).toBe('sage')
    expect(parseAccentPreference('neon')).toBe('sage')
    expect(parseAccentPreference(null)).toBe('sage')
  })

  it('八预设均可解析', () => {
    expect(ACCENT_PREFERENCES).toHaveLength(8)
    for (const id of ACCENT_PREFERENCES) {
      expect(parseAccentPreference(id)).toBe(id)
    }
  })

  it('每预设浅/深两态均有 accent / accentHover / onAccent', () => {
    for (const id of ACCENT_PREFERENCES) {
      for (const scheme of ['light', 'dark'] as const) {
        const tokens = ACCENT_TOKEN_VALUES[id][scheme]
        expect(tokens.accent).toMatch(/^#[0-9a-fA-F]{6}$/)
        expect(tokens.accentHover).toMatch(/^#[0-9a-fA-F]{6}$/)
        expect(tokens.onAccent).toMatch(/^#[0-9a-fA-F]{6}$/)
      }
    }
  })

  it('Sage 浅/深与 brand / dark 历史强调色一致', () => {
    expect(ACCENT_TOKEN_VALUES.sage.light).toEqual({
      accent: '#4b6054',
      accentHover: '#3a4e44',
      onAccent: '#d8ede2'
    })
    expect(ACCENT_TOKEN_VALUES.sage.dark).toEqual({
      accent: '#8fad9c',
      accentHover: '#a8c4b4',
      onAccent: '#14201a'
    })
  })
})
