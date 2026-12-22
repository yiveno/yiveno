/**
 * hosted 上游自动重试（deadline 制）：慢成功 / 时间门 / 不睡穿。
 * 时钟全部注入，不真等。
 */
import { describe, expect, test } from 'bun:test'
import { AiProviderError } from './ai-provider-error'
import {
  completeWithHostedRetry,
  isRetryableAiProviderKind,
  resolveHostedRetryDelayMs,
  toHostedCompleteFailureFields
} from './hosted-provider-retry'
import {
  HOSTED_RETRY_AFTER_CAP_MS,
  HOSTED_RETRY_MIN_REMAINING_MS,
  HOSTED_WORKER_DEADLINE_MS,
  clampHostedRetryDelayMs
} from './hosted-provider-budget'

const meta = { taskKind: 'nlu', model: 'deepseek-flash', subjectId: 'user-1' }

function providerErr(
  kind: AiProviderError['kind'],
  extras: Partial<{ status: number; vendorCode: string; retryAfterMs: number }> = {}
): AiProviderError {
  return new AiProviderError({
    kind,
    providerId: 'deepseek',
    causeMessage: `test_${kind}`,
    ...extras
  })
}

/** 可变时钟：advance 推进「现在」。 */
function createClock(startMs = 0) {
  let now = startMs
  return {
    nowMs: () => now,
    advance: (ms: number) => {
      now += ms
    },
    set: (ms: number) => {
      now = ms
    }
  }
}

describe('isRetryableAiProviderKind', () => {
  test('429 分钟限流 / 5xx / timeout / network → true', () => {
    expect(isRetryableAiProviderKind('rate_limit_minute')).toBe(true)
    expect(isRetryableAiProviderKind('upstream_5xx')).toBe(true)
    expect(isRetryableAiProviderKind('timeout')).toBe(true)
    expect(isRetryableAiProviderKind('network')).toBe(true)
  })

  test('401/403/400/配额日尽/支付/校验 → false', () => {
    expect(isRetryableAiProviderKind('auth_failed')).toBe(false)
    expect(isRetryableAiProviderKind('http_4xx')).toBe(false)
    expect(isRetryableAiProviderKind('quota_exhausted_daily')).toBe(false)
    expect(isRetryableAiProviderKind('payment_required')).toBe(false)
    expect(isRetryableAiProviderKind('misconfigured')).toBe(false)
    expect(isRetryableAiProviderKind('invalid_response')).toBe(false)
    expect(isRetryableAiProviderKind('empty_response')).toBe(false)
    expect(isRetryableAiProviderKind('unknown')).toBe(false)
  })
})

describe('resolveHostedRetryDelayMs / clampHostedRetryDelayMs', () => {
  test('有 Retry-After 时封顶', () => {
    expect(
      resolveHostedRetryDelayMs(providerErr('rate_limit_minute', { retryAfterMs: 21_000 }))
    ).toBe(HOSTED_RETRY_AFTER_CAP_MS)
    expect(resolveHostedRetryDelayMs(providerErr('rate_limit_minute', { retryAfterMs: 800 }))).toBe(
      800
    )
  })

  test('无 Retry-After 用 base+抖动', () => {
    const delay = resolveHostedRetryDelayMs(providerErr('upstream_5xx'), () => 0.5)
    expect(delay).toBeGreaterThanOrEqual(200)
    expect(delay).toBeLessThanOrEqual(400)
  })

  test('退避大于/等于剩余 → null（不睡穿）；小于则原样', () => {
    expect(clampHostedRetryDelayMs(10_000, 4_000)).toBeNull()
    expect(clampHostedRetryDelayMs(4_000, 4_000)).toBeNull()
    expect(clampHostedRetryDelayMs(1_500, 4_000)).toBe(1_500)
    expect(clampHostedRetryDelayMs(5_000, 3_500)).toBeNull()
  })
})

describe('completeWithHostedRetry · deadline', () => {
  test('慢成功：上游 8s 返回成功，零重试；首次 attempt 超时≈deadline', async () => {
    const clock = createClock(0)
    let calls = 0
    const timeouts: number[] = []
    const result = await completeWithHostedRetry(
      async attemptTimeoutMs => {
        calls += 1
        timeouts.push(attemptTimeoutMs)
        clock.advance(8_000)
        return { text: 'ok', model: 'deepseek-flash', providerId: 'deepseek' }
      },
      meta,
      { nowMs: clock.nowMs, sleep: async () => undefined }
    )
    expect(result.text).toBe('ok')
    expect(calls).toBe(1)
    expect(timeouts[0]).toBe(HOSTED_WORKER_DEADLINE_MS)
    expect(timeouts[0]!).toBeGreaterThanOrEqual(10_000)
  })

  test('快 429 + Retry-After → 重试后成功；只再调 1 次', async () => {
    const clock = createClock(0)
    let calls = 0
    const sleeps: number[] = []
    const result = await completeWithHostedRetry(
      async () => {
        calls += 1
        if (calls === 1) {
          clock.advance(50)
          throw providerErr('rate_limit_minute', { status: 429, retryAfterMs: 800 })
        }
        return { text: 'ok', model: 'deepseek-flash', providerId: 'deepseek' }
      },
      meta,
      {
        nowMs: clock.nowMs,
        sleep: async ms => {
          sleeps.push(ms)
          clock.advance(ms)
        },
        random: () => 0
      }
    )
    expect(result.text).toBe('ok')
    expect(calls).toBe(2)
    expect(sleeps).toEqual([800])
  })

  test('快 5xx 重试后仍失败 → 抛最后一次；共 2 次调用', async () => {
    const clock = createClock(0)
    let calls = 0
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          clock.advance(20)
          throw providerErr('upstream_5xx', { status: 503 })
        },
        meta,
        {
          nowMs: clock.nowMs,
          sleep: async ms => {
            clock.advance(ms)
          },
          random: () => 0
        }
      )
    ).rejects.toMatchObject({ kind: 'upstream_5xx', status: 503 })
    expect(calls).toBe(2)
  })

  test('401 不重试', async () => {
    let calls = 0
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          throw providerErr('auth_failed', { status: 401 })
        },
        meta,
        { sleep: async () => undefined }
      )
    ).rejects.toMatchObject({ kind: 'auth_failed' })
    expect(calls).toBe(1)
  })

  test('400 / http_4xx 不重试', async () => {
    let calls = 0
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          throw providerErr('http_4xx', { status: 400 })
        },
        meta,
        { sleep: async () => undefined }
      )
    ).rejects.toMatchObject({ kind: 'http_4xx' })
    expect(calls).toBe(1)
  })

  test('成功路径零额外调用', async () => {
    let calls = 0
    const result = await completeWithHostedRetry(async () => {
      calls += 1
      return { text: 'ok', model: 'm', providerId: 'deepseek' }
    }, meta)
    expect(result.text).toBe('ok')
    expect(calls).toBe(1)
  })

  test('上游挂满 deadline → timeout、零重试、总耗时≤deadline+容差', async () => {
    const clock = createClock(0)
    let calls = 0
    const t0 = clock.nowMs()
    await expect(
      completeWithHostedRetry(
        async attemptTimeoutMs => {
          calls += 1
          clock.advance(attemptTimeoutMs)
          throw providerErr('timeout', { status: 408 })
        },
        meta,
        {
          nowMs: clock.nowMs,
          sleep: async () => {
            throw new Error('不应进入 sleep/重试')
          }
        }
      )
    ).rejects.toMatchObject({ kind: 'timeout' })
    expect(calls).toBe(1)
    expect(clock.nowMs() - t0).toBeLessThanOrEqual(HOSTED_WORKER_DEADLINE_MS + 50)
  })

  test('失败时剩余不足 3s → 不重试直接抛', async () => {
    const clock = createClock(0)
    let calls = 0
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          // 失败后剩余 = 11000 - 8500 = 2500 ≤ 3000
          clock.set(HOSTED_WORKER_DEADLINE_MS - HOSTED_RETRY_MIN_REMAINING_MS + 500)
          throw providerErr('network')
        },
        meta,
        {
          nowMs: clock.nowMs,
          sleep: async () => {
            throw new Error('不应重试')
          }
        }
      )
    ).rejects.toMatchObject({ kind: 'network' })
    expect(calls).toBe(1)
  })

  test('Retry-After 大于剩余预算 → 不睡穿 deadline', async () => {
    const clock = createClock(0)
    let calls = 0
    const sleeps: number[] = []
    // 失败后剩余 3500 > 3000；Retry-After 60s → resolve 封顶 1500 → 短睡且不越过 deadline
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          if (calls === 1) {
            clock.set(HOSTED_WORKER_DEADLINE_MS - 3_500)
            throw providerErr('rate_limit_minute', { status: 429, retryAfterMs: 60_000 })
          }
          throw providerErr('rate_limit_minute', { status: 429 })
        },
        meta,
        {
          nowMs: clock.nowMs,
          sleep: async ms => {
            sleeps.push(ms)
            const before = clock.nowMs()
            clock.advance(ms)
            expect(clock.nowMs()).toBeLessThanOrEqual(before + 3_500)
            expect(clock.nowMs()).toBeLessThanOrEqual(HOSTED_WORKER_DEADLINE_MS)
          },
          random: () => 0
        }
      )
    ).rejects.toMatchObject({ kind: 'rate_limit_minute' })
    expect(calls).toBe(2)
    expect(sleeps[0]).toBe(HOSTED_RETRY_AFTER_CAP_MS)
    expect(sleeps[0]!).toBeLessThanOrEqual(3_500)
  })

  test('上游超时分类字段透传；kind 仍标 retryable（时间门另拦）', () => {
    const fields = toHostedCompleteFailureFields(
      providerErr('timeout', { status: 408, vendorCode: 'deadline' })
    )
    expect(fields).toEqual({
      failureKind: 'timeout',
      retryable: true,
      providerStatus: 408,
      vendorCode: 'deadline'
    })
  })

  test('配额日尽独立分类且不可重试', () => {
    expect(isRetryableAiProviderKind('quota_exhausted_daily')).toBe(false)
    const fields = toHostedCompleteFailureFields(
      providerErr('quota_exhausted_daily', { status: 429 })
    )
    expect(fields.failureKind).toBe('quota_exhausted_daily')
    expect(fields.retryable).toBe(false)
  })

  test('传入 deadlineAt：首次 attempt 超时=deadlineAt-now（含前置耗时）', async () => {
    const clock = createClock(2_000)
    const timeouts: number[] = []
    await completeWithHostedRetry(
      async attemptTimeoutMs => {
        timeouts.push(attemptTimeoutMs)
        return {
          text: 'ok',
          model: 'm',
          providerId: 'deepseek'
        }
      },
      meta,
      {
        nowMs: clock.nowMs,
        deadlineAt: 0 + HOSTED_WORKER_DEADLINE_MS
      }
    )
    expect(timeouts[0]).toBe(HOSTED_WORKER_DEADLINE_MS - 2_000)
  })

  test('退避 sleep 中 abort → 不发第二跳上游', async () => {
    const clock = createClock(0)
    const ac = new AbortController()
    let calls = 0
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          clock.set(1_000)
          throw providerErr('rate_limit_minute', { status: 429, retryAfterMs: 200 })
        },
        meta,
        {
          nowMs: clock.nowMs,
          deadlineAt: HOSTED_WORKER_DEADLINE_MS,
          signal: ac.signal,
          sleep: async (_ms, signal) => {
            ac.abort()
            if (signal?.aborted) {
              throw new AiProviderError({
                kind: 'timeout',
                providerId: 'hosted-retry',
                causeMessage: 'hosted_complete_client_aborted'
              })
            }
          },
          random: () => 0
        }
      )
    ).rejects.toMatchObject({ causeMessage: 'hosted_complete_client_aborted' })
    expect(calls).toBe(1)
  })
})
