/**
 * 按钮四状态批 · pressed 参数契约锁（批2）：
 * - transparent/描边/文本/icon：hover 8% / pressed 12% 同色相
 * - filled pressed 混 12% 墨色；filled.danger pressed 混 22%
 * - tonal 16→24→32
 * - :hover/:active 强制 :not(:disabled)；禁用 --disabled-filter
 * - 100ms --motion-duration-fast；RM transition none
 * - 零内缩零 transform
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const uiDir = resolve(import.meta.dirname)
const websitePagesCss = resolve(import.meta.dirname, '../../../website/src/styles/pages.css')

function readUi(name: string): string {
  return readFileSync(resolve(uiDir, name), 'utf8')
}

function styleOf(vueOrCss: string): string {
  if (vueOrCss.includes('<style')) {
    const bodies: string[] = []
    const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(vueOrCss)) !== null) {
      bodies.push(m[1] ?? '')
    }
    return bodies.join('\n')
  }
  return vueOrCss
}

/** 禁止 :active/:hover 选择器缺 :not(:disabled)（允许并列 open 态） */
function assertInteractiveGuarded(css: string, label: string): void {
  const re = /([^{}@]+):(?:hover|active)(?![^{]*\{)/g
  const bad: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(css)) !== null) {
    const sel = (m[0] ?? '').trim()
    // focus-visible 与本锁无关；只卡纯 hover/active
    if (sel.includes(':focus-visible')) {
      continue
    }
    if (!sel.includes(':not(:disabled)')) {
      bad.push(sel)
    }
  }
  expect(bad, `${label} 缺 :not(:disabled):\n${bad.join('\n')}`).toEqual([])
}

describe('pressed 参数 · AppButton', () => {
  const css = styleOf(readUi('AppButton.vue'))

  it('filled pressed 混 12% 墨；danger pressed 混 22%；tonal 16/24/32', () => {
    expect(css).toMatch(
      /\.app-button--filled:active:not\(:disabled\)[\s\S]*?88%[\s\S]*?var\(--on-surface\)/
    )
    expect(css).toMatch(
      /\.app-button--filled\.app-button--danger:active:not\(:disabled\)[\s\S]*?78%[\s\S]*?var\(--on-surface\)/
    )
    expect(css).toMatch(/\.app-button--tonal\s*\{[\s\S]*?16%/)
    expect(css).toMatch(/\.app-button--tonal:hover:not\(:disabled\)[\s\S]*?24%/)
    expect(css).toMatch(/\.app-button--tonal:active:not\(:disabled\)[\s\S]*?32%/)
  })

  it('outlined/text pressed 用 --state-pressed-opacity；hover/active 皆 :not(:disabled)', () => {
    expect(css).toContain('--state-pressed-opacity')
    expect(css).toContain('--state-hover-opacity')
    assertInteractiveGuarded(css, 'AppButton')
  })

  it('时长 fast + RM none + disabled-filter；零 transform', () => {
    expect(css).toContain('var(--motion-duration-fast)')
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.app-button\s*\{[\s\S]*?transition:\s*none/
    )
    expect(css).toMatch(/\.app-button:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s)
    expect(css).not.toMatch(/:active[^{]*\{[^}]*(?:transform|translate|scale|rotate)/)
  })
})

describe('pressed 参数 · AppIconButton', () => {
  const css = styleOf(readUi('AppIconButton.vue'))

  it('danger hover/active 拆档：hover 8% / pressed 12%', () => {
    expect(css).toMatch(
      /\.app-icon-button--danger:hover:not\(:disabled\)[\s\S]*?--state-hover-opacity/
    )
    expect(css).toMatch(
      /\.app-icon-button--danger:active:not\(:disabled\)[\s\S]*?--state-pressed-opacity/
    )
    // 禁 hover+active 同规则绑 hover-opacity
    expect(css).not.toMatch(
      /\.app-icon-button--danger:hover:not\(:disabled\),\s*\n?\s*\.app-icon-button--danger:active:not\(:disabled\)/
    )
  })

  it('hover/active 强制 :not(:disabled)；禁用零 pressed 几何', () => {
    assertInteractiveGuarded(css, 'AppIconButton')
    expect(css).toMatch(/\.app-icon-button:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s)
    expect(css).not.toMatch(/:active[^{]*\{[^}]*(?:transform|translate|scale|rotate)/)
  })
})

describe('pressed 参数 · AppMenuButton', () => {
  const css = styleOf(readUi('AppMenuButton.vue'))

  it('触发器各变体 + 菜单项有 :active:not(:disabled)', () => {
    expect(css).toContain('.app-menu-button__trigger--outlined:active:not(:disabled)')
    expect(css).toContain('.app-menu-button__trigger--filled:active:not(:disabled)')
    expect(css).toContain('.app-menu-button__trigger--tonal:active:not(:disabled)')
    expect(css).toContain('.app-menu-button__trigger--text:active:not(:disabled)')
    expect(css).toContain(
      '.app-menu-button__trigger--icon-only.app-menu-button__trigger--outlined:active:not(:disabled)'
    )
    expect(css).toContain('.app-menu-button__item:active:not(:disabled)')
  })

  it('禁用 --disabled-filter；零 transform on active', () => {
    expect(css).toMatch(
      /\.app-menu-button__trigger:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s
    )
    expect(css).not.toMatch(
      /\.app-menu-button__trigger[^{]*:active[^{]*\{[^}]*(?:transform|translate)/
    )
  })
})

describe('pressed 参数 · AppToast', () => {
  const css = styleOf(readUi('AppToast.vue'))

  it('__action 与 __dismiss 统一 :active:not(:disabled) + pressed 同色相', () => {
    expect(css).toContain('.app-toast__action:hover:not(:disabled)')
    expect(css).toContain('.app-toast__action:active:not(:disabled)')
    expect(css).toContain('.app-toast__dismiss:hover:not(:disabled)')
    expect(css).toContain('.app-toast__dismiss:active:not(:disabled)')
    expect(css).toMatch(
      /\.app-toast__action:active:not\(:disabled\)[\s\S]*?--state-pressed-opacity/
    )
    expect(css).toMatch(
      /\.app-toast__dismiss:active:not\(:disabled\)[\s\S]*?--state-pressed-opacity/
    )
  })

  it('时长 fast；RM 含 __action；禁用 filter', () => {
    expect(css).toContain('var(--motion-duration-fast)')
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.app-toast__action[\s\S]*?transition:\s*none/
    )
    expect(css).toMatch(/\.app-toast__action:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s)
    expect(css).toMatch(
      /\.app-toast__dismiss:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s
    )
  })
})

describe('pressed 参数 · website .ui-btn', () => {
  const css = readFileSync(websitePagesCss, 'utf8')

  it('全系 :active:not(:disabled)；hover 亦 :not(:disabled)；disabled-filter', () => {
    expect(css).toContain('.ui-btn:active:not(:disabled)')
    expect(css).toContain('.ui-btn--primary:active:not(:disabled)')
    expect(css).toContain('.ui-btn--ghost:active:not(:disabled)')
    expect(css).toContain('.ui-btn--danger:active:not(:disabled)')
    expect(css).toContain('.ui-btn:hover:not(:disabled)')
    expect(css).toMatch(/\.ui-btn:disabled\s*\{[^}]*filter:\s*var\(--disabled-filter\)/s)
  })

  it('时长 fast + RM none', () => {
    expect(css).toContain('var(--motion-duration-fast)')
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.ui-btn\s*\{[\s\S]*?transition:\s*none/
    )
  })
})
