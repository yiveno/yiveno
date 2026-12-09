/**
 * MemoryItem 捕获入口类型（无 Zod）。
 * Schema 仍在 `capture-entry.ts`。
 */

/**
 * MemoryItem 捕获入口。
 * - popup：遗留 capture 入口枚举（原 Action Popup 时代默认来源；≠ 现行 Side Panel 主壳）
 * - context_menu：右键菜单
 * - selection_toolbar：划词浮层
 * - omnibox：地址栏
 * - shortcut：快捷键
 * - sync：Chrome 书签同步
 * - import：书签导入
 * - getting_started：安装引导演示页
 * - region_capture：框选保存（右键/命令触发拖拽框）
 * - manual：Vault 手动录入正文
 */
export type CaptureEntry =
  | 'popup'
  | 'context_menu'
  | 'selection_toolbar'
  | 'omnibox'
  | 'shortcut'
  | 'sync'
  | 'import'
  | 'getting_started'
  | 'region_capture'
  | 'manual'
