/**
 * 试用令牌签发用 Turnstile 失败态（core 模型）。
 * 仅记 lastFailedAt / count / 可选 reason；禁止持久化 token。
 */

import { z } from 'zod'

/** chrome.storage.local：Turnstile 后台失败态（试用签发冷却）。 */
export const TURNSTILE_CAPTCHA_STATE_STORAGE_KEY = 'yiveno:turnstile_captcha_state' as const

/**
 * 旧匿名 captcha 键（C2 启动清理读一次后删除）。
 * 新写入只用 {@link TURNSTILE_CAPTCHA_STATE_STORAGE_KEY}。
 */
export const LEGACY_ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY = 'yiveno:anonymous_captcha_state' as const

/** 旧 pending 匿名会话键（C2 启动清理）。 */
export const LEGACY_PENDING_ANON_SESSION_STORAGE_KEY = 'yiveno:pending_anon_session' as const

/** 旧 anon exchange 401 backoff 键（C2 启动清理）。 */
export const LEGACY_ANON_EXCHANGE_401_BACKOFF_STORAGE_KEY =
  'yiveno:anon_exchange_401_backoff' as const

/** 后台 Turnstile 冷却（24h）；冷却内不开 tab。 */
export const TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS = 24 * 60 * 60 * 1000

/** Turnstile 失败原因：桥超时 / 开页或其它不可达。 */
export const TurnstileCaptchaFailureReasonSchema = z.enum([
  'timeout', // 桥等待超时
  'unreachable' // 开页失败或其它不可达
])

export type TurnstileCaptchaFailureReason = z.infer<typeof TurnstileCaptchaFailureReasonSchema>

export const TurnstileCaptchaStateSchema = z.object({
  lastFailedAt: z.string().datetime(),
  count: z.number().int().nonnegative(),
  reason: TurnstileCaptchaFailureReasonSchema.optional()
})

export type TurnstileCaptchaState = z.infer<typeof TurnstileCaptchaStateSchema>
