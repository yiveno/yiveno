/**
 * 细滚动条共享契约：三档 + Chrome 121+ 引擎隔离 + 淡出不闪。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const extensionUi = resolve(import.meta.dirname, 'extension-ui.css')
const scrollbarCss = resolve(
  import.meta.dirname,
  '../../../packages/design-tokens/css/scrollbar.css'
)

describe('scrollbar 共享契约', () => {
  it('extension-ui 导入 design-tokens/scrollbar.css', () => {
    const css = readFileSync(extensionUi, 'utf8')
    expect(css).toMatch(/@import url\('@yiveno\/design-tokens\/css\/scrollbar\.css'\)/)
    expect(css).not.toMatch(/--scrollbar-slot:/)
  })

  it('三档 token + hover 门控 + @supports 隔离；禁摘 class 依赖伪元素 transition', () => {
    const css = readFileSync(scrollbarCss, 'utf8')
    expect(css).toMatch(/--scrollbar-slot:\s*10px/)
    expect(css).toMatch(/--scrollbar-thumb-inset-scroll:\s*3px/)
    expect(css).toMatch(/--scrollbar-thumb-inset-hover:\s*0px/)
    expect(css).toMatch(/--scrollbar-thumb-scroll:\s*color-mix/)
    expect(css).toMatch(/--scrollbar-thumb-hover:\s*color-mix/)
    expect(css).toMatch(/--scrollbar-fade-duration:\s*700ms/)
    expect(css).toMatch(/--yiveno-scrollbar-thumb-bg/)
    expect(css).toMatch(/background-clip:\s*padding-box/)
    expect(css).toMatch(/\*\.is-scrolling::-webkit-scrollbar-thumb/)
    expect(css).toMatch(/\.is-scrollbar-fading/)
    // 可抓必须挂 is-scrolling 且排除淡出——否则摘 class 右缘闪高亮
    expect(css).toMatch(
      /\*\.is-scrolling:not\(\.is-scrollbar-fading\)::-webkit-scrollbar-thumb:hover/
    )
    expect(css).not.toMatch(/^\*::-webkit-scrollbar-thumb:hover/m)
    expect(css).toMatch(/@supports\s+not\s+selector\(::-webkit-scrollbar\)/)
    expect(css).toMatch(
      /@supports\s+not\s+selector\(::-webkit-scrollbar\)\s*\{[\s\S]*?scrollbar-width:\s*thin/
    )
    expect(css).toMatch(
      /@supports\s+not\s+selector\(::-webkit-scrollbar\)\s*\{[\s\S]*?scrollbar-width:\s*none/
    )
    expect(css).not.toMatch(/^\*\s*\{[^}]*scrollbar-width:/m)
    expect(css).not.toMatch(/\*:hover::-webkit-scrollbar-thumb\s*\{/)
    // 静止伪元素不得靠 transition 伪装淡出（不可靠）
    expect(css).not.toMatch(/\*::-webkit-scrollbar-thumb\s*\{[^}]*transition:[^}]*background-color/)
  })
})
