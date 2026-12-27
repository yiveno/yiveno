/**
 * 划重点入账仪式 · Shadow 样式 + 页级 Custom Highlight。
 * 只动画 transform/opacity；will-change 由引擎在动画期挂上。
 */

export const HIGHLIGHT_SAVE_RITUAL_NAME = 'yiveno-saved'

export const HIGHLIGHT_SAVE_RITUAL_PAGE_CSS = `
::highlight(${HIGHLIGHT_SAVE_RITUAL_NAME}) {
  background-color: rgba(134, 184, 152, 0.34);
  color: inherit;
}

@media (prefers-color-scheme: dark) {
  ::highlight(${HIGHLIGHT_SAVE_RITUAL_NAME}) {
    background-color: rgba(130, 184, 152, 0.26);
  }
}
`

export const HIGHLIGHT_SAVE_RITUAL_SHADOW_CSS = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  pointer-events: none;
  user-select: none;
  overflow: visible;
  z-index: 2147483646;
  color-scheme: light;
  font-family:
    'Work Sans',
    -apple-system,
    BlinkMacSystemFont,
    'PingFang SC',
    'Hiragino Sans GB',
    'Segoe UI',
    sans-serif;

  --fx-paper: #f6f8f4;
  --fx-charcoal: #222c24;
  --fx-border: #ced8cb;
  --fx-sage: #4b6054;
  --fx-sage-bar: #587866;
  --fx-sel-blue: rgba(59, 130, 246, 0.24);
  --fx-ink-base: rgba(134, 184, 152, 0.34);
  --fx-ink-soak: rgba(75, 96, 84, 0.32);
  --fx-danger: #9f593b;
  --fx-danger-surface: #faf2ee;
  --fx-danger-border: rgba(159, 89, 59, 0.48);
  --fx-danger-wash: rgba(159, 89, 59, 0.24);
  --fx-shadow:
    0 1px 2px rgba(25, 36, 32, 0.08),
    0 6px 18px rgba(25, 36, 32, 0.11);
}

:host(:popover-open) {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  overflow: visible;
}

:host([data-theme='dark']) {
  color-scheme: dark;
  --fx-paper: #222b26;
  --fx-charcoal: #d8e2da;
  --fx-border: #3d4a42;
  --fx-sage: #9fc0ad;
  --fx-sage-bar: #8cb39c;
  --fx-sel-blue: rgba(96, 165, 250, 0.28);
  --fx-ink-base: rgba(130, 184, 152, 0.28);
  --fx-ink-soak: rgba(145, 198, 166, 0.26);
  --fx-danger: #d4896a;
  --fx-danger-surface: #2d201c;
  --fx-danger-border: rgba(212, 137, 106, 0.52);
  --fx-danger-wash: rgba(212, 137, 106, 0.26);
  --fx-shadow:
    0 1px 3px rgba(0, 0, 0, 0.4),
    0 8px 22px rgba(0, 0, 0, 0.36);
}

.fx-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.fx-rect {
  position: fixed;
  top: 0;
  left: 0;
  border-radius: 2px;
  pointer-events: none;
  contain: layout style;
}

.fx-rect__blue,
.fx-rect__sage,
.fx-rect__soak,
.fx-rect__danger {
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.fx-rect__blue {
  background: var(--fx-sel-blue);
  opacity: 1;
}

.fx-rect__sage {
  background: var(--fx-ink-base);
  opacity: 0;
  transform-origin: left center;
}

.fx-rect__soak {
  background: var(--fx-ink-soak);
  opacity: 0;
  transform-origin: center center;
}

.fx-rect__danger {
  background: var(--fx-danger-wash);
  opacity: 0;
}

.fx-slip-x {
  position: fixed;
  top: 0;
  left: 0;
  pointer-events: none;
  contain: layout style;
}

.fx-slip-y {
  pointer-events: none;
}

.fx-slip-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: 196px;
  height: 26px;
  padding: 0 10px 0 8px;
  border-radius: 6px;
  background: var(--fx-paper);
  border: 1px solid var(--fx-border);
  box-shadow: var(--fx-shadow);
  color: var(--fx-charcoal);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  opacity: 0;
  transform-origin: right center;
}

.fx-slip-bar {
  width: 3px;
  height: 14px;
  border-radius: 2px;
  background: var(--fx-sage-bar);
  flex: none;
}

.fx-slip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.fx-slip-error-overlay {
  position: absolute;
  inset: -1px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px 0 8px;
  border-radius: 6px;
  background: var(--fx-danger-surface);
  border: 1px solid var(--fx-danger-border);
  color: var(--fx-danger);
  opacity: 0;
  pointer-events: none;
}

.fx-slip-error-overlay .fx-slip-bar {
  background: var(--fx-danger);
}

.fx-dock-pulse {
  position: fixed;
  right: 2px;
  top: 50%;
  width: 3px;
  height: 24px;
  margin-top: -12px;
  border-radius: 2px;
  background: var(--fx-sage);
  opacity: 0;
  transform-origin: center center;
  pointer-events: none;
}

.fx-echo-anchor {
  position: fixed;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}

.fx-echo-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--fx-paper);
  border: 1px solid var(--fx-border);
  box-shadow: var(--fx-shadow);
  color: var(--fx-charcoal);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  opacity: 0;
}

.fx-echo-pill[data-tone='danger'] {
  background: var(--fx-danger-surface);
  border-color: var(--fx-danger-border);
  color: var(--fx-danger);
}

.fx-echo-dot {
  width: 5px;
  height: 5px;
  border-radius: 9999px;
  background: var(--fx-sage);
  flex: none;
}

.fx-echo-pill[data-tone='danger'] .fx-echo-dot {
  background: var(--fx-danger);
}

.fx-echo-assoc {
  max-width: min(280px, calc(100vw - 28px));
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--fx-paper);
  border: 1px solid var(--fx-border);
  box-shadow: var(--fx-shadow);
  color: var(--fx-charcoal);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.35;
  opacity: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
`
