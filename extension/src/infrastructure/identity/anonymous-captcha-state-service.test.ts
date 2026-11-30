import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY } from '@/core/identity/pending-anonymous-session'
import {
  clearAnonymousCaptchaState,
  getAnonymousCaptchaState,
  recordAnonymousCaptchaFailure
} from '@/infrastructure/identity/anonymous-captcha-state-service'

describe('recordAnonymousCaptchaFailure', () => {
  let localStore: Record<string, unknown>
  let storageGet: ReturnType<typeof vi.fn>
  let storageSet: ReturnType<typeof vi.fn>
  let storageRemove: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStore = {}
    storageGet = vi.fn(async (key: string | string[] | Record<string, unknown>) => {
      const keys = typeof key === 'string' ? [key] : Array.isArray(key) ? key : Object.keys(key)
      const out: Record<string, unknown> = {}
      for (const k of keys) {
        if (localStore[k] !== undefined) {
          out[k] = localStore[k]
        }
      }
      return out
    })
    storageSet = vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(localStore, items)
    })
    storageRemove = vi.fn(async (key: string | string[]) => {
      const keys = Array.isArray(key) ? key : [key]
      for (const k of keys) {
        delete localStore[k]
      }
    })
    vi.stubGlobal('chrome', {
      storage: {
        local: { set: storageSet, get: storageGet, remove: storageRemove }
      }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('默认写入 reason=unreachable 且 count 从 1 起', async () => {
    const recorded = await recordAnonymousCaptchaFailure()
    expect(recorded).toMatchObject({ count: 1, reason: 'unreachable' })
    expect(recorded.lastFailedAt).toMatch(/^\d{4}-/)
    expect(localStore[ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY]).toEqual(recorded)
  })

  it('显式 timeout 写入 reason 并累加 count', async () => {
    await recordAnonymousCaptchaFailure('unreachable')
    const second = await recordAnonymousCaptchaFailure('timeout')
    expect(second).toMatchObject({ count: 2, reason: 'timeout' })
    await expect(getAnonymousCaptchaState()).resolves.toEqual(second)
  })

  it('clear 后读回 null', async () => {
    await recordAnonymousCaptchaFailure('timeout')
    await clearAnonymousCaptchaState()
    await expect(getAnonymousCaptchaState()).resolves.toBeNull()
  })
})
