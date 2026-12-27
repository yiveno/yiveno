/**
 * 导出信封校验示意（非安全哈希）：infrastructure / UI 仪式标签共用。
 * 放 core，避免 infrastructure → ui 逆依赖。
 */

/** FNV-1a 32 → 8 位 hex。 */
export function shortChecksumHex(bytes: Uint8Array): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i]!
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** UTF-8 字节视图（体积 / checksum 同源）。 */
export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}
