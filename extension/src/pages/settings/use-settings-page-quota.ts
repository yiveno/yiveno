/** 设置页域：托管 LLM 配额展示（纯重构，零行为变化）。 */
import type { Ref } from 'vue'
import { fetchAiHostedQuota } from '@/infrastructure/messaging/background-client'
import { tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageQuotaDeps = {
  signedIn: Ref<boolean>
  hasInstallTrialToken: Ref<boolean>
  hostedQuotaError: Ref<string>
  hostedQuotaText: Ref<string>
  hostedQuotaState: Ref<SettingsLoadState>
  hostedQuotaLoading: Ref<boolean>
  hostedQuotaUsed: Ref<number | null>
  hostedQuotaLimit: Ref<number | null>
  hostedQuotaDailyUsed: Ref<number | null>
  hostedQuotaDailyLimit: Ref<number | null>
  hostedQuotaResetsAt: Ref<string | null>
  trialLlmUsed: Ref<number | null>
  trialLlmRemaining: Ref<number | null>
  trialLlmLimit: Ref<number | null>
  trialEmbedRemaining: Ref<number | null>
  trialEmbedLimit: Ref<number | null>
}

export type UseSettingsPageQuotaApi = {
  applyHostedQuotaSnapshot: (quota: {
    tier: string
    used: number
    limit: number
    remaining: number
    dailyUsed: number
    dailyLimit: number
    resetsAt?: string | null
    embedRemaining?: number
    embedLimit?: number
  }) => Promise<void>
  loadHostedQuota: () => Promise<void>
}

export function useSettingsPageQuota(deps: UseSettingsPageQuotaDeps): UseSettingsPageQuotaApi {
  const {
    signedIn,
    hasInstallTrialToken,
    hostedQuotaError,
    hostedQuotaText,
    hostedQuotaState,
    hostedQuotaLoading,
    hostedQuotaUsed,
    hostedQuotaLimit,
    hostedQuotaDailyUsed,
    hostedQuotaDailyLimit,
    hostedQuotaResetsAt,
    trialLlmUsed,
    trialLlmRemaining,
    trialLlmLimit,
    trialEmbedRemaining,
    trialEmbedLimit
  } = deps

  /**
   * 刷新托管 Clue LLM 配额展示；匿名账号 / 安装级试用令牌另填 trial* 数字。
   * 开头不清空既有数字/文案：仅成功回包替换；失败保留旧值并字段级报错（试用不再静默）。
   * 未登录但有试用令牌时仍可读配额；无任何 Bearer → 引导登录。
   */
  async function applyHostedQuotaSnapshot(quota: {
    tier: string
    used: number
    limit: number
    remaining: number
    dailyUsed: number
    dailyLimit: number
    resetsAt?: string | null
    embedRemaining?: number
    embedLimit?: number
  }): Promise<void> {
    if (quota.tier === 'anonymous' || quota.tier === 'trial') {
      trialLlmUsed.value = quota.used
      trialLlmRemaining.value = quota.remaining
      trialLlmLimit.value = quota.limit
      hostedQuotaDailyUsed.value = quota.dailyUsed
      hostedQuotaDailyLimit.value = quota.dailyLimit
      hostedQuotaResetsAt.value = null
      if (typeof quota.embedRemaining === 'number' && typeof quota.embedLimit === 'number') {
        trialEmbedRemaining.value = quota.embedRemaining
        trialEmbedLimit.value = quota.embedLimit
      }
      hostedQuotaText.value = t('settings_ai_quota_summary', [
        t('settings_trial_account_title'),
        String(quota.used),
        String(quota.limit),
        String(quota.dailyUsed),
        String(quota.dailyLimit)
      ])
      hostedQuotaState.value = 'ready'
      return
    }
    hostedQuotaUsed.value = quota.used
    hostedQuotaLimit.value = quota.limit
    hostedQuotaDailyUsed.value = quota.dailyUsed
    hostedQuotaDailyLimit.value = quota.dailyLimit
    hostedQuotaResetsAt.value = typeof quota.resetsAt === 'string' ? quota.resetsAt : null
    hostedQuotaText.value = t('settings_ai_quota_summary', [
      quota.tier === 'pro'
        ? t('settings_subscription_tier_pro')
        : t('settings_subscription_tier_free'),
      String(quota.used),
      String(quota.limit),
      String(quota.dailyUsed),
      String(quota.dailyLimit)
    ])
    hostedQuotaState.value = 'ready'
  }

  async function loadHostedQuota(): Promise<void> {
    hostedQuotaError.value = ''
    if (!signedIn.value && !hasInstallTrialToken.value) {
      hostedQuotaText.value = t('settings_ai_quota_sign_in')
      hostedQuotaState.value = 'ready'
      hostedQuotaLoading.value = false
      return
    }
    hostedQuotaLoading.value = true
    if (hostedQuotaState.value !== 'ready') {
      hostedQuotaState.value = 'loading'
    }
    try {
      // 经 SW 协调核：热快照零网络；动作回填后不再单独多拉
      const response = await fetchAiHostedQuota()
      if (!response.ok) {
        if (!signedIn.value && response.errorCode === 'AI_HOSTED_QUOTA_AUTH_REQUIRED') {
          // 试用令牌缺失/失效：诚实引导登录，不装成有额度
          hostedQuotaText.value = t('settings_ai_quota_sign_in')
          hostedQuotaError.value = t('settings_trial_token_unavailable')
          hostedQuotaState.value = 'error'
          return
        }
        hostedQuotaError.value = tSettingsError(response.errorCode)
        hostedQuotaState.value = 'error'
        return
      }
      await applyHostedQuotaSnapshot(response.quota)
    } catch {
      hostedQuotaError.value = readBrowserOnline()
        ? t('settings_ai_quota_failed')
        : t('settings_ai_quota_failed_offline')
      hostedQuotaState.value = 'error'
    } finally {
      hostedQuotaLoading.value = false
    }
  }

  /**
   * 刷新同步状态。本机计数始终更新；远端仅 includeRemote 时写入并刷新 TTL。
   * `includeRemote` 缺省按当前分区 + 远端新鲜窗门控。
   */

  return {
    applyHostedQuotaSnapshot,
    loadHostedQuota
  }
}
