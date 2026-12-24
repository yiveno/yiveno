import { FORCE_FRESH_REASONS } from '@/core/data-service/force-fresh-reason'
import type { UserSettings } from '@/core/settings/user-settings'
import { UserSettingsPatchSchema } from '@/core/settings/user-settings'
import type { BackgroundMessageScope } from '@/core/messaging/constants'
import { z } from 'zod'
import type { HostedQuotaTier } from '@yiveno/types'

/** UPDATE_USER_SETTINGS payload（局部 patch） */
export const UpdateUserSettingsPayloadSchema = UserSettingsPatchSchema

export function parseUpdateUserSettingsPayload(
  value: unknown
): z.infer<typeof UpdateUserSettingsPayloadSchema> {
  return UpdateUserSettingsPayloadSchema.parse(value)
}

/** GET_AI_HOSTED_QUOTA 可选 payload */
export const GetAiHostedQuotaPayloadSchema = z
  .object({
    refresh: z.boolean().optional(),
    forceReason: z.enum(FORCE_FRESH_REASONS).optional()
  })
  .optional()

export function parseGetAiHostedQuotaPayload(
  value: unknown
): z.infer<typeof GetAiHostedQuotaPayloadSchema> {
  return GetAiHostedQuotaPayloadSchema.parse(value)
}

/** Settings 面向 UI 的稳定错误码。 */
export const SettingsErrorCodeSchema = z.enum([
  'SETTINGS_READ_FAILED', // 读取设置失败
  'SETTINGS_UPDATE_FAILED', // 更新设置失败
  'AI_HOSTED_QUOTA_AUTH_REQUIRED', // 读托管配额须登录
  'AI_HOSTED_QUOTA_FAILED', // 读托管配额失败（服务端 / 未知）
  'AI_HOSTED_QUOTA_OFFLINE' // 读托管配额时浏览器离线
])

export type SettingsErrorCode = z.infer<typeof SettingsErrorCodeSchema>

/** 托管 Clue LLM 配额快照（与 Worker 对齐）。 */
export type AiHostedQuotaSnapshot = {
  model: string
  /** free=登录免费档；pro=有效 Pro；anonymous=试用终身档 */
  /** free/pro=正式；anonymous=匿名账号试用；trial=安装级试用令牌 */
  tier: HostedQuotaTier
  used: number
  limit: number
  remaining: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  monthKey: string
  /** 下个 UTC 月界；匿名 null；旧 Worker 可缺 */
  resetsAt?: string | null
  /** 匿名试用 embedding 终身计数（正式档通常缺省） */
  embedUsed?: number
  embedLimit?: number
  embedRemaining?: number
}

/** 读取用户设置。 */
export type GetUserSettingsMessage = {
  scope: BackgroundMessageScope
  type: 'GET_USER_SETTINGS'
}

export type GetUserSettingsResponse =
  | {
      ok: true
      settings: UserSettings
    }
  | {
      ok: false
      errorCode: SettingsErrorCode
      error?: string
    }

/** 更新用户设置（局部 patch）。 */
export type UpdateUserSettingsMessage = {
  scope: BackgroundMessageScope
  type: 'UPDATE_USER_SETTINGS'
  payload: Partial<UserSettings>
}

export type UpdateUserSettingsResponse =
  | {
      ok: true
      settings: UserSettings
    }
  | {
      ok: false
      errorCode: SettingsErrorCode
      error?: string
    }

/** 读取托管 Clue LLM 配额（登录或安装级试用令牌）。 */
export type GetAiHostedQuotaMessage = {
  scope: BackgroundMessageScope
  type: 'GET_AI_HOSTED_QUOTA'
  payload?: {
    /** true 时强制打 Worker；默认走协调核热窗。 */
    refresh?: boolean
    /** force 原因（闭集）；缺省且 refresh 时按 user_explicit_retry */
    forceReason?:
      | 'user_explicit_retry'
      | 'post_checkout_return'
      | 'billing_portal_return'
      | 'sensitive_gate_check'
      | 'auth_401_recovery'
      | 'mutation_reconcile'
  }
}

export type GetAiHostedQuotaResponse =
  | {
      ok: true
      quota: AiHostedQuotaSnapshot
    }
  | {
      ok: false
      errorCode: SettingsErrorCode
      error?: string
    }

export type SettingsBackgroundMessage =
  GetUserSettingsMessage | UpdateUserSettingsMessage | GetAiHostedQuotaMessage

export type SettingsBackgroundResponse =
  GetUserSettingsResponse | UpdateUserSettingsResponse | GetAiHostedQuotaResponse
