/**
 * 定价页结账回跳：verify 分类 + 轮询退避（纯函数，便于单测）。
 */

/** 确认轮询上限（含首次 verify）；超限 → 诚实 failed，禁止永久 confirming。 */
export const CHECKOUT_CONFIRM_MAX_ATTEMPTS = 5

/** attempt 从 0 起的退避毫秒；与 MAX 对齐。 */
const CHECKOUT_CONFIRM_BACKOFF_MS = [1500, 2500, 4000, 6500, 10000] as const

/**
 * 将 verify HTTP 状态分为瞬态 / 终态失败。
 * - 5xx / 429 / 408 → transient（可重试，不报 failed）
 * - 其它非 2xx → failed
 * - 2xx → ok_candidate（再看 body.success）
 */
export function classifyVerifyHttpStatus(status: number): 'ok_candidate' | 'transient' | 'failed' {
  if (status >= 200 && status < 300) return 'ok_candidate'
  if (status === 408 || status === 429 || status >= 500) return 'transient'
  return 'failed'
}

/**
 * 下一轮确认延迟。attempt 为「已完成的次数」（0=刚结束首次）；
 * 达上限返回 null → 调用方落 failed。
 */
export function nextCheckoutConfirmDelayMs(attemptCompleted: number): number | null {
  if (attemptCompleted >= CHECKOUT_CONFIRM_MAX_ATTEMPTS) return null
  const idx = Math.min(attemptCompleted, CHECKOUT_CONFIRM_BACKOFF_MS.length - 1)
  return CHECKOUT_CONFIRM_BACKOFF_MS[idx] ?? null
}

export type CheckoutVerifyOutcome = 'ok' | 'failed' | 'transient'

/**
 * 根据 verify 结果与已完成次数，决定 hint / 是否继续轮询。
 * subscriptionId 在 transient / 继续 pending 时必须保留。
 */
export function reduceCheckoutVerifyAttempt(input: {
  outcome: CheckoutVerifyOutcome
  attemptCompleted: number
  subscriptionId: string
}): {
  hint: 'pending' | 'failed'
  /** 下一轮延迟；null = 停（成功路径由调用方先查 Pro；失败路径停） */
  nextDelayMs: number | null
  /** 异常 / 瞬态路径必须带回，禁止清空 */
  subscriptionId: string
  terminalFailed: boolean
} {
  const { outcome, attemptCompleted, subscriptionId } = input
  if (outcome === 'ok') {
    return {
      hint: 'pending',
      nextDelayMs: nextCheckoutConfirmDelayMs(attemptCompleted),
      subscriptionId,
      terminalFailed: false
    }
  }
  if (outcome === 'failed') {
    return {
      hint: 'failed',
      nextDelayMs: null,
      subscriptionId,
      terminalFailed: true
    }
  }
  // transient
  const nextDelayMs = nextCheckoutConfirmDelayMs(attemptCompleted)
  if (nextDelayMs == null) {
    return {
      hint: 'failed',
      nextDelayMs: null,
      subscriptionId,
      terminalFailed: true
    }
  }
  return {
    hint: 'pending',
    nextDelayMs,
    subscriptionId,
    terminalFailed: false
  }
}
