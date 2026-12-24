/** 设置页纯助手（无 Vue 状态依赖）。 */

/** 账号区 Pro 提示：订阅快照已知且已登录非 Pro 才渲染（避免默认 Free 闪现）。 */
export function shouldShowAccountSyncProHint(input: {
  subscriptionKnown: boolean
  signedIn: boolean
  subscriptionIsPro: boolean
}): boolean {
  return input.subscriptionKnown && input.signedIn && !input.subscriptionIsPro
}

/** 账号区同步计数/状态行：sync 状态已知才渲染真实值（避免 0/0 /「未开启」假值）。 */
export function shouldShowAccountSyncFacts(input: { syncStatusKnown: boolean }): boolean {
  return input.syncStatusKnown
}

/** GET_SYNC_STATUS 计数字段：缺字段 / 非有限数 → null（禁止填 0 当已同步）。 */
export function readSyncStatusCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}
