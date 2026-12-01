import { afterEach, describe, expect, it, vi } from 'vitest'

const { readMock, writeMock } = vi.hoisted(() => ({
  readMock: vi.fn(),
  writeMock: vi.fn()
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: readMock,
  writeChromeStorageLocal: writeMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

describe('getOrCreateExtensionInstallId', () => {
  afterEach(() => {
    vi.resetModules()
    readMock.mockReset()
    writeMock.mockReset()
  })

  it('并发两次 getOrCreate 返回同一 id（storage 带延迟）', async () => {
    let stored: { installId: string } | null = null
    readMock.mockImplementation(async () => {
      await new Promise<void>(resolve => {
        setTimeout(resolve, 20)
      })
      return stored
    })
    writeMock.mockImplementation(async (_key: string, value: { installId: string }) => {
      await new Promise<void>(resolve => {
        setTimeout(resolve, 20)
      })
      stored = value
    })

    const { getOrCreateExtensionInstallId } = await import('./extension-install-id')
    const [a, b] = await Promise.all([
      getOrCreateExtensionInstallId(),
      getOrCreateExtensionInstallId()
    ])
    expect(a).toBe(b)
    expect(writeMock).toHaveBeenCalledTimes(1)
  })
})
