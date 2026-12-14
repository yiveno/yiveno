/**
 * 二进制保存：优先 File System Access API；不可用时回退触发下载。
 * 退出保全 zip 用：选位置并写完才算保存成功；用户取消不算成功。
 */

import { downloadBinaryFile } from '@/infrastructure/browser/clipboard-and-download'

export type SaveBinaryFileResult =
  | { kind: 'saved_via_picker' } // showSaveFilePicker 写完
  | { kind: 'download_triggered' } // 无 picker：已触发下载，须 UI 二次确认
  | { kind: 'cancelled' } // 用户取消选位置
  | { kind: 'failed'; error: string } // 写入失败

type SaveFilePickerHandle = {
  createWritable: () => Promise<{
    write: (data: BufferSource | Blob) => Promise<void>
    close: () => Promise<void>
  }>
}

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
 * 保存二进制文件。
 * picker 可用 → 用户选位置并写入；取消返回 cancelled。
 * picker 不可用 → 触发下载并返回 download_triggered（调用方须等用户确认已保存）。
 */
export async function saveBinaryFile(input: {
  filename: string
  bytes: Uint8Array
  mimeType?: string
}): Promise<SaveBinaryFileResult> {
  const mimeType = input.mimeType ?? 'application/zip'
  const win = window as WindowWithSavePicker
  if (typeof win.showSaveFilePicker === 'function') {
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
      const writable = await handle.createWritable()
      // 拷贝一份再写，避免 SharedArrayBuffer / 视图偏移问题
      const copy = new Uint8Array(input.bytes.byteLength)
      copy.set(input.bytes)
      await writable.write(copy)
      await writable.close()
      return { kind: 'saved_via_picker' }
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

  try {
    downloadBinaryFile({
      filename: input.filename,
      bytes: input.bytes,
      mimeType
    })
    return { kind: 'download_triggered' }
  } catch (error) {
    return {
      kind: 'failed',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
