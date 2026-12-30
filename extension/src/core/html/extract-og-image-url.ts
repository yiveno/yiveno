/**
 * 从页面 HTML 弱信号提取 og:image（非资产真相；仅入库元数据线索）。
 */

const OG_IMAGE_PROP = 'og:image'

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
}

export function extractMetaPropertyFromHtml(html: string, prop: string): string | undefined {
  const re = new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i')
  const m = html.match(re)
  if (m?.[1]) {
    return decodeHtmlEntities(m[1].trim())
  }
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, 'i')
  const m2 = html.match(re2)
  return m2?.[1] ? decodeHtmlEntities(m2[1].trim()) : undefined
}

export function extractMetaNameFromHtml(html: string, name: string): string | undefined {
  const re = new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, 'i')
  const m = html.match(re)
  if (m?.[1]) {
    return decodeHtmlEntities(m[1].trim())
  }
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${name}["']`, 'i')
  const m2 = html.match(re2)
  return m2?.[1] ? decodeHtmlEntities(m2[1].trim()) : undefined
}

/** 解析 og:image 为绝对 URL；失败返回 null。 */
export function resolveOgImageUrlFromHtml(html: string, pageUrl: string): string | null {
  const raw =
    extractMetaPropertyFromHtml(html, OG_IMAGE_PROP) ??
    extractMetaPropertyFromHtml(html, 'og:image:url') ??
    extractMetaNameFromHtml(html, 'twitter:image') ??
    extractMetaNameFromHtml(html, 'twitter:image:src')
  if (!raw) {
    return null
  }
  try {
    return new URL(raw, pageUrl).toString()
  } catch {
    return null
  }
}

/** 粗判「疑似站点 logo 充数」（仅覆盖率探针用）。 */
export function ogImageUrlLooksLikeLogoSurrogate(imageUrl: string): boolean {
  const lower = imageUrl.toLowerCase()
  if (/(^|[/_.-])(logo|site-icon|brand-mark)([/_.-]|$)/i.test(lower)) {
    return true
  }
  if (/favicon|apple-touch-icon|sprite/i.test(lower)) {
    return true
  }
  try {
    const u = new URL(imageUrl)
    if (
      u.pathname === '/' ||
      u.pathname.endsWith('/logo.png') ||
      u.pathname.endsWith('/logo.svg')
    ) {
      return true
    }
  } catch {
    return false
  }
  return false
}
