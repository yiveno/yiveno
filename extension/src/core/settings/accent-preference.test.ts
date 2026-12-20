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

  it('Sage 浅/深与 HCT 构建期强调色一致', () => {
    expect(ACCENT_TOKEN_VALUES.sage.light).toMatchObject({
      accent: '#4c6155',
      accentHover: '#3e5247',
      onAccent: '#dff7e7'
    })
    expect(ACCENT_TOKEN_VALUES.sage.dark).toMatchObject({
      accent: '#b5ccbd',
      accentHover: '#cbe2d3',
      onAccent: '#0b1f16'
    })
  })
})
