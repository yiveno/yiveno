/**
 * content DEV 错误指纹：宿主过滤、闭集 cause、sendMessage 不漏 rejection。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('content error-fingerprint · 纯判定', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('DEV', true)
    vi.stubGlobal('chrome', {
      runtime: { sendMessage: vi.fn(), id: 'a'.repeat(32) },
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) },
        session: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) }
      }
    })
    vi.stubGlobal('location', {
      protocol: 'https:',
      href: 'https://example.com/',
      pathname: '/'
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('宿主主世界错误（error=null + https/空 filename）跳过', async () => {
    const { shouldSkipHostWorldContentError } =
      await import('@/content/selection-toolbar/content-error-probe')
    expect(
      shouldSkipHostWorldContentError({ error: null, filename: 'https://evil.example/app.js' })
    ).toBe(true)
    expect(shouldSkipHostWorldContentError({ error: null, filename: '' })).toBe(true)
    expect(shouldSkipHostWorldContentError({ error: null, filename: undefined })).toBe(true)
  })

  it('真实 Error 的 error 事件 → payload 带 templateId/reasonKind/errorCode，errorName 为真实名', async () => {
    const { buildContentErrorProbePayload } =
      await import('@/content/selection-toolbar/content-error-probe')
    const err = new TypeError('host should never see this clue')
    err.stack = `TypeError: host should never see this clue\n    at run (chrome-extension://${'b'.repeat(32)}/content-selection-toolbar.js:12:3)\n    at https://evil.example/x.js:1:1`
    const payload = buildContentErrorProbePayload({ source: 'error', value: err })
    expect(payload.templateId).toBe('content.global_error')
    expect(payload.reasonKind).toBe('error')
    expect(payload.errorCode).toBe('ext_script_error')
    expect(payload.errorName).toBe('TypeError')
    expect(payload.stackTopFrame).toContain('chrome-extension://<ext>/content-selection-toolbar.js')
    expect(JSON.stringify(payload)).not.toContain('host should never see this clue')
    expect(JSON.stringify(payload)).not.toContain('https://evil.example')
    expect((payload as { message?: string }).message).toBeUndefined()
  })

  it('非 Error rejection → errorName=NonError、errorCode=non_error_throw', async () => {
    const { buildContentErrorProbePayload } =
      await import('@/content/selection-toolbar/content-error-probe')
    const payload = buildContentErrorProbePayload({
      source: 'unhandledrejection',
      value: 'Receiving end does not exist'
    })
    expect(payload.errorName).toBe('NonError')
    expect(payload.errorCode).toBe('non_error_throw')
    expect(payload.reasonKind).toBe('string')
    expect(payload.templateId).toBe('global.unhandledrejection')
    expect(JSON.stringify(payload)).not.toContain('Receiving end')
  })

  it('message 闭集映射三例，payload 不含 message 原文', async () => {
    const { buildContentErrorProbePayload } =
      await import('@/content/selection-toolbar/content-error-probe')
    const cases = [
      {
        message: 'Could not establish connection. Receiving end does not exist.',
        code: 'receiving_end'
      },
      {
        message: 'The message port closed before a response was received.',
        code: 'message_port_closed'
      },
      { message: 'Extension context invalidated.', code: 'context_invalidated' }
    ] as const
    for (const c of cases) {
      const err = new Error(c.message)
      err.name = 'Error'
      const payload = buildContentErrorProbePayload({ source: 'unhandledrejection', value: err })
      expect(payload.errorCode).toBe(c.code)
      expect(payload.templateId).toBe('global.unhandledrejection')
      expect(payload.reasonKind).toBe('error')
      expect(JSON.stringify(payload)).not.toContain(c.message)
      expect((payload as { message?: string }).message).toBeUndefined()
    }
  })

  it('chrome-extension: 协议下不注册监听（纯判定）', async () => {
    const { shouldRegisterContentErrorListeners } =
      await import('@/content/selection-toolbar/content-error-probe')
    expect(shouldRegisterContentErrorListeners('https:')).toBe(true)
    expect(shouldRegisterContentErrorListeners('http:')).toBe(true)
    expect(shouldRegisterContentErrorListeners('chrome-extension:')).toBe(false)
  })
})

describe('content error-fingerprint · sendMessage rejection', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('DEV', true)
    vi.stubGlobal('location', {
      protocol: 'https:',
      href: 'https://example.com/',
      pathname: '/'
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('sendContentErrorProbeSample reject 时无未捕获 rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    const sendMessage = vi.fn().mockRejectedValue(new Error('Receiving end does not exist'))
    vi.stubGlobal('chrome', {
      runtime: { sendMessage, id: 'a'.repeat(32) },
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) },
        session: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) }
      }
    })

    const { sendContentErrorProbeSample } =
      await import('@/content/selection-toolbar/content-error-probe')
    sendContentErrorProbeSample({
      errorName: 'TypeError',
      templateId: 'content.global_error',
      reasonKind: 'error',
      errorCode: 'ext_script_error'
    })

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    process.off('unhandledRejection', onUnhandled)
    expect(unhandled).toEqual([])
    expect(sendMessage).toHaveBeenCalled()
  })

  it('sendSelectionGestureProbeSample reject 时无未捕获 rejection', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    const sendMessage = vi
      .fn()
      .mockRejectedValue(new Error('The message port closed before a response was received.'))
    vi.stubGlobal('chrome', {
      runtime: { sendMessage, id: 'a'.repeat(32) },
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) },
        session: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) }
      }
    })

    const { sendSelectionGestureProbeSample } =
      await import('@/content/selection-toolbar/content-error-probe')
    sendSelectionGestureProbeSample({
      selectionSource: 'drag',
      selectionLengthBucket: '5-12',
      selectionMenuOutcome: 'shown'
    })

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    process.off('unhandledRejection', onUnhandled)
    expect(unhandled).toEqual([])
    expect(sendMessage).toHaveBeenCalled()
  })
})
