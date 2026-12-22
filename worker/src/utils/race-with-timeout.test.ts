import { describe, expect, test } from 'bun:test'

import { resolveHostedRemainingMs } from '../services/ai/hosted-provider-budget'
import { isTimeoutAbortError, raceWithTimeout } from './race-with-timeout'

describe('raceWithTimeout', () => {
  test('预算内完成 → 原值', async () => {
    const value = await raceWithTimeout(Promise.resolve(42), 1_000)
    expect(value).toBe(42)
  })

  test('超时 → TimeoutError', async () => {
    const slow = new Promise<number>(resolve => {
      setTimeout(() => resolve(1), 200)
    })
    let caught: unknown
    try {
      await raceWithTimeout(slow, 20)
    } catch (err) {
      caught = err
    }
    expect(isTimeoutAbortError(caught)).toBe(true)
  })

  test('timeoutMs≤0 → 立即 TimeoutError', async () => {
    let caught: unknown
    try {
      await raceWithTimeout(Promise.resolve(1), 0)
    } catch (err) {
      caught = err
    }
    expect(isTimeoutAbortError(caught)).toBe(true)
  })

  test('前置慢 IO：按剩余预算掐断，总耗时不显著超预算', async () => {
    const startedAt = Date.now()
    const deadlineAt = startedAt + 120
    const slow = new Promise<boolean>(resolve => {
      setTimeout(() => resolve(true), 2_000)
    })
    const remaining = resolveHostedRemainingMs(deadlineAt, Date.now())
    const t0 = Date.now()
    let caught: unknown
    try {
      await raceWithTimeout(slow, remaining)
    } catch (err) {
      caught = err
    }
    expect(isTimeoutAbortError(caught)).toBe(true)
    expect(Date.now() - t0).toBeLessThan(500)
    expect(Date.now() - startedAt).toBeLessThan(500)
  })
})
