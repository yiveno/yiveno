import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  formatLogTimestamp,
  logger,
  resetLogDedupForTests,
  summarizeLogError,
  tagExternalServiceMessage
} from '@/infrastructure/logging/logger'

describe('formatLogTimestamp', () => {
  it('formats local wall clock as YYYY-MM-DD HH:mm:ss', () => {
    expect(formatLogTimestamp(new Date(2026, 8, 11, 9, 5, 12))).toBe('2026-09-11 09:05:12')
  })
})

describe('tagExternalServiceMessage', () => {
  it('prefixes service id', () => {
    expect(tagExternalServiceMessage('supabase_auth', 'Request rate limit reached')).toBe(
      '[supabase_auth] Request rate limit reached'
    )
  })

  it('does not double-prefix', () => {
    expect(
      tagExternalServiceMessage('supabase_auth', '[supabase_auth] Request rate limit reached')
    ).toBe('[supabase_auth] Request rate limit reached')
  })
})

describe('summarizeLogError', () => {
  it('reads Error.message', () => {
    expect(summarizeLogError(new Error('missing_authorization'))).toBe('missing_authorization')
  })

  it('reads nested flowFail error object', () => {
    expect(
      summarizeLogError({
        durationMs: 12,
        error: { name: 'Error', message: 'http_401' }
      })
    ).toBe('http_401')
  })

  it('嵌套 error 含 message + detail → message（detail）', () => {
    expect(
      summarizeLogError({
        durationMs: 12,
        error: {
          name: 'WorkerApiError',
          message: 'quota_exceeded',
          detail: 'free，今日 100/100，UTC 午夜重置'
        }
      })
    ).toBe('quota_exceeded（free，今日 100/100，UTC 午夜重置）')
  })

  it('reads reason field (external service tagged text)', () => {
    expect(summarizeLogError({ reason: '[supabase_auth] Request rate limit reached' })).toBe(
      '[supabase_auth] Request rate limit reached'
    )
  })

  it('reads errorCode + status → errorCode (HTTP status)', () => {
    expect(summarizeLogError({ status: 422, errorCode: 'parse_failed' })).toBe(
      'parse_failed (HTTP 422)'
    )
  })

  it('reads errorCode only', () => {
    expect(summarizeLogError({ errorCode: 'parse_failed' })).toBe('parse_failed')
  })

  it('reads numeric status only → HTTP status', () => {
    expect(summarizeLogError({ status: 502 })).toBe('HTTP 502')
  })

  it('flowFail 形态：nested error 带 failureKind/url → 合成 detail', () => {
    expect(
      summarizeLogError({
        error: {
          name: 'Error',
          message: 'Failed to fetch',
          failureKind: 'network',
          url: 'http://localhost:8787/api/account/subscription'
        }
      })
    ).toBe('Failed to fetch（网络不可达：http://localhost:8787/api/account/subscription）')
  })

  it('warn 形态：reason + failureKind/url → reason（detail）', () => {
    expect(
      summarizeLogError({
        reason: 'Failed to fetch',
        failureKind: 'network',
        url: 'http://localhost:8787/api/account/subscription'
      })
    ).toBe('Failed to fetch（网络不可达：http://localhost:8787/api/account/subscription）')
  })

  it('已有 detail 时不被 failureKind/url 合成覆盖', () => {
    expect(
      summarizeLogError({
        error: {
          message: 'quota_exceeded',
          detail: 'free，今日 100/100，UTC 午夜重置',
          failureKind: 'http',
          url: 'http://localhost:8787/api/ai/embed'
        }
      })
    ).toBe('quota_exceeded（free，今日 100/100，UTC 午夜重置）')
  })

  it('http 类别带 status → detail 含 HTTP status', () => {
    expect(
      summarizeLogError({
        error: {
          message: 'http_500',
          failureKind: 'http',
          status: 500,
          url: 'http://localhost:8787/api/account/subscription'
        }
      })
    ).toBe('http_500（HTTP 500：http://localhost:8787/api/account/subscription）')
  })

  it('无 failureKind/url 时输出与改前一致（裸 message）', () => {
    expect(
      summarizeLogError({
        error: { name: 'Error', message: 'Failed to fetch' }
      })
    ).toBe('Failed to fetch')
  })

  it('无 failureKind/url 时输出与改前一致（裸 reason）', () => {
    expect(summarizeLogError({ reason: 'Failed to fetch' })).toBe('Failed to fetch')
  })

  it('flowFail data 旁路 failureKind/url（与 device-session-revalidate 一致）', () => {
    expect(
      summarizeLogError({
        durationMs: 12,
        error: { name: 'Error', message: 'Failed to fetch' },
        outcome: 'uncertain',
        failureKind: 'network',
        url: 'http://localhost:8787/api/account/subscription'
      })
    ).toBe('Failed to fetch（网络不可达：http://localhost:8787/api/account/subscription）')
  })
})

describe('logger.error', () => {
  beforeEach(() => {
    resetLogDedupForTests()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 8, 11, 9, 5, 12))
  })

  afterEach(() => {
    resetLogDedupForTests()
    vi.useRealTimers()
  })

  it('appends error message to the first log line（无对象第二参）', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    logger.error('Subscription', '拉取云端订阅：失败', {
      durationMs: 8,
      error: { name: 'Error', message: 'missing_authorization' }
    })
    expect(spy).toHaveBeenCalledWith(
      '[2026-09-11 09:05:12] [Yiveno:Subscription] 拉取云端订阅：失败 — missing_authorization'
    )
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('supports raw Error as data', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const error = new Error('startup_failed')
    logger.error('Background', '启动初始化失败', error)
    expect(spy).toHaveBeenCalledWith(
      '[2026-09-11 09:05:12] [Yiveno:Background] 启动初始化失败 — startup_failed'
    )
    spy.mockRestore()
  })

  it('同 key 窗口内 3 次只记 1 行', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const data = {
      error: { message: 'quota_exceeded', detail: 'free，今日 100/100，UTC 午夜重置' }
    }
    logger.error('Embed', 'Worker embed 请求：失败', data)
    logger.error('Embed', 'Worker embed 请求：失败', data)
    logger.error('Embed', 'Worker embed 请求：失败', data)
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('窗口过期后记行带此前重复计数', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const data = { error: { message: 'embed_failed', detail: '上游模型调用失败' } }
    logger.error('Embed', 'Worker embed 请求：失败', data)
    logger.error('Embed', 'Worker embed 请求：失败', data)
    logger.error('Embed', 'Worker embed 请求：失败', data)
    expect(spy).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date(2026, 8, 11, 9, 10, 13))
    logger.error('Embed', 'Worker embed 请求：失败', data)
    expect(spy).toHaveBeenCalledTimes(2)
    expect(spy.mock.calls[1]?.[0]).toContain('（此前 5 分钟内重复 ×2）')
    spy.mockRestore()
  })

  it('不同 detail 分开记', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    logger.error('Embed', 'Worker embed 请求：失败', {
      error: { message: 'quota_exceeded', detail: 'free，今日 99/100，UTC 午夜重置' }
    })
    logger.error('Embed', 'Worker embed 请求：失败', {
      error: { message: 'quota_exceeded', detail: 'free，今日 100/100，UTC 午夜重置' }
    })
    expect(spy).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })
})

describe('logger.warn', () => {
  beforeEach(() => {
    resetLogDedupForTests()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 8, 11, 9, 5, 12))
  })

  afterEach(() => {
    resetLogDedupForTests()
    vi.useRealTimers()
  })

  it('首行内联摘要且无对象第二参（避免错误页 [object Object]）', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    logger.warn('i18n', '加载文案目录失败，回退 chrome.i18n', {
      locale: 'zh_CN',
      error: 'Failed to fetch'
    })
    expect(spy).toHaveBeenCalledWith(
      '[2026-09-11 09:05:12] [Yiveno:i18n] 加载文案目录失败，回退 chrome.i18n — Failed to fetch'
    )
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('ContentExtract 提炼失败首行含 parse_failed (HTTP 422)', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    logger.warn('ContentExtract', '提炼失败（不重试）', {
      status: 422,
      errorCode: 'parse_failed'
    })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(String(spy.mock.calls[0]?.[0])).toContain('parse_failed (HTTP 422)')
    expect(spy.mock.calls[0]?.length).toBe(1)
    spy.mockRestore()
  })
})
