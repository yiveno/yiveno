import { z } from 'zod'

export {
  ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS,
  ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY,
  ANON_EXCHANGE_401_BACKOFF_MS,
  ANON_EXCHANGE_401_BACKOFF_STORAGE_KEY,
  PENDING_ANON_ACCESS_CLOCK_SKEW_MS,
  PENDING_ANON_EXCHANGE_RETRY_INTERVAL_MS,
  PENDING_ANON_SESSION_STORAGE_KEY,
  maskPendingAccessTokenForLog,
  type AnonExchange401Backoff,
  type AnonymousCaptchaFailureReason,
  type AnonymousCaptchaState,
  type PendingAnonymousSession
} from '@/core/identity/pending-anonymous-session-model'

/**
 * 匿名 signup 后、session_exchange 完成前的待交换会话。
 * 持久化以便 Worker 不可达时重试复用同一匿名用户，避免反复 mint。
 * 仅用于 exchange 及其 refresh；禁止写入 legacy `yiveno:auth_session`、禁止调 AI。
 */
export const PendingAnonymousSessionSchema = z.object({
  /** 瞬态 Supabase access（仅 exchange / 自身 refresh） */
  accessToken: z.string().min(1),
  /** GoTrue refresh；过期时先 refresh 再 exchange */
  refreshToken: z.string().min(1).optional(),
  /** 匿名用户 UUID */
  userId: z.uuid(),
  /** access 过期时间（ISO） */
  expiresAt: z.string().datetime(),
  /** 本机首次写入时间（ISO） */
  createdAt: z.string().datetime(),
  /** 最近一次 exchange 尝试时间（ISO）；用于退避 */
  lastExchangeAttemptAt: z.string().datetime().optional()
})

/** 401 熔断持久化形状。 */
export const AnonExchange401BackoffSchema = z.object({
  /** 最近一次 exchange 401 时间（ISO） */
  last401At: z.string().datetime(),
  /** 累计 401 次数（本机；成功清零） */
  count: z.number().int().positive()
})

/** 匿名 captcha 失败原因（UI 次级状态行选用文案）。 */
export const AnonymousCaptchaFailureReasonSchema = z.enum([
  'timeout', // 桥等待超时
  'unreachable' // 开页失败 / signup·exchange 等后续失败
])

/** 匿名 captcha 失败态持久化形状。 */
export const AnonymousCaptchaStateSchema = z.object({
  /** 最近一次失败时间（ISO） */
  lastFailedAt: z.string().datetime(),
  /** 累计失败次数（本机；成功清零） */
  count: z.number().int().positive(),
  /** 最近一次失败原因；旧状态无此字段时 UI 按 unreachable 呈现 */
  reason: AnonymousCaptchaFailureReasonSchema.optional()
})
