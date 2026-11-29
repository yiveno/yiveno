import { describe, expect, it } from 'vitest'

import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { formatFlowError } from '@/infrastructure/logging/flow-log'

describe('formatFlowError', () => {
  it('透传 WorkerApiError 的 detail/status/code/requestId', () => {
    const error = new WorkerApiError('quota_exceeded', {
      status: 429,
      detail: 'free，今日 100/100，UTC 午夜重置',
      requestId: 'req-abc'
    })
    expect(formatFlowError(error)).toEqual({
      name: 'WorkerApiError',
      message: 'quota_exceeded',
      detail: 'free，今日 100/100，UTC 午夜重置',
      status: 429,
      code: 'quota_exceeded',
      requestId: 'req-abc'
    })
  })

  it('普通 Error 仅 name + message', () => {
    expect(formatFlowError(new Error('plain'))).toEqual({
      name: 'Error',
      message: 'plain'
    })
  })

  it('透传 Error 上的 failureKind 与 url', () => {
    const error = Object.assign(new Error('hosted_quota_fetch_failed'), {
      failureKind: 'network',
      url: 'http://localhost:8787/api/ai/hosted/quota',
      detail: '网络不可达：http://localhost:8787/api/ai/hosted/quota'
    })
    expect(formatFlowError(error)).toEqual({
      name: 'Error',
      message: 'hosted_quota_fetch_failed',
      detail: '网络不可达：http://localhost:8787/api/ai/hosted/quota',
      failureKind: 'network',
      url: 'http://localhost:8787/api/ai/hosted/quota'
    })
  })
})
