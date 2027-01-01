/**
 * ui-utilities 共享契约：跨面工具类选择器 + toast 色 token 挂钩。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const cssPath = resolve(import.meta.dirname, '../../../packages/design-tokens/css/ui-utilities.css')
const extensionUi = resolve(import.meta.dirname, 'extension-ui.css')

describe('ui-utilities 共享契约', () => {
  const css = readFileSync(cssPath, 'utf8')

  it('extension-ui 导入 design-tokens/ui-utilities.css', () => {
    const entry = readFileSync(extensionUi, 'utf8')
    expect(entry).toMatch(/@import url\('@yiveno\/design-tokens\/css\/ui-utilities\.css'\)/)
  })

  it('关键选择器存在', () => {
    expect(css).toMatch(/\.ui-visually-hidden\s*\{/)
    expect(css).toMatch(/\.ui-ellipsis\s*\{/)
    expect(css).toMatch(/\.ui-focus-ring:focus-visible\s*\{/)
    expect(css).toMatch(/\.ui-focus-ring--radius-sm:focus-visible\s*\{/)
    expect(css).toMatch(/\.ui-focus-ring--radius-2px:focus-visible\s*\{/)
    expect(css).toMatch(/\.ui-toast--info\s*\{/)
    expect(css).toMatch(/\.ui-toast--progress\s*\{/)
    expect(css).toMatch(/\.ui-toast--success\s*\{/)
    expect(css).toMatch(/\.ui-toast--warning\s*\{/)
    expect(css).toMatch(/\.ui-toast--error\s*\{/)
    expect(css).toMatch(/\.ui-toast__tone-fg\s*\{/)
    expect(css).toMatch(/\.ui-toast__tone-bg\s*\{/)
  })

  it('几何 / a11y 不变量', () => {
    // visually-hidden：clip-path；声明面不得出现 clip:rect(（注释提及不算）
    expect(css).toMatch(/clip-path:\s*inset\(50%\)/)
    expect(css).not.toMatch(/^\s*clip:\s*rect\(/m)
    // ellipsis：min-width:0 供 flex 收缩
    expect(css).toMatch(/\.ui-ellipsis\s*\{[^}]*min-width:\s*0/)
    expect(css).toMatch(/text-overflow:\s*ellipsis/)
    // 焦点环：2px + offset 2px
    expect(css).toMatch(/outline:\s*2px\s+solid\s+var\(--focus-ring\)/)
    expect(css).toMatch(/outline-offset:\s*2px/)
    // --radius-2px 档值走 --radius-2xs（类名历史保留）
    expect(css).toMatch(
      /\.ui-focus-ring--radius-2px:focus-visible\s*\{[^}]*border-radius:\s*var\(--radius-2xs\)/
    )
  })

  it('toast 态挂钩 semantic token（含 progress=info 色相）', () => {
    expect(css).toMatch(
      /\.ui-toast--info\s*\{[^}]*--ui-toast-tone:\s*var\(--yiveno-semantic-info\)/
    )
    expect(css).toMatch(
      /\.ui-toast--progress\s*\{[^}]*--ui-toast-tone:\s*var\(--yiveno-semantic-info\)/
    )
    expect(css).toMatch(/--ui-toast-tone:\s*var\(--yiveno-semantic-success\)/)
    expect(css).toMatch(/--ui-toast-tone:\s*var\(--yiveno-semantic-warning\)/)
    expect(css).toMatch(/--ui-toast-tone:\s*var\(--yiveno-semantic-error\)/)
    expect(css).toMatch(/color:\s*var\(--ui-toast-tone\)/)
    expect(css).toMatch(/background:\s*var\(--ui-toast-tone\)/)
  })
})
