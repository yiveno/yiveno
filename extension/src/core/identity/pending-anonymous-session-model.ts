/**
 * 匿名待交换会话 / captcha 态：键与类型（无 Zod）。
 * Schema 仍在 `pending-anonymous-session.ts`。
 */

/** chrome.storage.local 键名（独立于 device / legacy auth）。 */
export const PENDING_ANON_SESSION_STORAGE_KEY = 'yiveno:pending_anon_session' as const

/** exchange 失败后的最小重试间隔（15 分钟）。 */
export const PENDING_ANON_EXCHANGE_RETRY_INTERVAL_MS = 15 * 60 * 1000

/**
 * exchange 连续 401（invalid_token）后的熔断窗口（60 分钟）。
 */
export const ANON_EXCHANGE_401_BACKOFF_MS = 60 * 60 * 1000

/** chrome.storage.local 键：401 熔断状态（清除 pending 时不动）。 */
export const ANON_EXCHANGE_401_BACKOFF_STORAGE_KEY = 'yiveno:anon_exchange_401_backoff' as const

/**
 * 匿名 Turnstile 失败态（跨 SW 重启）。
 * 仅记时间、次数与可选原因；禁止写入 captcha token。
 */
export const ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY = 'yiveno:anonymous_captcha_state' as const

/** 后台自动开 Turnstile 页的冷却窗口（24 小时）。 */
export const ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS = 24 * 60 * 60 * 1000

/** access 过期判定的时钟偏差余量。 */
export const PENDING_ANON_ACCESS_CLOCK_SKEW_MS = 60_000

/** 匿名 captcha 失败原因（UI 次级状态行选用文案）。 */
export type AnonymousCaptchaFailureReason = 'timeout' | 'unreachable'

export type AnonymousCaptchaState = {
  /** 最近一次失败时间（ISO） */
  lastFailedAt: string
  /** 累计失败次数（本机；成功清零） */
  count: number
  /** 最近一次失败原因；旧状态无此字段时 UI 按 unreachable 呈现 */
  reason?: AnonymousCaptchaFailureReason | undefined
}

export type PendingAnonymousSession = {
  /** 瞬态 Supabase access（仅 exchange / 自身 refresh） */
  accessToken: string
  /** GoTrue refresh；过期时先 refresh 再 exchange */
  refreshToken?: string | undefined
  /** 匿名用户 UUID */
  userId: string
  /** access 过期时间（ISO） */
  expiresAt: string
  /** 本机首次写入时间（ISO） */
  createdAt: string
  /** 最近一次 exchange 尝试时间（ISO）；用于退避 */
  lastExchangeAttemptAt?: string | undefined
}

export type AnonExchange401Backoff = {
  /** 最近一次 exchange 401 时间（ISO） */
  last401At: string
  /** 累计 401 次数（本机；成功清零） */
  count: number
}

/** 日志用：只暴露 token 末 4 字符（与 device token 同口径）。 */
export function maskPendingAccessTokenForLog(accessToken: string): string {
  if (accessToken.length <= 4) {
    return '****'
  }
  return `…${accessToken.slice(-4)}`
}
