/**
 * page-snapshot-reader：损坏信封按 miss；合法信封按 TTL 判定。
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/data-service/api-env', () => ({
  getDataServiceApiEnv: () => 'http://localhost:8787'
}))

import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import { interpretPageSnapshotEnvelope } from '@/infrastructure/data-service/page-snapshot-reader'

const ACCOUNT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const validData = {
  identity: { valid: true, userId: ACCOUNT_ID },
  subscription: {
    isPro: false,
    tier: 'free' as const,
    status: 'inactive' as const,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    planId: null
  },
  subscriptionError: null,
  preferredName: 'Ada',
  preferredNameError: null
}

describe('interpretPageSnapshotEnvelope', () => {
  it('合法新鲜信封 → fresh', () => {
    const raw = makeCacheEnvelope({
      resourceKey: 'account.context',
      scopeKey: ACCOUNT_ID,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: validData
    })
    const result = interpretPageSnapshotEnvelope({
      resourceKey: 'account.context',
      scopeKey: ACCOUNT_ID,
      raw,
      nowMs: Date.now()
    })
    expect(result.status).toBe('fresh')
  })

  it('meta 数值非法（NaN fetchedAt）→ miss / unknown', () => {
    const raw = {
      ...makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: ACCOUNT_ID,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: validData
      }),
      fetchedAtMs: Number.NaN
    }
    const result = interpretPageSnapshotEnvelope({
      resourceKey: 'account.context',
      scopeKey: ACCOUNT_ID,
      raw
    })
    expect(result).toEqual({ status: 'unknown', reason: 'miss' })
  })

  it('data 结构不符 → miss / unknown（不返回 fresh）', () => {
    const raw = {
      schemaVersion: 1,
      resourceKey: 'account.context',
      scopeKey: ACCOUNT_ID,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: { broken: true }
    }
    const result = interpretPageSnapshotEnvelope({
      resourceKey: 'account.context',
      scopeKey: ACCOUNT_ID,
      raw
    })
    expect(result).toEqual({ status: 'unknown', reason: 'miss' })
  })

  it('scope 不匹配 → miss', () => {
    const raw = makeCacheEnvelope({
      resourceKey: 'account.context',
      scopeKey: ACCOUNT_ID,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: validData
    })
    const result = interpretPageSnapshotEnvelope({
      resourceKey: 'account.context',
      scopeKey: 'other-user',
      raw
    })
    expect(result).toEqual({ status: 'unknown', reason: 'miss' })
  })
})
