/**
 * 匿名 Turnstile 失败态读写（`yiveno:anonymous_captcha_state`）。
 * 仅记 lastFailedAt / count；禁止持久化 token。
 */

import {
  ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY,
  AnonymousCaptchaStateSchema,
  type AnonymousCaptchaState
} from '@/core/identity/pending-anonymous-session'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 读取匿名 captcha 失败态。 */
export async function getAnonymousCaptchaState(): Promise<AnonymousCaptchaState | null> {
  return readChromeStorageLocal(ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY, AnonymousCaptchaStateSchema)
}

/** 写入 / 累加一次失败记录。 */
export async function recordAnonymousCaptchaFailure(): Promise<AnonymousCaptchaState> {
  const existing = await getAnonymousCaptchaState()
  const next: AnonymousCaptchaState = {
    lastFailedAt: new Date().toISOString(),
    count: (existing?.count ?? 0) + 1
  }
  const parsed = AnonymousCaptchaStateSchema.parse(next)
  await writeChromeStorageLocal(ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY, parsed)
  return parsed
}

/** 清除失败态（会话建成或已登录）。 */
export async function clearAnonymousCaptchaState(): Promise<void> {
  await removeChromeStorageLocal(ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY)
}
