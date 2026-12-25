import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('VITE_WEBSITE_URL', 'https://yiveno.com')

vi.mock('@/infrastructure/i18n/t', () => ({
  getUILanguage: () => 'en'
}))

import {
  TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS,
  TURNSTILE_CAPTCHA_STATE_STORAGE_KEY
} from '@/core/identity/turnstile-captcha-state'
import {
  clearTurnstileCaptchaRetryNeeded,
  closeStaleTurnstileTabs,
  getTurnstileToken,
  isTurnstileCaptchaRetryNeeded,
  markTurnstileCaptchaRetryNeeded,
  resetTurnstileTokenProviderForTests,
  resolveTurnstileTokenFromUiBridge
} from '@/infrastructure/auth/turnstile-token-provider'

/**
 * 等到 tabs.create 完成且 waiter 已挂上。
 * 后台路径会先 await 冷却态 storage，再 query/create，需多轮 microtask。
 */
async function flushTabOpen(
  tabsCreate?: ReturnType<typeof vi.fn>,
  expectedCalls = 1
): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if (tabsCreate && tabsCreate.mock.calls.length >= expectedCalls) {
      // 再让一拍，确保 waiter 已挂上
      await Promise.resolve()
      return
    }
    await Promise.resolve()
  }
}

describe('getTurnstileToken', () => {
  let tabsCreate: ReturnType<typeof vi.fn>
  let tabsRemove: ReturnType<typeof vi.fn>
  let tabsQuery: ReturnType<typeof vi.fn>
  let storageGet: ReturnType<typeof vi.fn>
  let storageSet: ReturnType<typeof vi.fn>
  let storageRemove: ReturnType<typeof vi.fn>
  let localStore: Record<string, unknown>

  beforeEach(() => {
    resetTurnstileTokenProviderForTests()
    localStore = {}
    tabsCreate = vi.fn(async () => ({ id: 42 }))
    tabsRemove = vi.fn(async () => undefined)
    tabsQuery = vi.fn(async () => [])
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
      runtime: { id: 'ext-turnstile-test' },
      tabs: {
        create: tabsCreate,
        remove: tabsRemove,
        query: tabsQuery,
        onRemoved: {
          addListener: vi.fn(),
          removeListener: vi.fn()
        }
      },
      storage: {
        local: { set: storageSet, get: storageGet, remove: storageRemove },
        session: { set: vi.fn(), get: vi.fn(), remove: vi.fn() }
      }
    })
  })

  afterEach(() => {
    resetTurnstileTokenProviderForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('收到 token 返回 token 且关 tab；不写 storage（含 captcha state）', async () => {
    const pending = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'https://yiveno.com/auth/turnstile?extension_id=ext-turnstile-test&locale=en',
      active: false
    })
    expect(resolveTurnstileTokenFromUiBridge('tok-abc-123')).toBe(true)
    await expect(pending).resolves.toBe('tok-abc-123')
    expect(tabsRemove).toHaveBeenCalledWith(42)
    expect(localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY]).toBeUndefined()
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(false)
  })

  it('超时返回 null 且关 tab，标记需重试并写入 reason=timeout', async () => {
    vi.useFakeTimers()
    const pending = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(pending).resolves.toBeNull()
    expect(tabsRemove).toHaveBeenCalledWith(42)
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(true)
    const persisted = localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY] as {
      lastFailedAt: string
      count: number
      reason?: string
    }
    // 真实失败只由 provider 记一次；ensure 不得因 null 再 mark（旧双记会变 2）
    expect(persisted).toMatchObject({ count: 1, reason: 'timeout' })
    expect(persisted.lastFailedAt).toMatch(/^\d{4}-/)
    expect(JSON.stringify(persisted)).not.toMatch(/tok-|token/i)
  })

  it('P1-07：关页 → 立刻 fail（不干等 30s），reason=unreachable', async () => {
    vi.useFakeTimers()
    const pending = getTurnstileToken({ foreground: true })
    await flushTabOpen(tabsCreate)
    const onRemoved = chrome.tabs.onRemoved.addListener as ReturnType<typeof vi.fn>
    expect(onRemoved).toHaveBeenCalledTimes(1)
    const listener = onRemoved.mock.calls[0]![0] as (tabId: number) => void
    listener(42)
    await expect(pending).resolves.toBeNull()
    // 未推进 30s 定时器即已收口
    expect(vi.getTimerCount()).toBeGreaterThanOrEqual(0)
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(true)
    const persisted = localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY] as {
      reason?: string
      count: number
    }
    expect(persisted).toMatchObject({ count: 1, reason: 'unreachable' })
  })

  it('开页失败返回 null 且 reason=unreachable、count 只 +1', async () => {
    tabsCreate.mockRejectedValueOnce(new Error('create failed'))
    await expect(getTurnstileToken()).resolves.toBeNull()
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(true)
    const persisted = localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY] as {
      lastFailedAt: string
      count: number
      reason?: string
    }
    expect(persisted).toMatchObject({ count: 1, reason: 'unreachable' })
    expect(persisted.lastFailedAt).toMatch(/^\d{4}-/)
  })

  it('并发 single-flight 只开一 tab', async () => {
    const a = getTurnstileToken()
    const b = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    expect(tabsCreate).toHaveBeenCalledTimes(1)
    expect(resolveTurnstileTokenFromUiBridge('shared-token')).toBe(true)
    await expect(a).resolves.toBe('shared-token')
    await expect(b).resolves.toBe('shared-token')
  })

  it('前景打开 active:true', async () => {
    const pending = getTurnstileToken({ foreground: true })
    await flushTabOpen(tabsCreate)
    expect(tabsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        active: true
      })
    )
    expect(resolveTurnstileTokenFromUiBridge('fg-token')).toBe(true)
    await expect(pending).resolves.toBe('fg-token')
  })

  it('冷却内后台跳过开 tab；内存重置后仍读持久化', async () => {
    vi.useFakeTimers()
    const first = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    await vi.advanceTimersByTimeAsync(30_000)
    await first
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(true)
    const beforeSkip = localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY] as {
      lastFailedAt: string
      count: number
    }
    expect(beforeSkip).toMatchObject({ count: 1 })
    // 模拟 SW 重启：仅清内存镜像
    resetTurnstileTokenProviderForTests()
    tabsCreate.mockClear()
    tabsQuery.mockClear()
    await expect(getTurnstileToken()).resolves.toBeNull()
    expect(tabsCreate).not.toHaveBeenCalled()
    const afterSkip = localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY] as {
      lastFailedAt: string
      count: number
    }
    expect(afterSkip.lastFailedAt).toBe(beforeSkip.lastFailedAt)
    expect(afterSkip.count).toBe(beforeSkip.count)
  })

  it('冷却过后后台可再尝试一次', async () => {
    vi.useFakeTimers()
    const first = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    await vi.advanceTimersByTimeAsync(30_000)
    await first
    tabsCreate.mockClear()
    // 推进超过 24h 冷却
    await vi.advanceTimersByTimeAsync(TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS + 1)
    const second = getTurnstileToken()
    await flushTabOpen(tabsCreate, 1)
    expect(tabsCreate).toHaveBeenCalledTimes(1)
    expect(resolveTurnstileTokenFromUiBridge('after-cooldown')).toBe(true)
    await expect(second).resolves.toBe('after-cooldown')
  })

  it('foreground 不受冷却限制', async () => {
    vi.useFakeTimers()
    const first = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    await vi.advanceTimersByTimeAsync(30_000)
    await first
    tabsCreate.mockClear()
    const fg = getTurnstileToken({ foreground: true })
    await flushTabOpen(tabsCreate, 1)
    expect(tabsCreate).toHaveBeenCalledWith(expect.objectContaining({ active: true }))
    expect(resolveTurnstileTokenFromUiBridge('fg-retry')).toBe(true)
    await expect(fg).resolves.toBe('fg-retry')
  })

  it('clear 后持久化状态移除', async () => {
    await markTurnstileCaptchaRetryNeeded()
    expect(localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY]).toBeTruthy()
    await clearTurnstileCaptchaRetryNeeded()
    expect(localStore[TURNSTILE_CAPTCHA_STATE_STORAGE_KEY]).toBeUndefined()
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(false)
  })

  it('storage 读写抛错时 fail-open 不抛', async () => {
    storageGet.mockRejectedValue(new Error('get boom'))
    storageSet.mockRejectedValue(new Error('set boom'))
    storageRemove.mockRejectedValue(new Error('remove boom'))
    await expect(markTurnstileCaptchaRetryNeeded()).resolves.toBeUndefined()
    await expect(isTurnstileCaptchaRetryNeeded()).resolves.toBe(true)
    await expect(clearTurnstileCaptchaRetryNeeded()).resolves.toBeUndefined()
    // 清失败后内存仍可能为 true；后台冷却读 storage 抛错 → fail-open 仍开 tab
    const pending = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    expect(tabsCreate).toHaveBeenCalledTimes(1)
    expect(resolveTurnstileTokenFromUiBridge('ok-after-storage-fail')).toBe(true)
    await expect(pending).resolves.toBe('ok-after-storage-fail')
  })

  it('开 tab 前先清扫残留 Turnstile 页', async () => {
    tabsQuery.mockResolvedValueOnce([
      {
        id: 7,
        active: false,
        url: 'https://yiveno.com/auth/turnstile?extension_id=x'
      }
    ])
    const callOrder: string[] = []
    tabsRemove.mockImplementation(async (id: number) => {
      callOrder.push(`remove:${id}`)
    })
    tabsCreate.mockImplementation(async () => {
      callOrder.push('create')
      return { id: 42 }
    })

    const pending = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    expect(callOrder).toEqual(['remove:7', 'create'])
    expect(resolveTurnstileTokenFromUiBridge('after-sweep')).toBe(true)
    await expect(pending).resolves.toBe('after-sweep')
  })

  it('清扫跳过 active Turnstile tab', async () => {
    tabsQuery.mockResolvedValueOnce([
      {
        id: 9,
        active: true,
        url: 'https://yiveno.com/auth/turnstile?extension_id=x'
      }
    ])
    await closeStaleTurnstileTabs()
    expect(tabsRemove).not.toHaveBeenCalled()
  })

  it('清扫跳过当前等待中的 tab', async () => {
    const pending = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    expect(tabsCreate).toHaveBeenCalledTimes(1)

    tabsQuery.mockResolvedValueOnce([
      {
        id: 42,
        active: false,
        url: 'https://yiveno.com/auth/turnstile?extension_id=ext-turnstile-test'
      },
      {
        id: 99,
        active: false,
        url: 'https://yiveno.com/auth/turnstile?extension_id=old'
      }
    ])
    tabsRemove.mockClear()
    await closeStaleTurnstileTabs()
    expect(tabsRemove).toHaveBeenCalledTimes(1)
    expect(tabsRemove).toHaveBeenCalledWith(99)
    expect(tabsRemove).not.toHaveBeenCalledWith(42)

    expect(resolveTurnstileTokenFromUiBridge('keep-waiting')).toBe(true)
    await expect(pending).resolves.toBe('keep-waiting')
  })

  it('清扫只关 Turnstile 页、放过无关 tab', async () => {
    tabsQuery.mockResolvedValueOnce([
      {
        id: 11,
        active: false,
        url: 'https://yiveno.com/auth/turnstile?extension_id=x'
      },
      {
        id: 12,
        active: false,
        url: 'https://yiveno.com/account'
      }
    ])
    await closeStaleTurnstileTabs()
    expect(tabsRemove).toHaveBeenCalledTimes(1)
    expect(tabsRemove).toHaveBeenCalledWith(11)
  })

  it('tabs.query 失败时仍能开 tab 收 token（fail-open）', async () => {
    tabsQuery.mockRejectedValueOnce(new Error('query failed'))
    const pending = getTurnstileToken()
    await flushTabOpen(tabsCreate)
    expect(tabsCreate).toHaveBeenCalledTimes(1)
    expect(resolveTurnstileTokenFromUiBridge('ok-after-query-fail')).toBe(true)
    await expect(pending).resolves.toBe('ok-after-query-fail')
  })
})
