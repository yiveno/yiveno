/**
 * R2 PUT x-amz-checksum-sha256（Base64 编码的原始 32 字节摘要）。
 */

/** 小写 hex sha256 → Base64 checksum（与 S3 语义一致）。 */
export function sha256HexToChecksumBase64(sha256Hex: string): string {
  if (!/^[a-f0-9]{64}$/.test(sha256Hex)) {
    throw new Error('sha256 须为 64 位小写 hex')
  }
  const bytes = new Uint8Array(32)
  for (let i = 0; i < 32; i += 1) {
    bytes[i] = Number.parseInt(sha256Hex.slice(i * 2, i * 2 + 2), 16)
  }
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

/** 对字节内容计算 checksum Base64（上传前校验用）。 */
export async function checksumBase64FromBytes(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  let binary = ''
  const view = new Uint8Array(digest)
  for (const byte of view) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}
