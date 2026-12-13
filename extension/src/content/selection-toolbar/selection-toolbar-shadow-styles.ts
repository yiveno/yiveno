import accentCss from '@yiveno/design-tokens/css/accent.css?raw'
import brandCss from '@yiveno/design-tokens/css/brand.css?raw'
import darkCss from '@yiveno/design-tokens/css/dark.css?raw'
import semanticColorsCss from '@yiveno/design-tokens/css/semantic-colors.css?raw'

import selectionToolbarComponentCss from '@/content/selection-toolbar/selection-toolbar-component.css?raw'
import selectionToolbarChromeCss from '@/infrastructure/ui/selection-toolbar-chrome.css?raw'

/**
 * Shadow 内无法继承页面 token；将 design-token CSS 作用域改到 host 后注入 closed shadow。
 * - `:root[attr…]` → `:host([attr…])`（属性选择须用 :host() 函数形式，否则 dark/accent 覆盖不生效）
 * - 裸 `:root` → `:host`
 */
export function scopeDesignTokensToShadowHost(rawCss: string): string {
  // 连续属性选择器整段收进 :host()，如 :root[a][b] → :host([a][b])
  return rawCss.replace(/:root((?:\[[^\]]+\])+)/g, ':host($1)').replace(/:root\b/g, ':host')
}

/**
 * 划选菜单 chrome 共享样式（与 Settings 配置标签同源）。
 * 权威文件：infrastructure/ui/selection-toolbar-chrome.css。
 */
export const SELECTION_TOOLBAR_CHROME_CSS = selectionToolbarChromeCss

/**
 * 划词浮层组件样式（仅 var()，禁止硬编码品牌 hex）。
 * 权威文件：selection-toolbar-component.css（已纳入 stylelint 的 src css 覆盖）。
 */
export const SELECTION_TOOLBAR_COMPONENT_CSS = selectionToolbarComponentCss

/** 划词 Shadow 浮层完整样式（design tokens + dark + accent 覆盖 + chrome + 组件规则）。 */
export function getSelectionToolbarShadowStyles(): string {
  return [
    scopeDesignTokensToShadowHost(brandCss),
    scopeDesignTokensToShadowHost(semanticColorsCss),
    scopeDesignTokensToShadowHost(darkCss),
    scopeDesignTokensToShadowHost(accentCss),
    SELECTION_TOOLBAR_CHROME_CSS,
    SELECTION_TOOLBAR_COMPONENT_CSS
  ].join('\n')
}
