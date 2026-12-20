/**
 * Accent 16 组对比度（8 预设 × 浅/深）：强调三元 + 染色底正文 + 叠加混色态。
 */
import { describe, expect, it } from 'vitest'

import { ACCENT_PREFERENCES, ACCENT_TOKEN_VALUES } from '@/core/settings/accent-preference'

function lin(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const r = Number.parseInt(h.slice(0, 2), 16)
  const g = Number.parseInt(h.slice(2, 4), 16)
  const b = Number.parseInt(h.slice(4, 6), 16)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string): number {
  const L1 = luminance(a)
  const L2 = luminance(b)
  const hi = Math.max(L1, L2)
  const lo = Math.min(L1, L2)
  return (hi + 0.05) / (lo + 0.05)
}

function mixHex(fg: string, bg: string, p: number): string {
  const parse = (hex: string) => {
    const h = hex.replace('#', '')
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16)
    ] as const
  }
  const f = parse(fg)
  const b = parse(bg)
  const out = f.map((v, i) => Math.round(v * p + b[i]! * (1 - p)))
  return `#${out.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

/** 正文色仍吃全局 Roles（不随 Accent 染色）；底色取各预设染色 token。 */
const ON_SURFACE = {
  light: '#222c24',
  dark: '#d4ddd6'
} as const

describe('Accent 对比度（16 组 · 浅/深双档 · 含染色底）', () => {
  it('每预设须同时具备浅档与深档强调三元 + surface 三档', () => {
    for (const id of ACCENT_PREFERENCES) {
      const light = ACCENT_TOKEN_VALUES[id].light
      const dark = ACCENT_TOKEN_VALUES[id].dark
      expect(light.accent, `${id}/light.accent`).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.accent, `${id}/dark.accent`).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(light.accent.toLowerCase(), `${id} 浅深 accent 不得同值`).not.toBe(
        dark.accent.toLowerCase()
      )
      expect(light.accentHover).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.accentHover).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(light.onAccent).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.onAccent).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(light.surface).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.surface).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(light.surfaceCard).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.surfaceCard).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(light.border).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.border).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(light.surfaceRaised).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(dark.surfaceRaised).toMatch(/^#[0-9a-fA-F]{6}$/)
    }
  })

  it('sage 表面锚定 dark.css 现观感字面（零变化）', () => {
    expect(ACCENT_TOKEN_VALUES.sage.light.surface.toLowerCase()).toBe('#f0f3ee')
    expect(ACCENT_TOKEN_VALUES.sage.light.surfaceCard.toLowerCase()).toBe('#ffffff')
    expect(ACCENT_TOKEN_VALUES.sage.light.border.toLowerCase()).toBe('#ced8cb')
    expect(ACCENT_TOKEN_VALUES.sage.dark.surface.toLowerCase()).toBe('#1c2420')
    expect(ACCENT_TOKEN_VALUES.sage.dark.surfaceCard.toLowerCase()).toBe('#222b26')
    expect(ACCENT_TOKEN_VALUES.sage.dark.border.toLowerCase()).toBe('#3d4a42')
  })

  it('浅档对浅底≥4.5、深档对深底≥4.5；染色底正文≥4.5；叠加混色态全达标', () => {
    const rows: {
      preset: string
      scheme: string
      onAccent: number
      accentSurface: number
      accentCard: number
      ringSurface: number
      ringCard: number
      ringRaised: number
      selection: number
      tonal: number
      pageContextOn: number
      outlinedActive: number
      softFocus: number
      textOnSurface: number
      textOnCard: number
      textOnRaised: number
    }[] = []

    for (const id of ACCENT_PREFERENCES) {
      for (const scheme of ['light', 'dark'] as const) {
        const tokens = ACCENT_TOKEN_VALUES[id][scheme]
        const onSurface = ON_SURFACE[scheme]
        const bg = {
          surface: tokens.surface,
          card: tokens.surfaceCard,
          raised: tokens.surfaceRaised
        }
        const soft = mixHex(tokens.accent, bg.surface, 0.14)
        const selectionBg = mixHex(tokens.accent, bg.surface, 0.26)
        const tonalBg = mixHex(tokens.accent, bg.raised, 0.16)
        const pageOnBg = mixHex(tokens.accent, bg.card, 0.16)
        const outlinedActiveBg = mixHex(onSurface, bg.surface, 0.12)

        const onAccent = contrast(tokens.onAccent, tokens.accent)
        const accentSurface = contrast(tokens.accent, bg.surface)
        const accentCard = contrast(tokens.accent, bg.card)
        const ringSurface = contrast(mixHex(tokens.accent, bg.surface, 0.68), bg.surface)
        const ringCard = contrast(mixHex(tokens.accent, bg.card, 0.68), bg.card)
        const ringRaised = contrast(mixHex(tokens.accent, bg.raised, 0.68), bg.raised)
        const selection = contrast(onSurface, selectionBg)
        const tonal = contrast(onSurface, tonalBg)
        const pageContextOn = contrast(onSurface, pageOnBg)
        const outlinedActive = contrast(onSurface, outlinedActiveBg)
        const softFocus = contrast(tokens.accent, soft)
        const textOnSurface = contrast(onSurface, bg.surface)
        const textOnCard = contrast(onSurface, bg.card)
        const textOnRaised = contrast(onSurface, bg.raised)

        rows.push({
          preset: id,
          scheme,
          onAccent,
          accentSurface,
          accentCard,
          ringSurface,
          ringCard,
          ringRaised,
          selection,
          tonal,
          pageContextOn,
          outlinedActive,
          softFocus,
          textOnSurface,
          textOnCard,
          textOnRaised
        })

        expect(onAccent, `${id}/${scheme} on-accent`).toBeGreaterThanOrEqual(4.5)
        expect(accentSurface, `${id}/${scheme} accent/surface`).toBeGreaterThanOrEqual(4.5)
        expect(accentCard, `${id}/${scheme} accent/card`).toBeGreaterThanOrEqual(4.5)
        expect(ringSurface, `${id}/${scheme} ring/surface`).toBeGreaterThanOrEqual(3)
        expect(ringCard, `${id}/${scheme} ring/card`).toBeGreaterThanOrEqual(3)
        expect(ringRaised, `${id}/${scheme} ring/raised`).toBeGreaterThanOrEqual(3)
        expect(selection, `${id}/${scheme} selection`).toBeGreaterThanOrEqual(4.5)
        expect(tonal, `${id}/${scheme} tonal`).toBeGreaterThanOrEqual(4.5)
        expect(pageContextOn, `${id}/${scheme} page-context-on`).toBeGreaterThanOrEqual(4.5)
        expect(outlinedActive, `${id}/${scheme} outlined-active`).toBeGreaterThanOrEqual(4.5)
        expect(softFocus, `${id}/${scheme} soft-focus`).toBeGreaterThanOrEqual(3)
        expect(textOnSurface, `${id}/${scheme} text/surface`).toBeGreaterThanOrEqual(4.5)
        expect(textOnCard, `${id}/${scheme} text/card`).toBeGreaterThanOrEqual(4.5)
        expect(textOnRaised, `${id}/${scheme} text/raised`).toBeGreaterThanOrEqual(4.5)
      }
    }

    expect(rows).toHaveLength(16)
  })
})
