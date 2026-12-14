import { afterEach, describe, expect, it, vi } from 'vitest'

const downloadBinaryFileMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/browser/clipboard-and-download', () => ({
  downloadBinaryFile: (...args: unknown[]) => downloadBinaryFileMock(...args)
}))

import {
  acquireSaveFilePickerHandle,
  saveBinaryFile,
  triggerBinaryDownload,
  writeBytesToSaveFileHandle
} from '@/infrastructure/browser/save-binary-file'

describe('saveBinaryFile / acquire / write', () => {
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

  it('acquire 只取 handle 不写字节', async () => {
    const write = vi.fn()
    const handle = {
      createWritable: async () => ({ write, close: async () => undefined })
    }
    vi.stubGlobal('window', {
      showSaveFilePicker: vi.fn(async () => handle)
    })

    const acquired = await acquireSaveFilePickerHandle({ filename: 'a.zip' })
    expect(acquired.kind).toBe('handle')
    expect(write).not.toHaveBeenCalled()

    if (acquired.kind === 'handle') {
      const written = await writeBytesToSaveFileHandle(acquired.handle, new Uint8Array([1, 2]))
      expect(written).toEqual({ kind: 'saved_via_picker' })
      expect(write).toHaveBeenCalled()
    }
  })

  it('写入失败时调用 writable.abort', async () => {
    const abort = vi.fn(async () => undefined)
    const handle = {
      createWritable: async () => ({
        write: async () => {
          throw new Error('disk_full')
        },
        close: async () => undefined,
        abort
      })
    }
    const result = await writeBytesToSaveFileHandle(handle, new Uint8Array([9]))
    expect(result).toEqual({ kind: 'failed', error: 'disk_full' })
    expect(abort).toHaveBeenCalledOnce()
  })

  it('acquire 不可用 → unavailable；triggerBinaryDownload 三态', async () => {
    vi.stubGlobal('window', {})
    const acquired = await acquireSaveFilePickerHandle({ filename: 'a.zip' })
    expect(acquired).toEqual({ kind: 'unavailable' })

    const triggered = triggerBinaryDownload({
      filename: 'a.zip',
      bytes: new Uint8Array([1])
    })
    expect(triggered).toEqual({ kind: 'download_triggered' })
  })
})
