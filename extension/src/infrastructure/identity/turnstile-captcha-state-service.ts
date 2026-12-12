/**
 * 试用 Turnstile 失败态读写（`yiveno:turnstile_captcha_state`）。
 */

import {
  TURNSTILE_CAPTCHA_STATE_STORAGE_KEY,
  TurnstileCaptchaStateSchema,
  type TurnstileCaptchaFailureReason,
  type TurnstileCaptchaState
} from '@/core/identity/turnstile-captcha-state'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 读取 Turnstile captcha 失败态。 */
export async function getTurnstileCaptchaState(): Promise<TurnstileCaptchaState | null> {
  return readChromeStorageLocal(TURNSTILE_CAPTCHA_STATE_STORAGE_KEY, TurnstileCaptchaStateSchema)
}

/** 写入 / 累加一次失败记录（默认原因 unreachable）。 */
export async function recordTurnstileCaptchaFailure(
  reason: TurnstileCaptchaFailureReason = 'unreachable'
): Promise<TurnstileCaptchaState> {
  const existing = await getTurnstileCaptchaState()
  const next: TurnstileCaptchaState = {
    lastFailedAt: new Date().toISOString(),
    count: (existing?.count ?? 0) + 1,
    reason
  }
  const parsed = TurnstileCaptchaStateSchema.parse(next)
  await writeChromeStorageLocal(TURNSTILE_CAPTCHA_STATE_STORAGE_KEY, parsed)
  return parsed
}

/** 清除失败态（试用令牌建成或已正式登录）。 */
export async function clearTurnstileCaptchaState(): Promise<void> {
  await removeChromeStorageLocal(TURNSTILE_CAPTCHA_STATE_STORAGE_KEY)
}
