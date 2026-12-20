/**
 * 结果卡悬停预览：延迟常量（与 CSS interest-delay / 设计标准 §6.2.6 同源）。
 * 摆放 / Esc / 滚动收起改 UA：popover=hint + interestfor + CSS anchor。
 */

/** 悬停多久后出浮层（避免划过闪烁；设计标准 §6.2.6）。 */
export const RECALL_CARD_PREVIEW_HOVER_DELAY_MS = 600

/**
 * 为结果卡生成唯一 CSS anchor-name（dashed-ident）。
 * 同页多卡不得共用一名，否则抢锚。
 */
export function recallHoverPreviewAnchorName(cardId: string): string {
  const safe = cardId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
  return `--recall-hover-${safe}`
}

/**
 * 为结果卡生成唯一 preview 气泡 id（interestfor 目标）。
 */
export function recallHoverPreviewElementId(cardId: string): string {
  const safe = cardId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
  return `recall-hover-preview-${safe}`
}
