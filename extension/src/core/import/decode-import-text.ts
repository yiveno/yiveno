/** 剥 UTF-8 BOM。 */
function stripUtf8Bom(bytes: Uint8Array): Uint8Array {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return bytes.subarray(3)
  }
  return bytes
}

/**
 * 导入文本解码：UTF-8 严格失败则回退 GB18030。
 */
export function decodeImportText(bytes: Uint8Array): string {
  const payload = stripUtf8Bom(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(payload)
  } catch {
    return new TextDecoder('gb18030').decode(payload)
  }
}
