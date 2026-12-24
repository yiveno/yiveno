/**
 * 12 AiProviderErrorKind → ClueLlmFailureKind + 探针分母判定。
 */
import { describe, expect, it } from 'vitest'

import { classifyExpectedFailureFamily } from '@/infrastructure/debug/link-failure-rate/expected-cause'
import {
  HOSTED_WORKER_FAILURE_KINDS,
  mapHostedWorkerFailureKind,
  type HostedWorkerFailureKind
} from '@/core/recall/understand/map-hosted-worker-failure-kind'
import { classifyClueLlmFailure } from '@/core/recall/understand/clue-llm-failure-kind'

/** 映射表期望：kind → ClueLlmFailureKind；探针：计入(null) 或剔除族 */
const KIND_TABLE: ReadonlyArray<{
  kind: HostedWorkerFailureKind
  mapped: string
  probe: null
  reason: string
}> = [
  {
    kind: 'rate_limit_minute',
    mapped: 'provider_error',
    probe: null,
    reason: '上游限流计入失败率；不得因 providerStatus=429 剔成用户配额'
  },
  {
    kind: 'quota_exhausted_daily',
    mapped: 'provider_error',
    probe: null,
    reason: '上游日配额耗尽属 provider；非用户 Worker 429 配额'
  },
  {
    kind: 'payment_required',
    mapped: 'provider_error',
    probe: null,
    reason: '上游支付/余额计入失败率'
  },
  {
    kind: 'auth_failed',
    mapped: 'provider_error',
    probe: null,
    reason: '上游鉴权失败归 provider_error；auth 只留 Worker 自身 401'
  },
  {
    kind: 'http_4xx',
    mapped: 'provider_error',
    probe: null,
    reason: '上游其它 4xx 计入'
  },
  {
    kind: 'upstream_5xx',
    mapped: 'provider_error',
    probe: null,
    reason: '上游 5xx 计入'
  },
  {
    kind: 'timeout',
    mapped: 'timeout',
    probe: null,
    reason: '超时真故障计入'
  },
  {
    kind: 'network',
    mapped: 'network',
    probe: null,
    reason: '网络真故障计入（在线非 localhost）'
  },
  {
    kind: 'invalid_response',
    mapped: 'provider_error',
    probe: null,
    reason: '上游响应结构错计入'
  },
  {
    kind: 'empty_response',
    mapped: 'empty_response',
    probe: null,
    reason: '空响应计入（无预期族）'
  },
  {
    kind: 'misconfigured',
    mapped: 'not_configured',
    probe: null,
    reason: '配置缺失计入（UI 走 not_configured；探针无对应预期族）'
  },
  {
    kind: 'unknown',
    mapped: 'unknown',
    probe: null,
    reason: 'unknown 独立出口，不再吞并为 provider_error'
  }
] as const

describe('mapHostedWorkerFailureKind · 12 kind 闭集', () => {
  it('HOSTED_WORKER_FAILURE_KINDS 恰好 12', () => {
    expect(HOSTED_WORKER_FAILURE_KINDS).toHaveLength(12)
  })

  for (const row of KIND_TABLE) {
    it(`${row.kind} → ${row.mapped}；探针${row.probe === null ? '计入' : `剔除=${row.probe}`}（${row.reason}）`, () => {
      expect(mapHostedWorkerFailureKind(row.kind)).toBe(row.mapped)
      expect(classifyClueLlmFailure({ status: 500, workerFailureKind: row.kind })).toBe(row.mapped)
      // 探针分母：cause=映射后 kind；httpStatus=Worker 500（非上游码）
      expect(
        classifyExpectedFailureFamily({
          cause: row.mapped,
          httpStatus: 500,
          online: true,
          host: 'api.yiveno.com'
        })
      ).toBe(row.probe)
    })
  }

  it('上游 429 经 Worker 500 + provider_error：不得因 status 误剔', () => {
    // 模拟：reportLinkFailure 只把 Worker 500 放 httpStatus，上游 429 放 upstreamStatus（不进本函数）
    expect(
      classifyExpectedFailureFamily({
        cause: 'provider_error',
        httpStatus: 500
      })
    ).toBeNull()
  })

  it('Worker 自身 429 仍剔配额；Worker 401 仍剔 auth', () => {
    expect(classifyExpectedFailureFamily({ cause: 'quota_monthly', httpStatus: 429 })).toBe('quota')
    expect(classifyExpectedFailureFamily({ cause: 'auth', httpStatus: 401 })).toBe('auth')
  })
})
