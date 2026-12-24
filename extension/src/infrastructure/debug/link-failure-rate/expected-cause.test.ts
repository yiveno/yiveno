/**
 * 预期失败五族：offline / aborted / quota / auth / localhost_down
 */
import { describe, expect, it } from 'vitest'

import { classifyExpectedFailureFamily } from '@/infrastructure/debug/link-failure-rate/expected-cause'

describe('classifyExpectedFailureFamily', () => {
  it('aborted（SANE/adjudicate 主动截断剔除；真 timeout 计入）', () => {
    expect(classifyExpectedFailureFamily({ cause: 'aborted' })).toBe('aborted')
    expect(classifyExpectedFailureFamily({ cause: 'timeout' })).toBeNull()
  })

  it('quota：kind 与 429', () => {
    expect(classifyExpectedFailureFamily({ cause: 'quota_monthly' })).toBe('quota')
    expect(classifyExpectedFailureFamily({ cause: 'quota_exceeded' })).toBe('quota')
    expect(classifyExpectedFailureFamily({ cause: 'unknown', httpStatus: 429 })).toBe('quota')
  })

  it('auth：kind 与 401/403', () => {
    expect(classifyExpectedFailureFamily({ cause: 'auth' })).toBe('auth')
    expect(classifyExpectedFailureFamily({ cause: 'unauthorized' })).toBe('auth')
    expect(classifyExpectedFailureFamily({ cause: 'network', httpStatus: 401 })).toBe('auth')
    expect(classifyExpectedFailureFamily({ cause: 'network', httpStatus: 403 })).toBe('auth')
  })

  it('offline：断网 + network', () => {
    expect(classifyExpectedFailureFamily({ cause: 'network', online: false })).toBe('offline')
    expect(classifyExpectedFailureFamily({ cause: 'offline' })).toBe('offline')
    expect(classifyExpectedFailureFamily({ cause: 'network', online: true })).toBeNull()
  })

  it('localhost_down：host=localhost + network/timeout', () => {
    expect(
      classifyExpectedFailureFamily({
        cause: 'network',
        host: 'localhost'
      })
    ).toBe('localhost_down')
    expect(
      classifyExpectedFailureFamily({
        cause: 'timeout',
        host: '127.0.0.1'
      })
    ).toBe('localhost_down')
    expect(
      classifyExpectedFailureFamily({
        cause: 'network',
        host: 'api.example.com'
      })
    ).toBeNull()
  })

  it('真故障：timeout / provider_error / network（在线非 localhost）不剔除', () => {
    expect(classifyExpectedFailureFamily({ cause: 'timeout' })).toBeNull()
    expect(classifyExpectedFailureFamily({ cause: 'provider_error' })).toBeNull()
    expect(
      classifyExpectedFailureFamily({ cause: 'network', online: true, host: 'yiveno.com' })
    ).toBeNull()
  })

  it('provider_error + Worker 500：即使语义上像上游 429 也不剔配额', () => {
    expect(classifyExpectedFailureFamily({ cause: 'provider_error', httpStatus: 500 })).toBeNull()
  })

  it('auth_unavailable / Worker 503：不按 auth 剔除，计入失败率分母', () => {
    expect(classifyExpectedFailureFamily({ cause: 'auth_unavailable', httpStatus: 503 })).toBeNull()
    expect(classifyExpectedFailureFamily({ cause: 'network', httpStatus: 503 })).toBeNull()
    expect(classifyExpectedFailureFamily({ cause: 'kv_unavailable', httpStatus: 503 })).toBeNull()
  })
})
