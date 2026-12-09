import accentCss from '@yiveno/design-tokens/css/accent.css?raw'
import brandCss from '@yiveno/design-tokens/css/brand.css?raw'
import darkCss from '@yiveno/design-tokens/css/dark.css?raw'
import semanticColorsCss from '@yiveno/design-tokens/css/semantic-colors.css?raw'

import { ECHO_SLOT_MIN_HEIGHT_PX } from '@/core/recall/capture-echo-ui'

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
 * 划词浮层组件样式（仅 var()，禁止硬编码品牌 hex）。
 * 与 extension App* 控件气质对齐：sage accent、纸面底、墨影。
 *
 * `:host { all: initial }`：隔离宿主页继承（字色/字族等）；布局仍靠 host 元素 inline
 *（position/top/left/z-index/pointer-events 特异度高于本规则）。
 * `color-scheme` 随 host 上 `data-color-scheme`（由单点判定写入，不跟宿主页主题）。
 */
export const SELECTION_TOOLBAR_COMPONENT_CSS = `
  :host {
    all: initial;
  }
  :host([data-color-scheme='light']) {
    color-scheme: light;
  }
  :host([data-color-scheme='dark']) {
    color-scheme: dark;
  }
  .shell {
    pointer-events: auto;
    transform: translateX(-50%);
    display: grid;
    gap: 6px;
    max-width: min(320px, calc(100vw - 16px));
  }
  .toolbar {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: var(--radius-full);
    background: var(--surface-accent-soft);
    box-shadow: var(--shadow-ink-sm);
  }
  .action-button,
  .status-button {
    margin: 0;
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-full);
    font: 600 13px/1.2 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    color: var(--accent-hover);
    background: transparent;
    cursor: pointer;
    white-space: nowrap;
  }
  .action-button--icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    padding: 0;
  }
  .action-icon {
    display: block;
    flex-shrink: 0;
  }
  .action-button:hover:not(:disabled),
  .status-button:hover:not(:disabled) {
    background: var(--yiveno-primary-alpha-10);
  }
  .action-button:focus-visible,
  .status-button:focus-visible,
  .note-action-button:focus-visible,
  .saved-undo-button:focus-visible,
  .saved-echo-open:focus-visible,
  .saved-recall-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
  .action-button:disabled,
  .status-button:disabled,
  .note-input:disabled {
    cursor: wait;
    opacity: var(--disabled-opacity);
  }
  .divider {
    width: 1px;
    align-self: stretch;
    margin: 4px 0;
    background: var(--border);
  }
  .status-button--saved {
    color: var(--accent-hover);
    cursor: default;
    opacity: 1;
  }
  .status-button--error {
    color: var(--yiveno-semantic-error);
  }
  .saved-feedback {
    display: none;
    min-width: 200px;
    max-width: min(300px, calc(100vw - 16px));
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-accent-soft);
    box-shadow: var(--shadow-ink-sm);
  }
  .saved-feedback.is-open {
    display: grid;
    gap: 4px;
  }
  .saved-preview {
    margin: 0;
    font: 500 12px/1.35 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--on-surface);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .saved-region-thumb {
    display: block;
    max-width: 100%;
    max-height: 96px;
    margin: 2px 0 0;
    border-radius: var(--radius);
    object-fit: cover;
  }
  .saved-undo-button {
    justify-self: start;
    margin: 2px 0 0;
    padding: 4px 10px;
    border: none;
    border-radius: var(--radius-full);
    font: 600 12px/1.2 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--accent-hover);
    background: transparent;
    cursor: pointer;
  }
  .saved-undo-button:hover:not(:disabled) {
    background: var(--yiveno-primary-alpha-10);
  }
  .saved-undo-button:disabled {
    cursor: wait;
    opacity: var(--disabled-opacity);
  }
  .saved-hint {
    margin: 0;
    font: 500 11px/1.35 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--on-surface-muted);
  }
  /* C2：回响槽定高；命中填充不推移下方 Undo / 用这段来找 */
  .saved-echo-slot {
    height: ${ECHO_SLOT_MIN_HEIGHT_PX}px;
    overflow: hidden;
  }
  .saved-echo {
    display: grid;
    gap: 4px;
    margin-top: 2px;
  }
  .saved-echo.is-hidden {
    visibility: hidden;
    pointer-events: none;
  }
  .saved-echo-text {
    margin: 0;
    font: 500 11px/1.35 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--on-surface);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .saved-echo-open {
    justify-self: start;
    box-sizing: border-box;
    min-height: 24px;
    margin: 0;
    padding: 4px 10px;
    border: none;
    border-radius: var(--radius-full);
    font: 600 11px/1.2 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--accent-hover);
    background: transparent;
    cursor: pointer;
  }
  .saved-echo-open:hover:not(:disabled) {
    background: var(--yiveno-primary-alpha-10);
  }
  .saved-echo-open:disabled {
    cursor: wait;
    opacity: var(--disabled-opacity);
  }
  .saved-recall-button {
    justify-self: start;
    margin-top: 2px;
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-full);
    font: 600 12px/1.2 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--on-accent);
    background: var(--accent);
    cursor: pointer;
  }
  .saved-recall-button:hover {
    background: var(--accent-hover);
  }
  .saved-recall-button:disabled {
    cursor: wait;
    opacity: var(--disabled-opacity);
  }
  .note-panel {
    display: none;
    min-width: 220px;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-accent-soft);
    box-shadow: var(--shadow-ink-sm);
  }
  .note-panel.is-open {
    display: block;
  }
  .note-input {
    box-sizing: border-box;
    width: 100%;
    min-height: 56px;
    margin: 0;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    resize: vertical;
    font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    color: var(--on-surface);
    background: var(--surface-card);
  }
  .note-input:focus {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }
  .note-actions {
    display: flex;
    gap: 6px;
    justify-content: flex-end;
    margin-top: 6px;
  }
  .note-action-button {
    margin: 0;
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-full);
    font: 600 13px/1.2 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    color: var(--accent-hover);
    background: transparent;
    cursor: pointer;
    white-space: nowrap;
  }
  .note-action-button:hover:not(:disabled) {
    background: var(--yiveno-primary-alpha-10);
  }
  .note-action-button--primary {
    color: var(--on-accent);
    background: var(--accent);
  }
  .note-action-button--primary:hover:not(:disabled) {
    background: var(--accent-hover);
  }
  .note-action-button:disabled {
    cursor: not-allowed;
    opacity: var(--disabled-opacity);
  }
  /* 框选确认编辑区：与 note-panel 同级，挂在划词工具条下方 */
  .region-confirm {
    display: none;
    min-width: 220px;
    max-width: min(320px, calc(100vw - 16px));
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-accent-soft);
    box-shadow: var(--shadow-ink-sm);
  }
  .region-confirm.is-open {
    display: grid;
    gap: 6px;
  }
  .region-confirm-actions {
    display: flex;
    gap: 6px;
    justify-content: flex-end;
  }
  .region-confirm-thumb {
    display: block;
    max-width: 100%;
    max-height: 96px;
    border-radius: var(--radius);
    object-fit: cover;
  }
  .region-confirm-input {
    box-sizing: border-box;
    width: 100%;
    min-height: 72px;
    margin: 0;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    resize: vertical;
    font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    color: var(--on-surface);
    background: var(--surface-card);
  }
  .region-confirm-input:focus {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }
  .region-confirm-empty {
    margin: 0;
    font: 500 11px/1.3 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
      sans-serif;
    color: var(--yiveno-semantic-error);
  }
  .is-hidden {
    display: none !important;
  }
`

/** 划词 Shadow 浮层完整样式（design tokens + dark + accent 覆盖 + 组件规则）。 */
export function getSelectionToolbarShadowStyles(): string {
  return [
    scopeDesignTokensToShadowHost(brandCss),
    scopeDesignTokensToShadowHost(semanticColorsCss),
    scopeDesignTokensToShadowHost(darkCss),
    scopeDesignTokensToShadowHost(accentCss),
    SELECTION_TOOLBAR_COMPONENT_CSS
  ].join('\n')
}
