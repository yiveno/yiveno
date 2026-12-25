/**
 * 图片魔数嗅探：不信 Content-Type；拒绝 SVG / HTML / 文本。
 */

export type SniffedImageKind = 'jpeg' | 'png' | 'webp' | 'gif' | 'avif'

export type ImageMagicSniffResult =
  { ok: true; kind: SniffedImageKind; mimeType: string } | { ok: false; reason: 'unsupported_type' }

function startsWithBytes(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) {
    return false
  }
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) {
      return false
    }
  }
  return true
}

function looksLikeSvgOrXml(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 256)).trimStart()
  const lower = head.toLowerCase()
  return (
    lower.startsWith('<?xml') ||
    lower.startsWith('<svg') ||
    lower.includes('<svg') ||
    lower.startsWith('<!doctype svg')
  )
}

function looksLikeHtmlOrText(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 256)).trimStart()
  const lower = head.toLowerCase()
  if (
    lower.startsWith('<!doctype html') ||
    lower.startsWith('<html') ||
    lower.startsWith('<head') ||
    lower.startsWith('<body') ||
    lower.startsWith('<script') ||
    lower.startsWith('<title')
  ) {
    return true
  }
  // 纯文本启发式：前 64 字节几乎全可打印且无魔数
  let printable = 0
  const n = Math.min(64, bytes.length)
  for (let i = 0; i < n; i += 1) {
    const b = bytes[i] ?? 0
    if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126)) {
      printable += 1
    }
  }
  return n > 0 && printable / n > 0.95 && !startsWithBytes(bytes, [0xff, 0xd8, 0xff])
}

/** 嗅探字节是否为支持的光栅图；SVG/HTML/文本一律拒绝。 */
export function sniffImageMagic(bytes: ArrayBuffer | Uint8Array): ImageMagicSniffResult {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (view.length < 12) {
    return { ok: false, reason: 'unsupported_type' }
  }
  if (looksLikeSvgOrXml(view) || looksLikeHtmlOrText(view)) {
    return { ok: false, reason: 'unsupported_type' }
  }

  // JPEG
  if (startsWithBytes(view, [0xff, 0xd8, 0xff])) {
    return { ok: true, kind: 'jpeg', mimeType: 'image/jpeg' }
  }
  // PNG
  if (startsWithBytes(view, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { ok: true, kind: 'png', mimeType: 'image/png' }
  }
  // GIF87a / GIF89a
  if (
    startsWithBytes(view, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    startsWithBytes(view, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return { ok: true, kind: 'gif', mimeType: 'image/gif' }
  }
  // RIFF....WEBP
  if (
    startsWithBytes(view, [0x52, 0x49, 0x46, 0x46]) &&
    view[8] === 0x57 &&
    view[9] === 0x45 &&
    view[10] === 0x42 &&
    view[11] === 0x50
  ) {
    return { ok: true, kind: 'webp', mimeType: 'image/webp' }
  }
  // AVIF：ftyp major=avif/avis 直接认；mif1/miaf 须 compatible brands 含 avif/avis（扫前 256 字节，避免误杀）
  if (view[4] === 0x66 && view[5] === 0x74 && view[6] === 0x79 && view[7] === 0x70) {
    const brand = new TextDecoder('ascii').decode(view.slice(8, 12))
    if (brand === 'avif' || brand === 'avis') {
      return { ok: true, kind: 'avif', mimeType: 'image/avif' }
    }
    if (brand === 'mif1' || brand === 'miaf') {
      const head = new TextDecoder('ascii', { fatal: false }).decode(
        view.slice(0, Math.min(256, view.length))
      )
      if (head.includes('avif') || head.includes('avis')) {
        return { ok: true, kind: 'avif', mimeType: 'image/avif' }
      }
    }
  }

  return { ok: false, reason: 'unsupported_type' }
}
