/** 删除单条了解的三选一模式。 */
export type DeletePortraitUnderstandingMode =
  | 'fact_only' // 只删这条了解（默认）
  | 'with_source' // 连源一起删
  | 'suppress_source_type' // 置 invalid + 抑制同 value 同 source type

/**
 * 事实是否含不可在此 with_source 删除的源（行为 / 命题推断）。
 * UI 预禁用与后台拒绝共用。
 */
export function portraitFactHasNonDeletableSourceHere(
  sources: readonly { type: string }[]
): { blocked: true; hint: 'behavior' | 'inference' } | { blocked: false } {
  const hasBehavior = sources.some(s => s.type === 'behavior')
  if (hasBehavior) {
    return { blocked: true, hint: 'behavior' }
  }
  const hasInference = sources.some(s => s.type === 'inference')
  if (hasInference) {
    return { blocked: true, hint: 'inference' }
  }
  return { blocked: false }
}
