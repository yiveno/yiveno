/**
 * Detail export 条数上限（无 Zod）。
 * UI 选择态可静态引用；schema 仍在 detail-export.ts。
 */

/** Detail export 至少 1 条（Normative · §5.10.4）。 */
export const DETAIL_EXPORT_MIN_ITEMS = 1

/** MCP 单次 clue 响应条数上限（§5.10.5；与 UI 分轨）。 */
export const MCP_DETAIL_EXPORT_MAX_ITEMS = 5
