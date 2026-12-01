/**
 * 画像批准/忽略 busy 守卫（纯函数，供 Side Panel 与单测共用）。
 */

/** 单条：fact 已在 busy 集合则跳过。 */
export function shouldSkipPortraitFactAction(
  busyFactIds: ReadonlySet<string>,
  factId: string
): boolean {
  return busyFactIds.has(factId)
}

/** 整簇：过滤已 busy 的 factId；全 busy 时返回空数组。 */
export function selectIdlePortraitFactIds(
  busyFactIds: ReadonlySet<string>,
  factIds: readonly string[]
): string[] {
  return factIds.filter(factId => !busyFactIds.has(factId))
}

/**
 * 整簇写库后的失败 toast key。
 * failCount≤0 → null；ok 全空 → 全失败；否则部分失败。
 */
export function portraitActionFailureToastKey(
  okCount: number,
  failCount: number
): 'portrait_action_failed' | 'portrait_action_partial_failed' | null {
  if (failCount <= 0) {
    return null
  }
  return okCount === 0 ? 'portrait_action_failed' : 'portrait_action_partial_failed'
}
