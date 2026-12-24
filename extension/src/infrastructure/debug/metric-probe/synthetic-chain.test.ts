/**
 * synthetic 全链：页面消息 shape → SW handler 入队 → 立即 flush（fetch）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  PROBE_RELAY_URL,
  PROBE_WRITE_TOKEN_STORAGE_KEY
} from '@/infrastructure/debug/metric-probe/storage-keys'
import { handleDevProbeTriggerSynthetic } from '@/infrastructure/debug/metric-probe/handler'

type StorageBag = Record<string, unknown>

function createMemoryArea(initial: StorageBag = {}) {
  const store: StorageBag = { ...initial }
  return {
    get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
      if (keys == null) {
        return { ...store }
      }
      const keyList = Array.isArray(keys)
        ? keys
        : typeof keys === 'string'
          ? [keys]
          : Object.keys(keys)
      const out: StorageBag = {}
      for (const k of keyList) {
        if (k in store) {
          out[k] = store[k]
        }
      }
      return out
    }),
    set: vi.fn(async (items: StorageBag) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys]
      for (const k of list) {
        delete store[k]
      }
    })
  }
}

function createMemoryChrome(initialLocal: StorageBag = {}) {
  return {
    storage: {
      local: createMemoryArea(initialLocal),
      session: createMemoryArea()
    },
    alarms: {
      create: vi.fn(async () => undefined),
      clear: vi.fn(async () => true)
    }
  }
}

describe('synthetic 触发全链', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('无令牌 → NO_WRITE_TOKEN，不发 fetch', async () => {
    vi.stubGlobal('chrome', createMemoryChrome())
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const res = await handleDevProbeTriggerSynthetic()
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.errorCode).toBe('NO_WRITE_TOKEN')
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('有令牌 → 入队并立即 flush（POST 中继）', async () => {
    const chrome = createMemoryChrome({
      [PROBE_WRITE_TOKEN_STORAGE_KEY]: { writeToken: 'test-write-token' }
    })
    vi.stubGlobal('chrome', chrome)
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('ok', { status: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)

    // DEV 门：vitest 下 import.meta.env.DEV 通常为 true；若假则跳过语义断言
    const res = await handleDevProbeTriggerSynthetic()
    if (!import.meta.env.DEV) {
      expect(res).toEqual({ ok: false, errorCode: 'DEV_ONLY' })
      return
    }

    expect(res.ok).toBe(true)
    if (!res.ok) {
      return
    }
    expect(res.triggerId).toMatch(/^syn-/)
    expect(res.eventCount).toBeGreaterThanOrEqual(1)
    expect(res.flushedImmediately).toBe(true)
    expect(fetchMock).toHaveBeenCalled()
    const firstCall = fetchMock.mock.calls.at(0)
    expect(firstCall).toBeDefined()
    const url = firstCall![0]
    const init = firstCall![1] ?? {}
    expect(url).toBe(PROBE_RELAY_URL)
    expect(init.method).toBe('POST')
    const auth = init.headers as Record<string, string>
    expect(auth.Authorization).toBe('Bearer test-write-token')
    const body = JSON.parse(String(init.body)) as Array<{
      synthetic?: boolean
      probeId?: string
    }>
    expect(Array.isArray(body)).toBe(true)
    expect(body.some(e => e.synthetic === true && e.probeId === 'cls-probe')).toBe(true)
    expect(res.flushFailed).toBe(false)
    expect(res.sent).toBeGreaterThanOrEqual(1)
  })
})
