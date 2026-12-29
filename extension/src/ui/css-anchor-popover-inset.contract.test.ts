/**
 * CSS Anchor + popover 定位契约：
 * 禁止「先写 anchor inset、再 inset:auto 整段冲掉」——Top Layer 会回落视口左上/居中。
 * 允许：仅 inset:auto 后接 position-area / 长边定位（AppInfoTip / AppMenuButton）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(import.meta.dirname, '..')

/** 锚点 inset 后紧跟 inset:auto 冲掉（中间仅空白/注释） */
const ANCHOR_THEN_WIPE =
  /inset\s*:\s*[^;]*anchor\([^)]+\)[^;]*;\s*(?:\/\*[\s\S]*?\*\/\s*)*inset\s*:\s*auto\s*;/g

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) {
      continue
    }
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walk(full, out)
      continue
    }
    if (/\.(vue|css)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

describe('CSS anchor popover：禁 inset:auto 冲掉锚点', () => {
  it('全仓 .vue/.css：不得出现 anchor(...) inset 后紧跟 inset:auto', () => {
    const hits: string[] = []
    for (const file of walk(srcRoot)) {
      const text = readFileSync(file, 'utf8')
      if (ANCHOR_THEN_WIPE.test(text)) {
        hits.push(relative(srcRoot, file))
      }
      ANCHOR_THEN_WIPE.lastIndex = 0
    }
    expect(hits, `冲掉锚点的文件: ${hits.join(', ')}`).toEqual([])
  })

  it('Settings Accent 菜单：保留 anchor inset；有 position-anchor 与 position-try', () => {
    const css = readFileSync(resolve(srcRoot, 'pages/settings/settings-panel.css'), 'utf8')
    expect(css).toMatch(
      /\.settings-accent-picker__menu\s*\{[\s\S]*?inset:\s*calc\(anchor\(bottom\)/
    )
    expect(css).toMatch(
      /\.settings-accent-picker__menu\s*\{[\s\S]*?position-anchor:\s*var\(--settings-accent-anchor\)/
    )
    expect(css).toMatch(/position-try-fallbacks:/)
    // 菜单块内不得再整段 inset:auto
    const menuBlock = css.match(/\.settings-accent-picker__menu\s*\{[^}]+\}/)
    expect(menuBlock?.[0]).toBeTruthy()
    expect(menuBlock![0]).not.toMatch(/inset:\s*auto\s*;/)
  })

  it('触发器挂 anchor-name；与菜单位同 CSS 变量', () => {
    const css = readFileSync(resolve(srcRoot, 'pages/settings/settings-panel.css'), 'utf8')
    expect(css).toMatch(
      /\.settings-accent-picker__trigger\s*\{[\s\S]*?anchor-name:\s*var\(--settings-accent-anchor\)/
    )
    const vue = readFileSync(resolve(srcRoot, 'pages/settings/SettingsAccentPicker.vue'), 'utf8')
    expect(vue).toContain('popover="auto"')
    expect(vue).toContain('--settings-accent-anchor')
  })
})
