/**
 * aiFeaturesEnabled=false：手动摘录标题补全不调云端。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestMemoryTitleComplete = vi.fn()
const getUserSettings = vi.fn()

vi.mock('@/infrastructure/ai/memory-title-api-client', () => ({
  requestMemoryTitleComplete
}))
vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings
}))
vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: () => undefined,
  flowFail: () => undefined,
  previewText: (s: string) => s
}))
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: () => undefined, info: () => undefined, error: () => undefined }
}))

describe('handleCompleteManualExcerptTitle · aiFeaturesEnabled', () => {
  beforeEach(() => {
    requestMemoryTitleComplete.mockReset()
    getUserSettings.mockReset()
  })

  it('关 AI → 错误响应且零调用', async () => {
    getUserSettings.mockResolvedValue({ aiFeaturesEnabled: false })
    const { handleCompleteManualExcerptTitle } =
      await import('@/background/handlers/memory-handler')
    const res = await handleCompleteManualExcerptTitle({
      text: 'Some excerpt body that needs a title'
    })
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.errorCode).toBe('MEMORY_OPERATION_FAILED')
    }
    expect(requestMemoryTitleComplete).not.toHaveBeenCalled()
  })

  it('开 AI → 仍调云端', async () => {
    getUserSettings.mockResolvedValue({ aiFeaturesEnabled: true })
    requestMemoryTitleComplete.mockResolvedValue({ title: 'Generated Title' })
    const { handleCompleteManualExcerptTitle } =
      await import('@/background/handlers/memory-handler')
    const res = await handleCompleteManualExcerptTitle({
      text: 'Some excerpt body that needs a title'
    })
    expect(res).toEqual({ ok: true, title: 'Generated Title' })
    expect(requestMemoryTitleComplete).toHaveBeenCalledTimes(1)
  })
})
