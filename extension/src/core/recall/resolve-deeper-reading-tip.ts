/**
 * rules_fallback 更深理解轻提示：按失败 kind 分流（纯函数，供 Side Panel / 单测）。
 */

import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'
import type {
  ClueLlmFailureKind,
  ClueLlmFailureQuotaSnapshot
} from '@/core/recall/understand/clue-llm-failure-kind'

/** kind → i18n key（unknown 用既有泛化 key）。 */
export const DEEPER_READING_TIP_KEYS: Record<ClueLlmFailureKind, MessageKey> = {
  quota_monthly: 'sidepanel_recall_deeper_reading_quota_monthly',
  quota_daily: 'sidepanel_recall_deeper_reading_quota_daily',
  /** 匿名试用：文案在内联转正块；此处给无表单回退 */
  trial_quota_exhausted: 'sidepanel_recall_trial_sign_in_copy',
  anonymous_quota_exhausted: 'sidepanel_recall_trial_sign_in_copy',
  timeout: 'sidepanel_recall_deeper_reading_timeout',
  network: 'sidepanel_recall_deeper_reading_network',
  auth: 'sidepanel_recall_deeper_reading_auth',
  provider_error: 'sidepanel_recall_deeper_reading_provider_error',
  not_configured: 'sidepanel_recall_deeper_reading_not_configured',
  empty_response: 'sidepanel_recall_deeper_reading_empty_response',
  unknown: 'sidepanel_recall_deeper_reading_unavailable'
}

/** 配额快照缺失时的无数字退回文案 key。 */
const QUOTA_TIP_KEYS_WITHOUT_NUMBERS = {
  quota_monthly: 'sidepanel_recall_deeper_reading_quota_monthly_no_numbers',
  quota_daily: 'sidepanel_recall_deeper_reading_quota_daily_no_numbers'
} as const

/** tip 分流可选项（不改 kind 闭集）。 */
export type ResolveDeeperReadingTipOptions = {
  /**
   * 试用令牌鉴权失败：复用 provider_error 文案（「稍后再试」），禁止「重新登录」。
   * 探针仍按 kind=auth 剔除。
   */
  authSurface?: 'trial'
}

/**
 * 生成 deeper-reading tip 文案。
 * - 无 kind（或非 fallback 调用方）→ null（不显示）
 * - 配额类有完整快照 → 带数字插值；缺快照 → 无数字同义文案（不露出 $USED$ 原字面）
 * - 试用态 auth → provider_error 既有文案（不新写 i18n）
 */
export function resolveDeeperReadingTip(
  kind: ClueLlmFailureKind | undefined,
  translate: TranslateFn,
  quota?: ClueLlmFailureQuotaSnapshot,
  options?: ResolveDeeperReadingTipOptions
): string | null {
  if (!kind) {
    return null
  }
  if (kind === 'quota_monthly') {
    if (quota) {
      return translate(DEEPER_READING_TIP_KEYS.quota_monthly, [
        String(quota.used),
        String(quota.limit)
      ])
    }
    return translate(QUOTA_TIP_KEYS_WITHOUT_NUMBERS.quota_monthly)
  }
  if (kind === 'quota_daily') {
    if (quota) {
      return translate(DEEPER_READING_TIP_KEYS.quota_daily, [
        String(quota.dailyUsed),
        String(quota.dailyLimit)
      ])
    }
    return translate(QUOTA_TIP_KEYS_WITHOUT_NUMBERS.quota_daily)
  }
  if (kind === 'auth' && options?.authSurface === 'trial') {
    return translate(DEEPER_READING_TIP_KEYS.provider_error)
  }
  return translate(DEEPER_READING_TIP_KEYS[kind])
}
