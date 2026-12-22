/**
 * hosted 上游自动重试：条件 / 退避 / Retry-After / 非 retryable 零重试。
 */
import { describe, expect, test } from 'bun:test'
import { AiProviderError } from './ai-provider-error'
import {
  completeWithHostedRetry,
  isRetryableAiProviderKind,
  resolveHostedRetryDelayMs,
  toHostedCompleteFailureFields
} from './hosted-provider-retry'
import { HOSTED_RETRY_AFTER_CAP_MS } from './hosted-provider-budget'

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

describe('resolveHostedRetryDelayMs', () => {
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
})

describe('completeWithHostedRetry', () => {
  test('429 + Retry-After → 重试后成功；只再调 1 次', async () => {
    let calls = 0
    const sleeps: number[] = []
    const result = await completeWithHostedRetry(
      async () => {
        calls += 1
        if (calls === 1) {
          throw providerErr('rate_limit_minute', { status: 429, retryAfterMs: 800 })
        }
        return {
          text: 'ok',
          model: 'deepseek-flash',
          providerId: 'deepseek'
        }
      },
      meta,
      {
        sleep: async ms => {
          sleeps.push(ms)
        },
        random: () => 0
      }
    )
    expect(result.text).toBe('ok')
    expect(calls).toBe(2)
    expect(sleeps).toEqual([800])
  })

  test('5xx 重试后仍失败 → 抛最后一次错误；共 2 次调用', async () => {
    let calls = 0
    await expect(
      completeWithHostedRetry(
        async () => {
          calls += 1
          throw providerErr('upstream_5xx', { status: 503 })
        },
        meta,
        { sleep: async () => undefined, random: () => 0 }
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

  test('上游超时分类字段透传；retryable=true', () => {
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
})
