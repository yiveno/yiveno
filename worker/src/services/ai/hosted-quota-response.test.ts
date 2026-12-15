/**
 * 托管配额公开摘要：与 GET /hosted/quota 字段对齐。
 */
import { describe, expect, test } from 'bun:test'

import {
  toHostedQuotaPublicSummary,
  toTrialHostedQuotaPublicSummary
} from './hosted-quota-response'

describe('hosted-quota-response', () => {
  test('正式账号摘要含 monthKey / resetsAt', () => {
    const summary = toHostedQuotaPublicSummary(
      {
        used: 3,
        limit: 30,
        remaining: 27,
        monthKey: '2026-12',
        dailyUsed: 1,
        dailyLimit: 20,
        dailyRemaining: 19,
        tier: 'free',
        resetsAt: '2027-01-01T00:00:00.000Z'
      },
      'deepseek-chat'
    )
    expect(summary).toEqual({
      model: 'deepseek-chat',
      tier: 'free',
      used: 3,
      limit: 30,
      remaining: 27,
      dailyUsed: 1,
      dailyLimit: 20,
      dailyRemaining: 19,
      monthKey: '2026-12',
      resetsAt: '2027-01-01T00:00:00.000Z'
    })
  })

  test('试用摘要 monthKey=lifetime 且可附 embed', () => {
    const summary = toTrialHostedQuotaPublicSummary({
      model: 'deepseek-chat',
      llm: {
        tier: 'trial',
        used: 2,
        limit: 15,
        remaining: 13,
        dailyUsed: 2,
        dailyLimit: 15,
        dailyRemaining: 13,
        resetsAt: null
      },
      embed: { used: 1, limit: 30, remaining: 29 }
    })
    expect(summary.monthKey).toBe('lifetime')
    expect(summary.embedRemaining).toBe(29)
    expect(summary.tier).toBe('trial')
  })
})
