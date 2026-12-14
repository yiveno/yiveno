/**
 * 二进制保存：优先 File System Access API；不可用时回退触发下载。
 * 退出保全 zip：须在 user activation 内先取 handle，再组装字节写入。
 */

import { downloadBinaryFile } from '@/infrastructure/browser/clipboard-and-download'

export type SaveBinaryFileResult =
  | { kind: 'saved_via_picker' } // showSaveFilePicker 写完
  | { kind: 'download_triggered' } // 无 picker：已触发下载，须 UI 二次确认
  | { kind: 'cancelled' } // 用户取消选位置
  | { kind: 'failed'; error: string } // 写入失败

export type SaveFilePickerHandle = {
  createWritable: () => Promise<{
    write: (data: BufferSource | Blob) => Promise<void>
    close: () => Promise<void>
    /** 写入失败时尽力中止，避免留下半截文件 */
    abort: () => Promise<void>
  }>
}

/** 取 handle 阶段结果（尚未写入字节）。 */
export type AcquireSaveFilePickerResult =
  | { kind: 'handle'; handle: SaveFilePickerHandle; mimeType: string }
  | { kind: 'unavailable' } // 无 showSaveFilePicker
  | { kind: 'cancelled' }
  | { kind: 'failed'; error: string }

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    types?: Array<{
      description?: string
      accept: Record<string, string[]>
    }>
  }) => Promise<SaveFilePickerHandle>
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

/**
 * 在用户手势同步前缀内调用：只取保存 handle，不写字节。
 * 不可用 → unavailable（调用方组装后再走下载回退）。
 */
export async function acquireSaveFilePickerHandle(input: {
  filename: string
  mimeType?: string
}): Promise<AcquireSaveFilePickerResult> {
  const mimeType = input.mimeType ?? 'application/zip'
  const win = window as WindowWithSavePicker
  if (typeof win.showSaveFilePicker !== 'function') {
    return { kind: 'unavailable' }
  }
  try {
    const handle = await win.showSaveFilePicker({
      suggestedName: input.filename,
      types: [
        {
          description: 'ZIP',
          accept: { [mimeType]: ['.zip'] }
        }
      ]
    })
    return { kind: 'handle', handle, mimeType }
  } catch (error) {
    if (isAbortError(error)) {
      return { kind: 'cancelled' }
    }
    return {
      kind: 'failed',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** 向已取得的 handle 写入字节并关闭。 */
export async function writeBytesToSaveFileHandle(
  handle: SaveFilePickerHandle,
  bytes: Uint8Array
): Promise<SaveBinaryFileResult> {
  let writable: Awaited<ReturnType<SaveFilePickerHandle['createWritable']>> | null = null
  try {
    writable = await handle.createWritable()
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    await writable.write(copy)
    await writable.close()
    writable = null
    return { kind: 'saved_via_picker' }
  } catch (error) {
    if (writable != null) {
      try {
        await writable.abort()
      } catch {
        // 写入失败后 abort 尽力而为
      }
    }
    if (isAbortError(error)) {
      return { kind: 'cancelled' }
    }
    return {
      kind: 'failed',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** 无 picker 时触发浏览器下载（须 UI 二次确认已保存）。 */
export function triggerBinaryDownload(input: {
  filename: string
  bytes: Uint8Array
  mimeType?: string
}): SaveBinaryFileResult {
  try {
    downloadBinaryFile({
      filename: input.filename,
      bytes: input.bytes,
      mimeType: input.mimeType ?? 'application/zip'
    })
    return { kind: 'download_triggered' }
  } catch (error) {
    return {
      kind: 'failed',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/**
 * 一次性保存（测试 / 小文件兼容）：有 picker 则取 handle 并写入；否则下载。
 * 大库路径请用 acquire → 组装 → write / triggerDownload，以免吃掉 user activation。
 */
export async function saveBinaryFile(input: {
  filename: string
  bytes: Uint8Array
  mimeType?: string
}): Promise<SaveBinaryFileResult> {
  const acquired = await acquireSaveFilePickerHandle({
    filename: input.filename,
    ...(input.mimeType !== undefined ? { mimeType: input.mimeType } : {})
  })
  if (acquired.kind === 'cancelled') {
    return { kind: 'cancelled' }
  }
  if (acquired.kind === 'failed') {
    return { kind: 'failed', error: acquired.error }
  }
  if (acquired.kind === 'unavailable') {
    return triggerBinaryDownload(input)
  }
  return writeBytesToSaveFileHandle(acquired.handle, input.bytes)
}
