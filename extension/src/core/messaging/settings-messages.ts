import type { UserSettings } from '@/core/settings/user-settings'
import type { BackgroundMessageScope } from '@/core/messaging/constants'
import { z } from 'zod'

/** Settings 面向 UI 的稳定错误码。 */
export const SettingsErrorCodeSchema = z.enum([
  'SETTINGS_READ_FAILED', // 读取设置失败
  'SETTINGS_UPDATE_FAILED', // 更新设置失败
  'SETTINGS_SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN', // 划选可配置动作全关（须留一或关总开关）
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
  tier: 'free' | 'pro' | 'anonymous' | 'trial'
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

/** 读取托管 Clue LLM 配额（须登录）。 */
export type GetAiHostedQuotaMessage = {
  scope: BackgroundMessageScope
  type: 'GET_AI_HOSTED_QUOTA'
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
