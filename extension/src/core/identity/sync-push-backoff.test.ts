import { describe, expect, it } from 'vitest'

import {
  MEMORY_SYNC_PUSH_BACKOFF_MAX_MS,
  buildNextPushBackoff,
  computePushBackoffDelayMs,
  isPushBackoffActive
} from '@/core/identity/sync-push-backoff'

describe('sync-push-backoff', () => {
  it('指数增长并封顶', () => {
    expect(computePushBackoffDelayMs(0)).toBe(60_000)
    expect(computePushBackoffDelayMs(1)).toBe(120_000)
    expect(computePushBackoffDelayMs(10)).toBe(MEMORY_SYNC_PUSH_BACKOFF_MAX_MS)
  })

  it('buildNext 推进 attempt 与 nextRetryAt', () => {
    const nowMs = Date.parse('2026-01-01T00:00:00.000Z')
    const first = buildNextPushBackoff({ previous: undefined, nowMs, lastErrorCode: 'http_500' })
    expect(first.attemptCount).toBe(1)
    expect(first.lastErrorCode).toBe('http_500')
    expect(Date.parse(first.nextRetryAt)).toBe(nowMs + 60_000)

    const second = buildNextPushBackoff({ previous: first, nowMs: nowMs + 1000 })
    expect(second.attemptCount).toBe(2)
    expect(Date.parse(second.nextRetryAt)).toBe(nowMs + 1000 + 120_000)
  })

  it('未到期 active；到期后放行', () => {
    const backoff = buildNextPushBackoff({
      previous: undefined,
      nowMs: Date.parse('2026-01-01T00:00:00.000Z')
    })
    expect(isPushBackoffActive(backoff, Date.parse('2026-01-01T00:00:30.000Z'))).toBe(true)
    expect(isPushBackoffActive(backoff, Date.parse('2026-01-01T00:01:00.000Z'))).toBe(false)
  })
})
