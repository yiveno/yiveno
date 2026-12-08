import { describe, expect, it } from 'vitest'

import {
  FetchFailureError,
  buildFetchFailureDetail,
  classifyFetchFailure,
  classifyFetchFailureKind,
  httpFetchFailure,
  invalidResponseFetchFailure,
  sanitizeUrlForLog
} from '@/infrastructure/logging/fetch-failure'

describe('sanitizeUrlForLog', () => {
  it('剥 query（含 grant_type）与 hash，只留 origin + pathname', () => {
    expect(
      sanitizeUrlForLog('https://xxx.supabase.co/auth/v1/token?grant_type=refresh_token#frag')
    ).toBe('https://xxx.supabase.co/auth/v1/token')
  })

  it('解析失败时手动剥 ? 之后', () => {
    expect(sanitizeUrlForLog('not-a-url?grant_type=refresh_token&x=1')).toBe('not-a-url')
  })
})

describe('classifyFetchFailureKind', () => {
  it('TimeoutError → timeout', () => {
    const err = new Error('aborted')
    err.name = 'TimeoutError'
    expect(classifyFetchFailureKind(err)).toBe('timeout')
  })

  it('AbortError → aborted', () => {
    const err = new Error('aborted')
    err.name = 'AbortError'
    expect(classifyFetchFailureKind(err)).toBe('aborted')
  })

  it('AbortError + cause TimeoutError → timeout（AbortSignal.timeout 兼容）', () => {
    const cause = new Error('The operation was aborted due to timeout')
    cause.name = 'TimeoutError'
    const err = new Error('aborted', { cause })
    err.name = 'AbortError'
    expect(classifyFetchFailureKind(err)).toBe('timeout')
  })

  it('DOMException TimeoutError → timeout', () => {
    const err = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    expect(classifyFetchFailureKind(err)).toBe('timeout')
  })

  it('AbortError + reason TimeoutError → timeout', () => {
    const reason = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    const err = new DOMException('Aborted', 'AbortError') as DOMException & { reason?: unknown }
    err.reason = reason
    expect(classifyFetchFailureKind(err)).toBe('timeout')
  })

  it('AbortError + 非超时 cause 仍 aborted', () => {
    const cause = new Error('user cancel')
    cause.name = 'AbortError'
    const err = new Error('aborted', { cause })
    err.name = 'AbortError'
    expect(classifyFetchFailureKind(err)).toBe('aborted')
  })

  it('TypeError → network', () => {
    expect(classifyFetchFailureKind(new TypeError('Failed to fetch'))).toBe('network')
  })

  it('其余 → unknown（不做 message 嗅探）', () => {
    expect(classifyFetchFailureKind(new Error('Failed to fetch'))).toBe('unknown')
  })
})

describe('buildFetchFailureDetail / 工厂', () => {
  it('network', () => {
    const classified = classifyFetchFailure(
      new TypeError('Failed to fetch'),
      'https://api.example/q?x=1'
    )
    expect(classified).toBeInstanceOf(FetchFailureError)
    expect(classified.failureKind).toBe('network')
    expect(classified.message).toBe('Failed to fetch')
    expect(classified.url).toBe('https://api.example/q')
    expect(classified.detail).toBe('网络不可达：https://api.example/q')
  })

  it('timeout', () => {
    const err = new Error('timeout')
    err.name = 'TimeoutError'
    expect(classifyFetchFailure(err, 'https://api.example/a').detail).toBe(
      '请求超时：https://api.example/a'
    )
  })

  it('aborted', () => {
    const err = new Error('aborted')
    err.name = 'AbortError'
    expect(classifyFetchFailure(err, 'https://api.example/a').detail).toBe(
      '请求中止：https://api.example/a'
    )
  })

  it('http', () => {
    const err = httpFetchFailure('https://api.example/sub?t=1', 503, 'http_503')
    expect(err.failureKind).toBe('http')
    expect(err.message).toBe('http_503')
    expect(err.status).toBe(503)
    expect(err.detail).toBe('HTTP 503：https://api.example/sub')
  })

  it('invalid_response', () => {
    const err = invalidResponseFetchFailure(
      'https://api.example/embed',
      200,
      'invalid_embed_response'
    )
    expect(err.failureKind).toBe('invalid_response')
    expect(err.message).toBe('invalid_embed_response')
    expect(err.detail).toBe('响应格式异常：https://api.example/embed')
  })

  it('unknown detail 文案', () => {
    expect(buildFetchFailureDetail('unknown', 'https://api.example/x')).toBe(
      '请求失败：https://api.example/x'
    )
  })
})
