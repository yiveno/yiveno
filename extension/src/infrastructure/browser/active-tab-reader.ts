/** 是否为安装引导演示页（允许保存演示摘录）。 */
export function isGettingStartedPageUrl(url: string): boolean {
  const parsed = URL.parse(url)
  if (!parsed) {
    return false
  }
  return (
    parsed.protocol === 'chrome-extension:' && parsed.pathname.endsWith('/getting-started.html')
  )
}

/** 判断 URL 是否可保存为 MemoryItem。 */
export function isSavablePageUrl(url: string): boolean {
  const parsed = URL.parse(url)
  if (!parsed) {
    return false
  }
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
    return true
  }
  return isGettingStartedPageUrl(url)
}

/**
 * 是否适合「打开原文」：仅公网 http(s)。
 * Getting Started 等 chrome-extension 出处可保存，但再开扩展页无意义，UI 应隐藏按钮。
 */
export function isOpenableExternalSourceUrl(url: string): boolean {
  const parsed = URL.parse(url)
  if (!parsed) {
    return false
  }
  return parsed.protocol === 'http:' || parsed.protocol === 'https:'
}
