import { describe, expect, it } from 'vitest'

import {
  classifyClueLlmFailure,
  HostedCompleteError,
  resolveClueLlmFailureKindFromError,
  resolveClueLlmFailureQuotaFromError
} from '@/core/recall/understand/clue-llm-failure-kind'

describe('classifyClueLlmFailure', () => {
  it('missing_auth → auth', () => {
    expect(classifyClueLlmFailure({ known: 'missing_auth' })).toBe('auth')
  })

  it('empty_response → empty_response', () => {
    expect(classifyClueLlmFailure({ known: 'empty_response' })).toBe('empty_response')
  })

  it('TimeoutError → timeout', () => {
    expect(classifyClueLlmFailure({ errorName: 'TimeoutError' })).toBe('timeout')
  })

  it('AbortError → timeout', () => {
    expect(classifyClueLlmFailure({ errorName: 'AbortError' })).toBe('timeout')
  })

  it('无 status 的普通异常名 → unknown（网络失败由 hosted 显式标 network）', () => {
    expect(classifyClueLlmFailure({ errorName: 'TypeError' })).toBe('unknown')
  })

  it('429 + quota_exceeded → quota_monthly', () => {
    expect(classifyClueLlmFailure({ status: 429, workerError: 'quota_exceeded' })).toBe(
      'quota_monthly'
    )
  })

  it('429 + quota_exceeded + tier=anonymous → anonymous_quota_exhausted', () => {
    expect(
      classifyClueLlmFailure({
        status: 429,
        workerError: 'quota_exceeded',
        tier: 'anonymous'
      })
    ).toBe('anonymous_quota_exhausted')
  })

  it('429 + quota_exceeded + tier=free → 仍为 quota_monthly', () => {
    expect(
      classifyClueLlmFailure({
        status: 429,
        workerError: 'quota_exceeded',
        tier: 'free'
      })
    ).toBe('quota_monthly')
  })

  it('429 + daily_cap_exceeded → quota_daily', () => {
    expect(classifyClueLlmFailure({ status: 429, workerError: 'daily_cap_exceeded' })).toBe(
      'quota_daily'
    )
  })

  it('429 + 其它 error → unknown', () => {
    expect(classifyClueLlmFailure({ status: 429, workerError: 'other' })).toBe('unknown')
  })

  it('401 → auth', () => {
    expect(classifyClueLlmFailure({ status: 401 })).toBe('auth')
  })

  it('503 + ai_provider_not_configured → not_configured', () => {
    expect(
      classifyClueLlmFailure({
        status: 503,
        workerError: 'ai_provider_not_configured'
      })
    ).toBe('not_configured')
  })

  it('503 + kv_not_configured → not_configured', () => {
    expect(classifyClueLlmFailure({ status: 503, workerError: 'kv_not_configured' })).toBe(
      'not_configured'
    )
  })

  it('503 + subscription_status_failed → provider_error（可归因；勿 unknown）', () => {
    expect(classifyClueLlmFailure({ status: 503, workerError: 'subscription_status_failed' })).toBe(
      'provider_error'
    )
  })

  it('500 无 failureKind → provider_error（旧 Worker）', () => {
    expect(classifyClueLlmFailure({ status: 500 })).toBe('provider_error')
  })

  it('500 + failureKind=timeout → timeout（非 provider_error）', () => {
    expect(classifyClueLlmFailure({ status: 500, workerFailureKind: 'timeout' })).toBe('timeout')
  })

  it('500 + failureKind=network → network', () => {
    expect(classifyClueLlmFailure({ status: 500, workerFailureKind: 'network' })).toBe('network')
  })

  it('500 + failureKind=upstream_5xx → provider_error', () => {
    expect(classifyClueLlmFailure({ status: 500, workerFailureKind: 'upstream_5xx' })).toBe(
      'provider_error'
    )
  })

  it('500 + failureKind=auth_failed → provider_error（非 auth）', () => {
    expect(classifyClueLlmFailure({ status: 500, workerFailureKind: 'auth_failed' })).toBe(
      'provider_error'
    )
  })

  it('500 + failureKind=unknown → unknown（不吞并为 provider_error）', () => {
    expect(classifyClueLlmFailure({ status: 500, workerFailureKind: 'unknown' })).toBe('unknown')
  })

  it('其它 status → unknown', () => {
    expect(classifyClueLlmFailure({ status: 418, workerError: 'teapot' })).toBe('unknown')
  })

  it('502 + failureKind=timeout → timeout（不折 unknown）', () => {
    expect(classifyClueLlmFailure({ status: 502, workerFailureKind: 'timeout' })).toBe('timeout')
  })

  it('504 + failureKind=upstream_5xx → provider_error（不折 unknown）', () => {
    expect(classifyClueLlmFailure({ status: 504, workerFailureKind: 'upstream_5xx' })).toBe(
      'provider_error'
    )
  })

  it('502 + workerError=json_failed → provider_error（JSON 归因）', () => {
    expect(classifyClueLlmFailure({ status: 502, workerError: 'json_failed' })).toBe(
      'provider_error'
    )
  })

  it('502 + workerError=schema_failed → provider_error（Zod 归因）', () => {
    expect(classifyClueLlmFailure({ status: 502, workerError: 'schema_failed' })).toBe(
      'provider_error'
    )
  })

  it('502 + workerError=quota_commit_failed → provider_error（不折配额类）', () => {
    expect(classifyClueLlmFailure({ status: 502, workerError: 'quota_commit_failed' })).toBe(
      'provider_error'
    )
  })

  it('502 无 failureKind/无结构化 error → provider_error（旧 Worker）', () => {
    expect(classifyClueLlmFailure({ status: 502 })).toBe('provider_error')
  })
})

describe('HostedCompleteError / resolve helpers', () => {
  it('typed error 透传 kind 与配额快照', () => {
    const error = new HostedCompleteError('quota_monthly', 'quota_exceeded', {
      status: 429,
      quota: { used: 30, limit: 30, dailyUsed: 5, dailyLimit: 20 }
    })
    expect(resolveClueLlmFailureKindFromError(error)).toBe('quota_monthly')
    expect(resolveClueLlmFailureQuotaFromError(error)).toEqual({
      used: 30,
      limit: 30,
      dailyUsed: 5,
      dailyLimit: 20
    })
  })

  it('普通 TimeoutError → timeout；无配额', () => {
    const error = new Error('aborted')
    error.name = 'TimeoutError'
    expect(resolveClueLlmFailureKindFromError(error)).toBe('timeout')
    expect(resolveClueLlmFailureQuotaFromError(error)).toBeUndefined()
  })

  it('普通 Error → unknown', () => {
    expect(resolveClueLlmFailureKindFromError(new Error('boom'))).toBe('unknown')
  })
})
