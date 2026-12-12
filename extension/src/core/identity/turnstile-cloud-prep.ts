/**
 * 试用令牌云端准备态：派生准备行 + 失败文案 key + 冷却倒计时。
 * 失败态靠系统自愈重试；UI 只作次级状态说明，不要求用户操作。
 */

import type { TurnstileCaptchaFailureReason } from '@/core/identity/turnstile-captcha-state'

/** 准备阶段云端验证状态（Gate / 首存空态共用）。 */
export type CloudPreparationStatus = 'preparing' | 'ready' | 'failed'

/**
 * 由鉴权快照派生准备阶段云端状态行。
 * signedIn 未知 → null（不渲染）；失败优先于 pending。
 */
export function resolveCloudPreparationStatus(input: {
  signedIn: boolean | null
  /** 未登录且尚无试用令牌（准备中） */
  trialTokenPending: boolean
  turnstileCaptchaRetryNeeded: boolean
}): CloudPreparationStatus | null {
  if (input.signedIn === null) {
    return null
  }
  if (input.turnstileCaptchaRetryNeeded) {
    return 'failed'
  }
  if (input.trialTokenPending) {
    return 'preparing'
  }
  return 'ready'
}

/**
 * 失败态次级文案 key：旧状态无 reason 按 unreachable。
 */
export function resolveCloudPrepFailedCopyKey(
  reason: TurnstileCaptchaFailureReason | null | undefined
): 'sidepanel_cloud_prep_failed_timeout' | 'sidepanel_cloud_prep_failed_unreachable' {
  if (reason === 'timeout') {
    return 'sidepanel_cloud_prep_failed_timeout'
  }
  return 'sidepanel_cloud_prep_failed_unreachable'
}

/**
 * 距下次可自愈重试的剩余毫秒。
 * 已到期 → 0；ISO 无效 → null。
 */
export function msUntilCaptchaRetry(retryAtIso: string, nowMs: number): number | null {
  const retryAtMs = Date.parse(retryAtIso)
  if (!Number.isFinite(retryAtMs)) {
    return null
  }
  return Math.max(0, retryAtMs - nowMs)
}
