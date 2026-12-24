/**
 * 存储写失败两类：chrome.storage.local.set / IndexedDB 事务 → hook 触发。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('error-fingerprint · 存储写失败 hook', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(async () => {
    const { resetErrorFingerprintProbeForTests } =
      await import('@/infrastructure/debug/error-fingerprint/install-error-fingerprint-probe')
    resetErrorFingerprintProbeForTests()
  })

  it('writeChromeStorageLocal 失败调用 storage hook（不带 key）', async () => {
    const hook = vi.fn()
    const chromeLocal = {
      get: vi.fn(),
      set: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error('quota'), { name: 'QuotaExceededError' })),
      remove: vi.fn()
    }
    vi.stubGlobal('chrome', { storage: { local: chromeLocal } })

    const { setStorageWriteFailureHook } =
      await import('@/infrastructure/storage/storage-write-failure-hook')
    setStorageWriteFailureHook(hook)

    const { writeChromeStorageLocal } =
      await import('@/infrastructure/storage/chrome-storage-local')
    await expect(writeChromeStorageLocal('secret.key.must.not.leak', { a: 1 })).rejects.toThrow()

    expect(hook).toHaveBeenCalledTimes(1)
    expect(hook.mock.calls[0]?.[0]).toEqual({
      storageOp: 'storage_set',
      errorName: 'QuotaExceededError'
    })
    expect(JSON.stringify(hook.mock.calls[0])).not.toContain('secret.key')
  })

  it('requestToPromise onerror 调用 idb hook', async () => {
    const hook = vi.fn()
    const { setIdbWriteFailureHook } =
      await import('@/infrastructure/indexeddb/idb-write-failure-hook')
    setIdbWriteFailureHook(hook)

    const { requestToPromise } = await import('@/infrastructure/indexeddb/manager')
    const request = {
      result: undefined as unknown,
      error: Object.assign(new Error('fail'), { name: 'ConstraintError' }),
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null
    }
    const promise = requestToPromise(request as unknown as IDBRequest)
    request.onerror?.(new Event('error'))
    await expect(promise).rejects.toBeTruthy()

    expect(hook).toHaveBeenCalledWith({
      storageOp: 'idb_request',
      errorName: 'ConstraintError'
    })
  })
})
