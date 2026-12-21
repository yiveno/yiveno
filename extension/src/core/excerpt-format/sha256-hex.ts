/**
 * SHA-256 → 小写 hex（Web Crypto；SW / 现代浏览器可用）。
 */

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
  return new Uint8Array(digest).toHex()
}
