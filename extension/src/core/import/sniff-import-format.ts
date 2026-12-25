/** 按内容嗅探，扩展名仅作辅助标签。 */
export type SniffedFormat = 'zip' | 'json' | 'html' | 'csv' | 'markdown' | 'plain_text' | 'binary'

export function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  )
}

function ratioNonText(bytes: Uint8Array): number {
  if (bytes.length === 0) {
    return 0
  }
  let bad = 0
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192))
  for (const b of sample) {
    if (b === 0) {
      bad += 1
    }
  }
  return bad / sample.length
}

export function looksBinary(bytes: Uint8Array): boolean {
  if (ratioNonText(bytes) > 0.05) {
    return true
  }
  return false
}

export function sniffImportFormat(
  bytes: Uint8Array,
  fileName: string,
  textSample: string
): SniffedFormat {
  if (isZipMagic(bytes)) {
    return 'zip'
  }
  if (looksBinary(bytes)) {
    return 'binary'
  }
  const trimmed = textSample.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // 继续嗅探
    }
  }
  const lowerHtml = trimmed.slice(0, 512).toLowerCase()
  if (
    lowerHtml.includes('<!doctype html') ||
    lowerHtml.includes('<html') ||
    /netscape-bookmark-file/i.test(trimmed.slice(0, 2048))
  ) {
    return 'html'
  }
  if (/\.(md|markdown)$/i.test(fileName)) {
    return 'markdown'
  }
  if (trimmed.includes('---\n') || trimmed.startsWith('---\r\n')) {
    return 'markdown'
  }
  if (/\.(csv|tsv)$/i.test(fileName) || looksLikeCsv(trimmed)) {
    return 'csv'
  }
  if (/\.json$/i.test(fileName)) {
    return 'json'
  }
  return 'plain_text'
}

function looksLikeCsv(text: string): boolean {
  const line = text.split(/\r?\n/).find(l => l.trim().length > 0)
  if (!line) {
    return false
  }
  const commas = (line.match(/,/g) ?? []).length
  const tabs = (line.match(/\t/g) ?? []).length
  const semis = (line.match(/;/g) ?? []).length
  return commas >= 2 || tabs >= 2 || semis >= 2
}
