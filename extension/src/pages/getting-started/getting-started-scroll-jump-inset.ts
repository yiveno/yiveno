/**
 * Getting Started sticky footer 与 AppScrollJump 底边距同源表达式。
 * footer 定高（CLS 批3）不动；胶囊 inset 须严格大于 footer 高。
 */

/** 与 `.getting-started__footer` height 同源：上下 pad + AppButton 40。 */
export const GETTING_STARTED_FOOTER_HEIGHT_CSS =
  'calc(var(--space-md) + 40px + var(--space-md))' as const

/**
 * 胶囊距底 = footer 高各项 + `--space-sm` 空隙（比 footer 多一段，不压 Continue）。
 */
export const GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS =
  'calc(var(--space-md) + 40px + var(--space-md) + var(--space-sm))' as const
