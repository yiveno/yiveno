/**
 * Accent 12 组对比度：on-accent≥4.5、accent 对 surface/card≥4.5、focus-ring 对底≥3。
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

/** 与 brand / dark 对齐的对比底色。 */
const SURFACES = {
  light: { surface: '#f0f3ee', card: '#ffffff', raised: '#f7f9f6' },
  dark: { surface: '#1c2420', card: '#222b26', raised: '#252e29' }
} as const

describe('Accent 对比度（12 组）', () => {
  it('文字/图标对底 ≥4.5；焦点环对底 ≥3', () => {
    const rows: {
      preset: string
      scheme: string
      onAccent: number
      accentSurface: number
      accentCard: number
      ringSurface: number
      ringCard: number
      ringRaised: number
    }[] = []

    for (const id of ACCENT_PREFERENCES) {
      for (const scheme of ['light', 'dark'] as const) {
        const tokens = ACCENT_TOKEN_VALUES[id][scheme]
        const bg = SURFACES[scheme]
        const onAccent = contrast(tokens.onAccent, tokens.accent)
        const accentSurface = contrast(tokens.accent, bg.surface)
        const accentCard = contrast(tokens.accent, bg.card)
        const ringSurface = contrast(mixHex(tokens.accent, bg.surface, 0.68), bg.surface)
        const ringCard = contrast(mixHex(tokens.accent, bg.card, 0.68), bg.card)
        const ringRaised = contrast(mixHex(tokens.accent, bg.raised, 0.68), bg.raised)
        rows.push({
          preset: id,
          scheme,
          onAccent,
          accentSurface,
          accentCard,
          ringSurface,
          ringCard,
          ringRaised
        })
        expect(onAccent, `${id}/${scheme} on-accent`).toBeGreaterThanOrEqual(4.5)
        expect(accentSurface, `${id}/${scheme} accent/surface`).toBeGreaterThanOrEqual(4.5)
        expect(accentCard, `${id}/${scheme} accent/card`).toBeGreaterThanOrEqual(4.5)
        expect(ringSurface, `${id}/${scheme} ring/surface`).toBeGreaterThanOrEqual(3)
        expect(ringCard, `${id}/${scheme} ring/card`).toBeGreaterThanOrEqual(3)
        expect(ringRaised, `${id}/${scheme} ring/raised`).toBeGreaterThanOrEqual(3)
      }
    }

    expect(rows).toHaveLength(12)
  })
})
