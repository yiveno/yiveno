/**
 * warn/error 环形缓冲：FIFO / 截断 / 去重联动 / storage 吞错 / DEV 门控契约。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    store,
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    }
  }
}

describe('warn-error-log-ring', () => {
  const originalChrome = globalThis.chrome
  let chromeMock: ReturnType<typeof createChromeStorageMock>

  beforeEach(async () => {
    chromeMock = createChromeStorageMock()
    globalThis.chrome = chromeMock as unknown as typeof chrome
    const mod = await import('@/infrastructure/logging/warn-error-log-ring')
    await mod.resetWarnErrorLogRingForTests()
  })

  afterEach(() => {
    globalThis.chrome = originalChrome
    vi.restoreAllMocks()
  })

  it('写入 201 条后保留最新 200 条且顺序正确（FIFO）', async () => {
    const {
      WARN_ERROR_LOG_RING_MAX_ENTRIES,
      WARN_ERROR_LOG_RING_STORAGE_KEY,
      appendWarnErrorLogRing,
      flushWarnErrorLogRingWritesForTests,
      readWarnErrorLogRing
    } = await import('@/infrastructure/logging/warn-error-log-ring')

    expect(WARN_ERROR_LOG_RING_MAX_ENTRIES).toBe(200)

    for (let i = 0; i < 201; i += 1) {
      appendWarnErrorLogRing({
        ts: `2026-12-13 00:00:${String(i % 60).padStart(2, '0')}`,
        level: i % 2 === 0 ? 'warn' : 'error',
        scope: 'DevProbe',
        message: `entry-${i}`
      })
    }
    await flushWarnErrorLogRingWritesForTests()

    const entries = await readWarnErrorLogRing()
    expect(entries).toHaveLength(200)
    expect(entries[0]?.message).toBe('entry-1')
    expect(entries[199]?.message).toBe('entry-200')

    const stored = chromeMock.store[WARN_ERROR_LOG_RING_STORAGE_KEY] as {
      entries: Array<{ message: string }>
    }
    expect(stored.entries).toHaveLength(200)
    expect(stored.entries[0]?.message).toBe('entry-1')
    expect(stored.entries[199]?.message).toBe('entry-200')
  })

  it('超 500 字符 message 被截断', async () => {
    const {
      WARN_ERROR_LOG_RING_MAX_MESSAGE_CHARS,
      appendWarnErrorLogRing,
      flushWarnErrorLogRingWritesForTests,
      readWarnErrorLogRing
    } = await import('@/infrastructure/logging/warn-error-log-ring')

    expect(WARN_ERROR_LOG_RING_MAX_MESSAGE_CHARS).toBe(500)
    const long = 'x'.repeat(600)
    appendWarnErrorLogRing({
      ts: '2026-12-13 14:00:00',
      level: 'warn',
      scope: 'DevProbe',
      message: long
    })
    await flushWarnErrorLogRingWritesForTests()

    const entries = await readWarnErrorLogRing()
    expect(entries).toHaveLength(1)
    expect(entries[0]?.message).toHaveLength(500)
    expect(entries[0]?.message).toBe('x'.repeat(500))
  })

  it('storage 抛错时 append 不抛', async () => {
    const { appendWarnErrorLogRing, flushWarnErrorLogRingWritesForTests } =
      await import('@/infrastructure/logging/warn-error-log-ring')

    vi.mocked(chromeMock.storage.local.get).mockRejectedValueOnce(new Error('quota'))
    expect(() => {
      appendWarnErrorLogRing({
        ts: '2026-12-13 14:00:00',
        level: 'error',
        scope: 'DevProbe',
        message: 'should-not-throw'
      })
    }).not.toThrow()
    await expect(flushWarnErrorLogRingWritesForTests()).resolves.toBeUndefined()
  })

  it('无 chrome.storage 时 append 不抛', async () => {
    globalThis.chrome = undefined as unknown as typeof chrome
    const { appendWarnErrorLogRing, flushWarnErrorLogRingWritesForTests } =
      await import('@/infrastructure/logging/warn-error-log-ring')

    expect(() => {
      appendWarnErrorLogRing({
        ts: '2026-12-13 14:00:00',
        level: 'warn',
        scope: 'DevProbe',
        message: 'no-chrome'
      })
    }).not.toThrow()
    await expect(flushWarnErrorLogRingWritesForTests()).resolves.toBeUndefined()
  })

  it('clear 清空缓冲', async () => {
    const {
      appendWarnErrorLogRing,
      clearWarnErrorLogRing,
      flushWarnErrorLogRingWritesForTests,
      readWarnErrorLogRing
    } = await import('@/infrastructure/logging/warn-error-log-ring')

    appendWarnErrorLogRing({
      ts: '2026-12-13 14:00:00',
      level: 'warn',
      scope: 'DevProbe',
      message: 'temp'
    })
    await flushWarnErrorLogRingWritesForTests()
    expect(await readWarnErrorLogRing()).toHaveLength(1)

    await clearWarnErrorLogRing()
    expect(await readWarnErrorLogRing()).toHaveLength(0)
  })
})

describe('logger → warn-error-log-ring 联动', () => {
  const originalChrome = globalThis.chrome
  let chromeMock: ReturnType<typeof createChromeStorageMock>

  beforeEach(async () => {
    chromeMock = createChromeStorageMock()
    globalThis.chrome = chromeMock as unknown as typeof chrome
    const ring = await import('@/infrastructure/logging/warn-error-log-ring')
    await ring.resetWarnErrorLogRingForTests()
    const { resetLogDedupForTests } = await import('@/infrastructure/logging/logger')
    resetLogDedupForTests()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 8, 11, 9, 5, 12))
  })

  afterEach(async () => {
    const { resetLogDedupForTests } = await import('@/infrastructure/logging/logger')
    resetLogDedupForTests()
    vi.useRealTimers()
    globalThis.chrome = originalChrome
    vi.restoreAllMocks()
  })

  it('去重压制行不入缓冲；窗口过期带重复计数的行入缓冲且文本含计数', async () => {
    const { logger } = await import('@/infrastructure/logging/logger')
    const { flushWarnErrorLogRingWritesForTests, readWarnErrorLogRing } =
      await import('@/infrastructure/logging/warn-error-log-ring')

    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const data = { error: { message: 'embed_failed', detail: '上游模型调用失败' } }

    logger.error('Embed', 'Worker embed 请求：失败', data)
    logger.error('Embed', 'Worker embed 请求：失败', data)
    logger.error('Embed', 'Worker embed 请求：失败', data)
    expect(spy).toHaveBeenCalledTimes(1)
    await flushWarnErrorLogRingWritesForTests()

    let entries = await readWarnErrorLogRing()
    expect(entries).toHaveLength(1)
    expect(entries[0]?.message).toBe('Worker embed 请求：失败 — embed_failed（上游模型调用失败）')
    expect(entries[0]?.message).not.toContain('此前 5 分钟内重复')

    vi.setSystemTime(new Date(2026, 8, 11, 9, 10, 13))
    logger.error('Embed', 'Worker embed 请求：失败', data)
    expect(spy).toHaveBeenCalledTimes(2)
    await flushWarnErrorLogRingWritesForTests()

    entries = await readWarnErrorLogRing()
    expect(entries).toHaveLength(2)
    expect(entries[1]?.message).toContain('（此前 5 分钟内重复 ×2）')
    spy.mockRestore()
  })

  it('storage 抛错时 logger 调用不抛', async () => {
    const { logger } = await import('@/infrastructure/logging/logger')
    const { flushWarnErrorLogRingWritesForTests } =
      await import('@/infrastructure/logging/warn-error-log-ring')

    vi.mocked(chromeMock.storage.local.get).mockRejectedValue(new Error('quota'))
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(() => {
      logger.warn('DevProbe', 'storage-fail-smoke')
    }).not.toThrow()
    await expect(flushWarnErrorLogRingWritesForTests()).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('debug/info 永不入缓冲', async () => {
    const { logger } = await import('@/infrastructure/logging/logger')
    const { flushWarnErrorLogRingWritesForTests, readWarnErrorLogRing } =
      await import('@/infrastructure/logging/warn-error-log-ring')

    vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)

    logger.debug('DevProbe', 'debug-should-not-buffer')
    logger.info('DevProbe', 'info-should-not-buffer')
    await flushWarnErrorLogRingWritesForTests()

    expect(await readWarnErrorLogRing()).toHaveLength(0)
  })
})

describe('warn-error-log-ring · 非 DEV 门控契约', () => {
  it('append 入口以 import.meta.env.DEV 守卫（生产零写入；vitest 下 DEV=true 不可翻）', () => {
    const src = readFileSync(resolve(import.meta.dirname, 'warn-error-log-ring.ts'), 'utf8')
    expect(src).toMatch(/if\s*\(\s*!import\.meta\.env\.DEV\s*\)/)
    expect(src).toMatch(/appendWarnErrorLogRing/)
  })
})
