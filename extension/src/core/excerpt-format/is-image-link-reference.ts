/**
 * 普通 Markdown 链接是否应按「图片引用」处理（纯函数 · 零平台依赖）。
 * 闭集 URL 启发式 + 独立成段 / 段内仅链接+来源 上下文；不改 selectedText。
 */

/** 可抓存图片路径扩展名（小写、无点）；svg 刻意不在列，永不抓存。 */
export const FETCHABLE_IMAGE_PATH_EXTENSIONS = [
  'jpg', // JPEG
  'jpeg', // JPEG 长扩展名
  'png', // PNG
  'gif', // GIF
  'webp', // WebP
  'avif' // AVIF
] as const

const FETCHABLE_EXT_SET = new Set<string>(FETCHABLE_IMAGE_PATH_EXTENSIONS)

/** 链接作图片引用时的上下文（由调用方按段落结构填）。 */
export type ImageLinkReferenceContext = {
  /**
   * 链接独立成段，或段内有效内容仅为该链接 + 可选来源链接。
   * 句中夹链必须为 false，避免普通网页链误判为图。
   */
  isStandaloneOrLinkWithSourceOnly: boolean
}

/**
 * 从 pathname 取末段扩展名（小写、无点）；无则 null。
 * 忽略尾部斜杠；不解析 query/hash（调用方应先拆 URL）。
 */
export function imagePathExtension(pathname: string): string | null {
  const trimmed = pathname.trim()
  if (!trimmed || trimmed === '/') {
    return null
  }
  const lastSeg = trimmed.split('/').pop() ?? ''
  const base = lastSeg.replace(/\/+$/, '')
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot >= base.length - 1) {
    return null
  }
  return base.slice(dot + 1).toLowerCase()
}

/**
 * 地址是否像可抓存图片（闭集）：
 * - 路径扩展名为 jpg/jpeg/png/gif/webp/avif；或
 * - 主机名以 `images.` 开头；或
 * - query 含 `purpose=inline`
 * `.svg` 及无法解析的地址 → false（永不抓存）。
 */
export function isImageLinkUrl(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) {
    return false
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false
  }

  const ext = imagePathExtension(parsed.pathname)
  if (ext === 'svg') {
    return false
  }
  if (ext && FETCHABLE_EXT_SET.has(ext)) {
    return true
  }

  const host = parsed.hostname.toLowerCase()
  if (host.startsWith('images.')) {
    return true
  }

  // purpose=inline（大小写不敏感；含重复 key 任一命中即可）
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key.toLowerCase() === 'purpose' && value.toLowerCase() === 'inline') {
      return true
    }
  }
  return false
}

/**
 * 普通链接是否按图片引用处理：URL 启发式 ∧ 独立成段（或段内仅链+来源）。
 */
export function isImageLinkReference(url: string, context: ImageLinkReferenceContext): boolean {
  if (!context.isStandaloneOrLinkWithSourceOnly) {
    return false
  }
  return isImageLinkUrl(url)
}
