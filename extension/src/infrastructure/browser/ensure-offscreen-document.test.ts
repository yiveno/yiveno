/**
 * P1-15③：SW 重启孤儿 Offscreen 时长上限；超时关闭并清标志。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getContexts = vi.fn()
const createDocument = vi.fn()
const closeDocument = vi.fn()
const sessionGet = vi.fn()
const sessionSet = vi.fn()
const sessionRemove = vi.fn()
const getURL = vi.fn((path: string) => `chrome-extension://id/${path}`)

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

vi.stubGlobal('chrome', {
  runtime: { getURL },
  offscreen: {
    createDocument: (...args: unknown[]) => createDocument(...args),
    closeDocument: (...args: unknown[]) => closeDocument(...args)
  },
  storage: {
    session: {
      get: (...args: unknown[]) => sessionGet(...args),
      set: (...args: unknown[]) => sessionSet(...args),
      remove: (...args: unknown[]) => sessionRemove(...args)
    }
  }
})

describe('ensure-offscreen-document 孤儿时长上限', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    vi.resetModules()
    getContexts.mockResolvedValue([])
    createDocument.mockResolvedValue(undefined)
    closeDocument.mockResolvedValue(undefined)
    sessionGet.mockResolvedValue({})
    sessionSet.mockResolvedValue(undefined)
    sessionRemove.mockResolvedValue(undefined)
    vi.stubGlobal('chrome', {
      runtime: {
        getURL,
        getContexts: (...args: unknown[]) => getContexts(...args)
      },
      offscreen: {
        createDocument: (...args: unknown[]) => createDocument(...args),
        closeDocument: (...args: unknown[]) => closeDocument(...args)
      },
      storage: {
        session: {
          get: (...args: unknown[]) => sessionGet(...args),
          set: (...args: unknown[]) => sessionSet(...args),
          remove: (...args: unknown[]) => sessionRemove(...args)
        }
      }
    })
  })

  it('孤儿超时长：closeOrphan 关闭文档并清 openedAt 标志', async () => {
    getContexts.mockResolvedValue([{ contextType: 'OFFSCREEN_DOCUMENT' }])
    sessionGet.mockResolvedValue({
      'yiveno.voiceOffscreenOpenedAt': Date.now() - 120_000
    })

    const { closeOrphanOffscreenDocumentIfStale, VOICE_OFFSCREEN_MAX_LIFETIME_MS } =
      await import('@/infrastructure/browser/ensure-offscreen-document')

    expect(VOICE_OFFSCREEN_MAX_LIFETIME_MS).toBeGreaterThan(0)
    const closed = await closeOrphanOffscreenDocumentIfStale(Date.now())
    expect(closed).toBe(true)
    expect(closeDocument).toHaveBeenCalled()
    expect(sessionRemove).toHaveBeenCalledWith('yiveno.voiceOffscreenOpenedAt')
  })

  it('未超时长：不关闭', async () => {
    getContexts.mockResolvedValue([{ contextType: 'OFFSCREEN_DOCUMENT' }])
    sessionGet.mockResolvedValue({
      'yiveno.voiceOffscreenOpenedAt': Date.now() - 1_000
    })

    const { closeOrphanOffscreenDocumentIfStale } =
      await import('@/infrastructure/browser/ensure-offscreen-document')

    await expect(closeOrphanOffscreenDocumentIfStale(Date.now())).resolves.toBe(false)
    expect(closeDocument).not.toHaveBeenCalled()
  })

  it('ensure 成功写入 openedAt；close 清标志', async () => {
    getContexts.mockResolvedValueOnce([]).mockResolvedValueOnce([])
    createDocument.mockResolvedValue(undefined)

    const { ensureOffscreenDocumentForUserMedia, closeOffscreenDocumentIfPresent } =
      await import('@/infrastructure/browser/ensure-offscreen-document')

    await expect(ensureOffscreenDocumentForUserMedia()).resolves.toBe(true)
    expect(sessionSet).toHaveBeenCalledWith(
      expect.objectContaining({
        'yiveno.voiceOffscreenOpenedAt': expect.any(Number)
      })
    )

    getContexts.mockResolvedValue([{ contextType: 'OFFSCREEN_DOCUMENT' }])
    await closeOffscreenDocumentIfPresent()
    expect(closeDocument).toHaveBeenCalled()
    expect(sessionRemove).toHaveBeenCalledWith('yiveno.voiceOffscreenOpenedAt')
  })
})
