/**
 * logger 出口脱敏 + logError 首行回归
 */

import { afterEach, describe, expect, test } from 'bun:test'

import { buildLogErrorFirstLine, info, logError, logRequest, resolveLogErrorKind } from './logger'

type CapturedEntry = { message: string; entry: Record<string, unknown>; raw: string }

describe('logError 首行带因', () => {
  const prevTestLogs = process.env.WORKER_TEST_LOGS
  let errorSpy: typeof console.error | null = null
  const captured: CapturedEntry[] = []

  afterEach(() => {
    if (prevTestLogs === undefined) {
      delete process.env.WORKER_TEST_LOGS
    } else {
      process.env.WORKER_TEST_LOGS = prevTestLogs
    }
    if (errorSpy) {
      console.error = errorSpy
      errorSpy = null
    }
    captured.length = 0
  })

  function enableCapture(): void {
    process.env.WORKER_TEST_LOGS = '1'
    errorSpy = console.error
    console.error = ((raw?: unknown) => {
      if (typeof raw !== 'string') return
      try {
        const entry = JSON.parse(raw) as Record<string, unknown>
        const message = typeof entry.message === 'string' ? entry.message : ''
        captured.push({ message, entry, raw })
      } catch {
        /* ignore */
      }
    }) as typeof console.error
  }

  test('resolveLogErrorKind：Error.name / 非 Error typeof', () => {
    expect(resolveLogErrorKind(new TypeError('boom'))).toBe('TypeError')
    expect(resolveLogErrorKind('plain')).toBe('string')
    expect(resolveLogErrorKind(null)).toBe('null')
  })

  test('buildLogErrorFirstLine 含失败种类与 path 提示', () => {
    const line = buildLogErrorFirstLine(new TypeError('upstream failed'), {
      path: '/api/ai/hosted/complete',
      userId: 'u-1',
      message: 'should-not-become-first-line'
    })
    expect(line).toContain('TypeError')
    expect(line).toContain('upstream failed')
    expect(line).toContain('path=/api/ai/hosted/complete')
    expect(line).toContain('userId=u-1')
    expect(line).not.toContain('should-not-become-first-line')
  })

  test('logError 首行含失败种类；context.message 不覆盖首行；结构化 error 保留', () => {
    enableCapture()
    logError(new RangeError('quota math broken'), {
      path: '/api/ai/embed',
      cause: 'commit_quota',
      message: 'hijack'
    })

    expect(captured).toHaveLength(1)
    const { message, entry } = captured[0]!
    expect(message).toContain('RangeError')
    expect(message).toContain('quota math broken')
    expect(message).toContain('path=/api/ai/embed')
    expect(message).not.toBe('hijack')
    expect(message).not.toBe('发生错误')
    expect(entry.error).toBe('quota math broken')
    expect(entry.path).toBe('/api/ai/embed')
    expect(entry.cause).toBe('commit_quota')
  })
})

describe('logger 全局脱敏', () => {
  const prevTestLogs = process.env.WORKER_TEST_LOGS
  let warnSpy: typeof console.warn | null = null
  let errorSpy: typeof console.error | null = null
  const captured: CapturedEntry[] = []

  afterEach(() => {
    if (prevTestLogs === undefined) {
      delete process.env.WORKER_TEST_LOGS
    } else {
      process.env.WORKER_TEST_LOGS = prevTestLogs
    }
    if (warnSpy) {
      console.warn = warnSpy
      warnSpy = null
    }
    if (errorSpy) {
      console.error = errorSpy
      errorSpy = null
    }
    captured.length = 0
  })

  function pushCaptured(raw: unknown): void {
    if (typeof raw !== 'string') return
    try {
      const entry = JSON.parse(raw) as Record<string, unknown>
      const message = typeof entry.message === 'string' ? entry.message : ''
      captured.push({ message, entry, raw })
    } catch {
      /* ignore */
    }
  }

  function enableCapture(): void {
    process.env.WORKER_TEST_LOGS = '1'
    warnSpy = console.warn
    errorSpy = console.error
    console.warn = ((raw?: unknown) => {
      pushCaptured(raw)
    }) as typeof console.warn
    console.error = ((raw?: unknown) => {
      pushCaptured(raw)
    }) as typeof console.error
  }

  test('键名命中：authorization / apiKey / device_token / nested 与数组内 secret 被替换', () => {
    enableCapture()
    const secretAuth = 'Bearer secret-auth-value-xyz'
    const secretApiKey = 'sk-live-abcdefghijklmnopqrstuvwxyz'
    const secretDevice = 'ydt_device_secret_plaintext'
    const nestedSecret = 'nested-password-plain'
    const arraySecret = 'array-cookie-plain'

    info('key redaction', {
      authorization: secretAuth,
      apiKey: secretApiKey,
      device_token: secretDevice,
      nested: { password: nestedSecret, keep: 'ok' },
      items: [{ secret: arraySecret }, { label: 'safe' }]
    })

    expect(captured).toHaveLength(1)
    const { entry, raw } = captured[0]!
    expect(entry.authorization).toBe('[REDACTED]')
    expect(entry.apiKey).toBe('[REDACTED]')
    expect(entry.device_token).toBe('[REDACTED]')
    const nested = entry.nested as Record<string, unknown>
    expect(nested.password).toBe('[REDACTED]')
    expect(nested.keep).toBe('ok')
    const items = entry.items as Array<Record<string, unknown>>
    expect(items[0]!.secret).toBe('[REDACTED]')
    expect(items[1]!.label).toBe('safe')
    expect(raw).not.toContain(secretAuth)
    expect(raw).not.toContain(secretApiKey)
    expect(raw).not.toContain(secretDevice)
    expect(raw).not.toContain(nestedSecret)
    expect(raw).not.toContain(arraySecret)
  })

  test('计数与布尔保留：tokenCount / hasToken / userId / requestId 原样', () => {
    enableCapture()
    info('diag keep', {
      tokenCount: 42,
      hasToken: true,
      userId: 'user-abc-123',
      requestId: 'req-xyz-789',
      tokensUsed: 7,
      quotaTokens: 100
    })

    expect(captured).toHaveLength(1)
    const { entry } = captured[0]!
    expect(entry.tokenCount).toBe(42)
    expect(entry.hasToken).toBe(true)
    expect(entry.userId).toBe('user-abc-123')
    expect(entry.requestId).toBe('req-xyz-789')
    expect(entry.tokensUsed).toBe(7)
    expect(entry.quotaTokens).toBe(100)
  })

  test('值模式：message 与 error 内嵌 Bearer / sk- / JWT / URL token 被 scrub', () => {
    enableCapture()
    const bearer = 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature'
    const sk = 'sk-proj-abcdefghijklmnopqrstuvwxyz012345'
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP2KjNbcERqKsvjJ8lNUx3R2k'
    const urlWithToken = 'https://example.com/cb?token=super-secret-oauth&ok=1'

    logError(new Error(`upstream ${bearer} key=${sk} jwt=${jwt} url=${urlWithToken}`), {
      path: '/api/ai/hosted/complete'
    })

    expect(captured).toHaveLength(1)
    const { message, entry, raw } = captured[0]!
    expect(raw).not.toContain('super-secret-oauth')
    expect(raw).not.toContain(sk)
    expect(raw).not.toContain(jwt)
    expect(message).toContain('Bearer [REDACTED]')
    expect(message).toContain('[REDACTED]')
    expect(message).toContain('path=/api/ai/hosted/complete')
    expect(typeof entry.error).toBe('string')
    expect(String(entry.error)).toContain('Bearer [REDACTED]')
    expect(String(entry.error)).not.toContain(sk)
    expect(String(entry.error)).toContain('token=[REDACTED]')
    expect(String(entry.error)).toContain('ok=1')
  })

  test('logRequest：只记 pathname，不含 query；additionalData.query 被剥离', () => {
    enableCapture()
    const request = new Request('https://api.example.com/v1/things?token=query-secret-value&x=1', {
      method: 'GET',
      headers: { 'user-agent': 'vitest-agent/1.0' }
    })

    logRequest(request, {
      requestId: 'rid-1',
      query: '?should-not-appear=1',
      search: '?also-stripped',
      url: 'https://evil.example/leak'
    })

    expect(captured).toHaveLength(1)
    const { entry, raw } = captured[0]!
    expect(entry.path).toBe('/v1/things')
    expect(entry.method).toBe('GET')
    expect(entry.userAgent).toBe('vitest-agent/1.0')
    expect(entry.requestId).toBe('rid-1')
    expect(entry).not.toHaveProperty('query')
    expect(entry).not.toHaveProperty('search')
    expect(entry).not.toHaveProperty('url')
    expect(raw).not.toContain('query-secret-value')
    expect(raw).not.toContain('should-not-appear')
    expect(raw).not.toContain('also-stripped')
    expect(raw).not.toContain('evil.example')
  })

  test('保留字段：data 带 message/level/timestamp 时不覆盖出口字段', () => {
    enableCapture()
    info('real-message', {
      message: 'hijack-message',
      level: 'HIJACK',
      timestamp: '1970-01-01T00:00:00.000Z',
      userId: 'u-keep'
    })

    expect(captured).toHaveLength(1)
    const { entry } = captured[0]!
    expect(entry.message).toBe('real-message')
    expect(entry.level).toBe('INFO')
    expect(entry.timestamp).not.toBe('1970-01-01T00:00:00.000Z')
    expect(typeof entry.timestamp).toBe('string')
    expect(entry.userId).toBe('u-keep')
  })
})
