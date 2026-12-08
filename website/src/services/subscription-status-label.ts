/**
 * 订阅 status 枚举 → 官网 i18n 键（UIUX-24）。
 * 未知状态回退 unknown，禁止把原始枚举字面量直接插 UI。
 */

import type { WebsiteMessageKey } from '../i18n/en'

const STATUS_KEYS = {
  active: 'account.plan.status.active',
  past_due: 'account.plan.status.past_due',
  cancelled: 'account.plan.status.cancelled',
  expired: 'account.plan.status.expired',
  paused: 'account.plan.status.paused',
  inactive: 'account.plan.status.inactive'
} as const satisfies Record<string, WebsiteMessageKey>

/** 将订阅 status 映射为文案键；未知 → unknown。 */
export function subscriptionStatusMessageKey(status: string): WebsiteMessageKey {
  const normalized = status.trim().toLowerCase()
  if (normalized in STATUS_KEYS) {
    return STATUS_KEYS[normalized as keyof typeof STATUS_KEYS]
  }
  return 'account.plan.status.unknown'
}
