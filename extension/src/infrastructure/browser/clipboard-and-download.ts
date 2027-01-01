/**
 * 扩展 UI 文本剪贴板与下载（由原 copy-text / download-text-file 机械合并）。
 */

/** 将文本写入系统剪贴板；扩展页面上下文可用。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) {
    return false
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * 触发浏览器下载已备好的 Blob（扩展 UI 用）。
 */
export function downloadBlobFile(input: { filename: string; blob: Blob }): void {
  const url = URL.createObjectURL(input.blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = input.filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/**
 * 触发浏览器下载文本文件（扩展 UI 用）。
 */
export function downloadTextFile(input: {
  filename: string
  content: string
  mimeType?: string
}): void {
  downloadBlobFile({
    filename: input.filename,
    blob: new Blob([input.content], {
      type: input.mimeType ?? 'text/plain;charset=utf-8'
    })
  })
}

/**
 * 触发浏览器下载二进制（如 detail export zip）。
 */
export function downloadBinaryFile(input: {
  filename: string
  bytes: Uint8Array
  mimeType?: string
}): void {
  const copy = new Uint8Array(input.bytes.byteLength)
  copy.set(input.bytes)
  downloadBlobFile({
    filename: input.filename,
    blob: new Blob([copy], {
      type: input.mimeType ?? 'application/octet-stream'
    })
  })
}

/** base64 → Uint8Array（扩展页解码 SW 回传的 zip）。不依赖 Uint8Array.fromBase64。 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}
