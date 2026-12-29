/**
 * 进度条内嵌文案对比度契约：填充段必须吃 --on-accent（反白），
 * 禁深字（on-surface*）压在 accent/危险填充上。
 * 全仓枚举：条内百分比目前仅 AppLinearProgress.infoLabel 入口。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { ACCENT_PREFERENCES, ACCENT_TOKEN_VALUES } from '@/core/settings/accent-preference'

const uiRoot = resolve(import.meta.dirname)
const srcRoot = resolve(import.meta.dirname, '..')
const progressSource = readFileSync(resolve(uiRoot, 'AppLinearProgress.vue'), 'utf8')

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

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) {
      continue
    }
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkSourceFiles(full, out)
      continue
    }
    if (/\.(vue|css|ts)$/.test(name) && !name.endsWith('.test.ts')) {
      out.push(full)
    }
  }
  return out
}

describe('AppLinearProgress 条内反白对比度', () => {
  it('填充段 invert 层必须 color: var(--on-accent)；禁 on-surface / pro-on-soft 冒充反白', () => {
    expect(progressSource).toMatch(
      /\.app-linear-progress__info--invert\s*\{[\s\S]*?color:\s*var\(--on-accent\)/
    )
    expect(progressSource).not.toMatch(
      /\.app-linear-progress__info--invert\s*\{[\s\S]*?color:\s*var\(--on-surface/
    )
    expect(progressSource).not.toMatch(
      /\.app-linear-progress__info--invert\s*\{[\s\S]*?color:\s*var\(--pro-on-soft\)/
    )
    expect(progressSource).not.toMatch(/\.app-linear-progress__info--invert\s*\{[\s\S]*?color:\s*#/)
  })

  it('轨面底字可用 on-surface-muted；与 invert 双层并存', () => {
    expect(progressSource).toMatch(
      /\.app-linear-progress__info\s*\{[\s\S]*?color:\s*var\(--on-surface-muted\)/
    )
    expect(progressSource).toContain('app-linear-progress__info--invert')
    expect(progressSource).toContain(
      'clip-path: inset(0 calc((1 - var(--app-linear-progress-ratio)) * 100%) 0 0)'
    )
  })

  it('8 预设 × 浅/深：on-accent 对 accent 填充 ≥4.5（与 Accent 对比度契约同尺）', () => {
    for (const id of ACCENT_PREFERENCES) {
      for (const scheme of ['light', 'dark'] as const) {
        const { accent, onAccent } = ACCENT_TOKEN_VALUES[id][scheme]
        expect(contrast(onAccent, accent), `${id}/${scheme}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('全仓枚举：条内进度百分比仅 AppLinearProgress.infoLabel 入口', () => {
    const files = walkSourceFiles(srcRoot)
    const infoLabelCallSites: string[] = []
    const invertClassSites: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      const rel = relative(srcRoot, file)
      if (
        text.includes('info-label=') ||
        text.includes(':info-label=') ||
        text.includes('infoLabel=')
      ) {
        infoLabelCallSites.push(rel)
      }
      if (
        text.includes('app-linear-progress__info--invert') &&
        !rel.endsWith('AppLinearProgress.vue')
      ) {
        invertClassSites.push(rel)
      }
    }
    // 调用点：设置用量（SettingsSectionPanels）；组件定义本身可含 prop 名
    expect(infoLabelCallSites.some(p => p.includes('SettingsSectionPanels.vue'))).toBe(true)
    expect(invertClassSites).toEqual([])
    // 无第二套自建「条内百分比」组件名
    expect(progressSource).toContain("name: 'AppLinearProgress'")
  })
})
