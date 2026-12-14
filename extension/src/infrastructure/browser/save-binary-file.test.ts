import { afterEach, describe, expect, it, vi } from 'vitest'

const downloadBinaryFileMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/browser/clipboard-and-download', () => ({
  downloadBinaryFile: (...args: unknown[]) => downloadBinaryFileMock(...args)
}))

import { saveBinaryFile } from '@/infrastructure/browser/save-binary-file'

describe('saveBinaryFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('picker 可用且写完 → saved_via_picker', async () => {
    const close = vi.fn(async () => undefined)
    const write = vi.fn(async () => undefined)
    const showSaveFilePicker = vi.fn(async () => ({
      createWritable: async () => ({ write, close })
    }))
    vi.stubGlobal('window', { showSaveFilePicker })

    const result = await saveBinaryFile({
      filename: 'a.zip',
      bytes: new Uint8Array([1, 2])
    })
    expect(result).toEqual({ kind: 'saved_via_picker' })
    expect(write).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
    expect(downloadBinaryFileMock).not.toHaveBeenCalled()
  })

  it('用户取消 picker → cancelled', async () => {
    const err = new DOMException('abort', 'AbortError')
    vi.stubGlobal('window', {
      showSaveFilePicker: vi.fn(async () => {
        throw err
      })
    })

    const result = await saveBinaryFile({
      filename: 'a.zip',
      bytes: new Uint8Array([1])
    })
    expect(result).toEqual({ kind: 'cancelled' })
  })

  it('无 picker → 触发下载并返回 download_triggered', async () => {
    vi.stubGlobal('window', {})
    const result = await saveBinaryFile({
      filename: 'a.zip',
      bytes: new Uint8Array([9])
    })
    expect(result).toEqual({ kind: 'download_triggered' })
    expect(downloadBinaryFileMock).toHaveBeenCalled()
  })
})
