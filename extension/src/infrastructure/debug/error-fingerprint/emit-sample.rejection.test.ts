/**
 * emit 侧 sendMessage Promise 须 catch+归因，禁止 void 漏成页全局 unhandledrejection。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('emitErrorFingerprintSample · sendMessage rejection', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('DEV', true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('sendMessage 拒绝时不漏 unhandledRejection，且有 DevProbe 日志', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    const warn = vi.fn()
    vi.doMock('@/infrastructure/logging/logger', () => ({
      logger: { info: vi.fn(), warn, error: vi.fn(), debug: vi.fn() }
    }))
    vi.doMock('@/infrastructure/debug/metric-probe/reentrancy', () => ({
      isMetricProbeInternalScope: () => false
    }))

    const sendMessage = vi.fn().mockRejectedValue('Receiving end does not exist')
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    vi.stubGlobal('location', { pathname: '/settings.html' })

    const { emitErrorFingerprintSample } =
      await import('@/infrastructure/debug/error-fingerprint/emit-sample')
    emitErrorFingerprintSample({
      probeId: 'error-fingerprint',
      value: 1,
      level: 'error',
      scope: 'Settings',
      errorName: 'String',
      reasonKind: 'string',
      templateId: 'global.unhandledrejection'
    })

    await vi.waitFor(() => expect(warn).toHaveBeenCalled())
    await Promise.resolve()
    await Promise.resolve()

    process.off('unhandledRejection', onUnhandled)
    expect(unhandled).toEqual([])
    expect(warn.mock.calls[0]?.[0]).toBe('DevProbe')
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Receiving end does not exist')
  })
})
