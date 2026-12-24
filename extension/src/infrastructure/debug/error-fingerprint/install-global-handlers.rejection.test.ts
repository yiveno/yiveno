/**
 * 全局 unhandledrejection：保留 reasonKind，禁止合成 Error 帧指向探针。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('installErrorFingerprintGlobalHandlers · non-Error rejection', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('DEV', true)
  })

  afterEach(async () => {
    const { resetErrorFingerprintGlobalHandlersForTests } =
      await import('@/infrastructure/debug/error-fingerprint/install-global-handlers')
    resetErrorFingerprintGlobalHandlersForTests()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('字符串 reason → 样本 templateId/reasonKind，stackTopFrame 不含 install-global-handlers', async () => {
    const emitted: unknown[] = []
    vi.doMock('@/infrastructure/debug/error-fingerprint/emit-sample', () => ({
      emitErrorFingerprintSample: (sample: unknown) => {
        emitted.push(sample)
      }
    }))

    const listeners = new Map<string, Array<(ev: Event) => void>>()
    vi.stubGlobal('addEventListener', (type: string, listener: (ev: Event) => void) => {
      const list = listeners.get(type) ?? []
      list.push(listener)
      listeners.set(type, list)
    })

    const { installErrorFingerprintGlobalHandlers } =
      await import('@/infrastructure/debug/error-fingerprint/install-global-handlers')
    installErrorFingerprintGlobalHandlers('Settings')

    const handlers = listeners.get('unhandledrejection') ?? []
    expect(handlers.length).toBeGreaterThanOrEqual(1)
    handlers[0]!({
      reason: 'Could not establish connection. Receiving end does not exist.'
    } as PromiseRejectionEvent)

    expect(emitted.length).toBe(1)
    const sample = emitted[0] as {
      scope?: string
      templateId?: string
      reasonKind?: string
      stackTopFrame?: string
    }
    expect(sample.scope).toBe('Settings')
    expect(sample.templateId).toBe('global.unhandledrejection')
    expect(sample.reasonKind).toBe('string')
    expect(sample.stackTopFrame ?? '').not.toContain('install-global-handlers')
    expect(JSON.stringify(sample)).not.toContain('Receiving end')
  })
})
