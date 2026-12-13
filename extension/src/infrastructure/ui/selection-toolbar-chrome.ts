/**
 * 划选菜单 chrome 共享契约：图标闭集 + 必引用 design token 列表。
 * 注入浮层与 Settings 配置标签必须同源于此，防样式漂移。
 */

import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'
import type { SelectionToolbarActionId } from '@/core/settings/selection-toolbar-actions'

/** 与注入菜单 createIconActionButton 同源的动作图标。 */
export const SELECTION_TOOLBAR_ACTION_ICONS: Record<SelectionToolbarActionId, AppIconName> = {
  save: 'bookmark_add',
  find: 'format_quote',
  note: 'edit_note'
}

/** 共享 chrome CSS 必须出现的 design token（契约测试断言双面同源）。 */
export const SELECTION_TOOLBAR_CHROME_TOKENS = [
  '--border',
  '--radius-full',
  '--surface-accent-soft',
  '--shadow-ink-sm',
  '--accent-hover',
  '--radius',
  '--space-2xs',
  '--space-sm',
  '--yiveno-primary-alpha-10',
  '--focus-ring',
  '--disabled-filter',
  '--on-surface-muted'
] as const

/** 共享 chrome 必有类名（注入 + 配置）。 */
export const SELECTION_TOOLBAR_CHROME_CLASS_NAMES = [
  'toolbar',
  'action-button',
  'action-button--icon',
  'action-icon',
  'divider'
] as const

/** 配置面相对菜单的唯一允许差异类名。 */
export const SELECTION_TOOLBAR_CHROME_CONFIG_ONLY_CLASS_NAMES = [
  'action-button--labeled',
  'is-off'
] as const

/** 共享 chrome CSS 仓库相对路径（契约测试对拍）。 */
export const SELECTION_TOOLBAR_CHROME_CSS_PATH =
  'extension/src/infrastructure/ui/selection-toolbar-chrome.css' as const
