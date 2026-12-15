import { describe, expect, it } from 'vitest'

import {
  CLOCK_SKEW_TOLERANCE_MS,
  SubscriptionSnapshotSchema,
  isSubscriptionSnapshotFresh,
  isSubscriptionSnapshotSoftFresh
} from '@/core/identity/subscription-snapshot'

const base = {
  isPro: true,
  tier: 'pro' as const,
  status: 'active' as const,
  cancelAtPeriodEnd: false,
  fetchedAt: '2026-12-01T12:00:00.000Z'
}

describe('SubscriptionSnapshotSchema', () => {
  it('接受 currentPeriodEnd 带 +00:00 偏移（Supabase timestamptz）', () => {
    const parsed = SubscriptionSnapshotSchema.parse({
      ...base,
      currentPeriodEnd: '2027-01-01T13:53:31.333939+00:00'
    })
    expect(parsed.currentPeriodEnd).toBe('2027-01-01T13:53:31.333939+00:00')
  })

  it('接受 currentPeriodEnd 的 Z 格式', () => {
    const parsed = SubscriptionSnapshotSchema.parse({
      ...base,
      currentPeriodEnd: '2027-01-01T13:53:31.333Z'
    })
    expect(parsed.currentPeriodEnd).toBe('2027-01-01T13:53:31.333Z')
  })

  it('拒绝非法时间字符串', () => {
    const result = SubscriptionSnapshotSchema.safeParse({
      ...base,
      currentPeriodEnd: 'not-a-datetime'
    })
    expect(result.success).toBe(false)
  })

  it('接受 currentPeriodEnd 为 null', () => {
    const parsed = SubscriptionSnapshotSchema.parse({
      ...base,
      currentPeriodEnd: null
    })
    expect(parsed.currentPeriodEnd).toBeNull()
  })

  it('旧快照无 planId → 仍解析成功', () => {
    const parsed = SubscriptionSnapshotSchema.parse({
      ...base,
      currentPeriodEnd: null
    })
    expect(parsed.planId).toBeUndefined()
  })

  it('接受 planId 四枚举与 null', () => {
    expect(
      SubscriptionSnapshotSchema.parse({
        ...base,
        currentPeriodEnd: null,
        planId: 'pro_monthly'
      }).planId
    ).toBe('pro_monthly')
    expect(
      SubscriptionSnapshotSchema.parse({
        ...base,
        currentPeriodEnd: null,
        planId: null
      }).planId
    ).toBeNull()
  })

  it('拒绝未知 planId', () => {
    const result = SubscriptionSnapshotSchema.safeParse({
      ...base,
      currentPeriodEnd: null,
      planId: 'enterprise_yearly'
    })
    expect(result.success).toBe(false)
  })
})

describe('fetchedAt 时钟抖动', () => {
  const nowMs = Date.parse('2026-12-15T12:00:00.000Z')

  it('未来超过 60s → 软窗与硬上限均不新鲜', () => {
    const future = new Date(nowMs + CLOCK_SKEW_TOLERANCE_MS + 1).toISOString()
    expect(isSubscriptionSnapshotSoftFresh({ fetchedAt: future }, nowMs)).toBe(false)
    expect(isSubscriptionSnapshotFresh({ fetchedAt: future }, nowMs)).toBe(false)
  })

  it('未来 60s 内抖动 → 仍判新鲜', () => {
    const jitter = new Date(nowMs + CLOCK_SKEW_TOLERANCE_MS - 1).toISOString()
    expect(isSubscriptionSnapshotSoftFresh({ fetchedAt: jitter }, nowMs)).toBe(true)
    expect(isSubscriptionSnapshotFresh({ fetchedAt: jitter }, nowMs)).toBe(true)
  })
})
