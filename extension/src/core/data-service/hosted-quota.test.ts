/**
 * 托管配额摘要抽取：字段不全 → null（不得猜 0）。
 */
import { describe, expect, it } from 'vitest'

import { extractHostedQuotaSummary } from '@/core/data-service/hosted-quota'

describe('extractHostedQuotaSummary', () => {
  it('嵌套 quota 齐全 → 通过', () => {
    const summary = extractHostedQuotaSummary({
      text: 'ok',
      quota: {
        model: 'm',
        tier: 'free',
        used: 1,
        limit: 30,
        remaining: 29,
        dailyUsed: 1,
        dailyLimit: 20,
        dailyRemaining: 19,
        monthKey: '2026-12',
        resetsAt: '2027-01-01T00:00:00.000Z'
      }
    })
    expect(summary?.used).toBe(1)
    expect(summary?.monthKey).toBe('2026-12')
  })

  it('429 顶层字段齐全 → 通过', () => {
    const summary = extractHostedQuotaSummary({
      error: 'quota_exceeded',
      model: 'm',
      tier: 'pro',
      used: 600,
      limit: 600,
      remaining: 0,
      dailyUsed: 50,
      dailyLimit: 50,
      dailyRemaining: 0,
      monthKey: '2026-12',
      resetsAt: null
    })
    expect(summary?.remaining).toBe(0)
  })

  it('缺 monthKey → null（不猜）', () => {
    expect(
      extractHostedQuotaSummary({
        quota: {
          model: 'm',
          tier: 'free',
          used: 1,
          limit: 30,
          remaining: 29,
          dailyUsed: 1,
          dailyLimit: 20,
          dailyRemaining: 19
        }
      })
    ).toBeNull()
  })
})
