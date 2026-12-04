/**
 * logError 首行须带失败种类；context.message 不得覆盖首行。
 */

import { afterEach, describe, expect, test } from 'bun:test'

import { buildLogErrorFirstLine, logError, resolveLogErrorKind } from './logger'

describe('logError 首行带因', () => {
  const prevTestLogs = process.env.WORKER_TEST_LOGS
  let errorSpy: typeof console.error | null = null
  const captured: Array<{ message: string; entry: Record<string, unknown> }> = []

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
        captured.push({ message, entry })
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
