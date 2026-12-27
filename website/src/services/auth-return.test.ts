/**
 * auth-return：TTL 过期清键；persist / peek / consume。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_INTENT_TTL_MS } from './auth-intent-ttl'
import {
  captureAuthReturnFromUrl,
  consumeAuthReturn,
  peekAuthReturn,
  persistAuthReturn
} from './auth-return'

function makeSession(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v))
    },
    removeItem: (k: string) => {
      map.delete(k)
    },
    key: (i: number) => [...map.keys()][i] ?? null
  }
}

describe('auth-return TTL', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', makeSession())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('persist 后 peek 可读；consume 清空', () => {
    persistAuthReturn('/pricing', 'portal')
    expect(peekAuthReturn()).toEqual({ next: '/pricing', intent: 'portal' })
    expect(consumeAuthReturn()).toEqual({ next: '/pricing', intent: 'portal' })
    expect(peekAuthReturn()).toEqual({ next: null, intent: null })
  })

  it('意图过期后 peek 清键', () => {
    vi.useFakeTimers()
    const start = new Date('2026-01-01T00:00:00Z')
    vi.setSystemTime(start)
    persistAuthReturn('/pricing', 'subscribe')
    vi.setSystemTime(new Date(start.getTime() + AUTH_INTENT_TTL_MS + 1))
    expect(peekAuthReturn()).toEqual({ next: null, intent: null })
  })

  it('captureAuthReturnFromUrl 写入并刷新 TTL', () => {
    captureAuthReturnFromUrl('?next=/pricing&intent=portal')
    expect(peekAuthReturn()).toEqual({ next: '/pricing', intent: 'portal' })
  })
})
