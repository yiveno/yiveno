/**
 * SHA-256 → 小写 hex（Web Crypto；SW / 现代浏览器可用）。
 */

/** 字节 → 小写 hex（不依赖 Uint8Array.toHex；CI vitest/Node 可能无该 API）。 */
function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, '0')
  }
  return out
}

/** 对 UTF-8 字符串算 SHA-256 hex。 */
export async function sha256HexOfString(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  return sha256HexOfBytes(data)
}

/** 对字节算 SHA-256 hex。 */
export async function sha256HexOfBytes(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view =
    bytes instanceof Uint8Array
      ? bytes
      : new Uint8Array(bytes instanceof ArrayBuffer ? bytes : bytes)
  // 拷贝到独立 ArrayBuffer，避免 SharedArrayBuffer 类型不兼容
  const copy = new Uint8Array(view.byteLength)
  copy.set(view)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return bytesToHex(new Uint8Array(digest))
}
