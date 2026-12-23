/**
 * Connect pending：靠 sessionStorage 扛过 OAuth 离页；失败回跳 URL 可再灌 pending。
 * redirectTo 不拼 connect query（Supabase 白名单未核前不上）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  captureExtensionConnectParamsFromUrl,
  clearExtensionConnectParams,
  getPendingExtensionId
} from './extension-auth-handoff'

function createStubStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    key() {
      return null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    }
  }
}

describe('OAuth Connect pending 跨回跳', () => {
  afterEach(() => {
    try {
      clearExtensionConnectParams()
    } catch {
      // sessionStorage 已卸 stub
    }
    vi.unstubAllGlobals()
  })

  it('失败回跳 URL 带 connect query 时可 capture 恢复 pending', () => {
    const empty = createStubStorage()
    vi.stubGlobal('sessionStorage', empty)
    expect(getPendingExtensionId()).toBeNull()

    captureExtensionConnectParamsFromUrl(
      '?connect_extension=1&extension_id=abcdefghijklmnopqrstuvwxyzabcdef'
    )
    expect(getPendingExtensionId()).toBe('abcdefghijklmnopqrstuvwxyzabcdef')
  })
})
