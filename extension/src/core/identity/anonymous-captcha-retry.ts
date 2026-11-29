/**
 * Settings：是否展示匿名试用 Turnstile 前景重试 / 待验证入口。
 * - failed：anonymousCaptchaRetryNeeded
 * - pending：匿名会话尚未创建（懒创建）
 * captcha 失败时无 device session（signedIn=false）；isAnonymous 仅在已建成匿名会话时为 true。
 * 孤儿态（binding 存在但无凭证）不显示。
 */

export function shouldShowAnonymousCaptchaRetry(state: {
  signedIn: boolean
  isAnonymous?: boolean
  anonymousCaptchaRetryNeeded: boolean
  /** 未登录且尚无匿名会话（无 binding / 无凭证） */
  anonymousSessionPending?: boolean
}): boolean {
  // failed 态：既有规则
  if (state.anonymousCaptchaRetryNeeded) {
    if (!state.signedIn) {
      return true
    }
    // 已登录且为匿名（防御：仍标需重试时可见）
    return state.isAnonymous === true
  }

  // pending 态：未登录且会话尚未创建
  if (state.anonymousSessionPending === true && !state.signedIn) {
    return true
  }

  return false
}

/** 准备阶段云端验证状态（Gate / 首存空态共用）。 */
export type CloudPreparationStatus = 'preparing' | 'ready' | 'failed'

/**
 * 由鉴权快照派生准备阶段云端状态行。
 * signedIn 未知 → null（不渲染）；失败优先于 pending。
 */
export function resolveCloudPreparationStatus(input: {
  signedIn: boolean | null
  anonymousSessionPending: boolean
  anonymousCaptchaRetryNeeded: boolean
}): CloudPreparationStatus | null {
  if (input.signedIn === null) {
    return null
  }
  if (input.anonymousCaptchaRetryNeeded) {
    return 'failed'
  }
  if (input.anonymousSessionPending) {
    return 'preparing'
  }
  return 'ready'
}
