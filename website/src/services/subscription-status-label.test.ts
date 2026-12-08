/**
 * 订阅 status 本地化映射（UIUX-24）。
 */
import { describe, expect, it } from 'vitest'

import { subscriptionStatusMessageKey } from './subscription-status-label'
import { t } from '../i18n/t'

describe('subscriptionStatusMessageKey（UIUX-24）', () => {
  it('已知枚举映射到本地化键，且 en/zh 非空', () => {
    expect(subscriptionStatusMessageKey('active')).toBe('account.plan.status.active')
    expect(t('account.plan.status.active', 'en')).toBe('Active')
    expect(t('account.plan.status.active', 'zh_CN')).toBe('有效')
    expect(t('account.plan.status.past_due', 'zh_CN')).toBe('逾期')
  })

  it('未知状态诚实回退，不回传原始枚举字面量', () => {
    expect(subscriptionStatusMessageKey('weird_enum')).toBe('account.plan.status.unknown')
    expect(t('account.plan.status.unknown', 'en')).not.toContain('weird_enum')
    expect(t('account.plan.status.unknown', 'zh_CN')).not.toContain('weird_enum')
  })
})
