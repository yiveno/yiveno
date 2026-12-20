/**
 * Getting Started sticky footer 与 AppScrollJump 底边距同源表达式。
 * footer 定高（CLS 批3）不动；胶囊 inset 须严格大于 footer 高。
 */

/** 与 `.getting-started__footer` height 同源：上下 pad + AppButton 40。 */
export const GETTING_STARTED_FOOTER_HEIGHT_CSS =
  'calc(var(--space-md) + 40px + var(--space-md))' as const

/**
 * 胶囊+环 footprint 距底 = footer 高 + `--space-sm` + `--space-2xs`
 *（环外伸约半线宽+间隙，须大于 sticky footer，不压 Continue）。
 */
export const GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS =
  'calc(var(--space-md) + 40px + var(--space-md) + var(--space-sm) + var(--space-2xs))' as const
