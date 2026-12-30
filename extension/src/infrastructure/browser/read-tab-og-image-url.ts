/**
 * 从已打开标签页读书签预览图 URL。
 * 优先 og/twitter meta；无 meta 时（Reddit 等 SPA）回退主内容大图。
 */

/** 页内自包含：不可引用外部闭包（executeScript 序列化）。 */
function readBookmarkPreviewImageUrlOnPage(): string | null {
  const pickMeta = (selector: string): string | null => {
    const el = document.querySelector(selector)
    if (!el) {
      return null
    }
    const content = el.getAttribute('content')?.trim()
    return content || null
  }
  const fromMeta =
    pickMeta('meta[property="og:image"]') ??
    pickMeta('meta[property="og:image:url"]') ??
    pickMeta('meta[name="twitter:image"]') ??
    pickMeta('meta[name="twitter:image:src"]')
  if (fromMeta) {
    return fromMeta
  }

  // SPA 常无 og meta（Reddit）：取主内容预览图，避开 avatar / community / snoo 地图装饰
  const rejectRe =
    /avatar|snoovatar|communityicon|profileicon|emoji|award|pixel|spacer|badge|sprite|snoo_map|\/cms\//i
  const preferRe = /external-preview\.redd\.it|preview\.redd\.it|pbs\.twimg\.com/i
  const candidates: { src: string; area: number; prefer: boolean; aspectPenalty: number }[] = []
  for (const img of Array.from(document.images)) {
    const src = (img.currentSrc || img.src || '').trim()
    if (!src || src.startsWith('data:') || rejectRe.test(src)) {
      continue
    }
    const w = img.naturalWidth || img.width || 0
    const h = img.naturalHeight || img.height || 0
    if (w > 0 && h > 0 && (w < 120 || h < 80)) {
      continue
    }
    // 书签卡预览近 4:3；极端竖长图（站内装饰）降权
    const aspect = w > 0 && h > 0 ? h / w : 1
    const aspectPenalty = aspect > 2.2 || aspect < 0.35 ? 1 : 0
    candidates.push({
      src,
      area: Math.max(w, 1) * Math.max(h, 1),
      prefer: preferRe.test(src),
      aspectPenalty
    })
  }
  if (candidates.length === 0) {
    return null
  }
  candidates.sort((a, b) => {
    if (a.prefer !== b.prefer) {
      return a.prefer ? -1 : 1
    }
    if (a.aspectPenalty !== b.aspectPenalty) {
      return a.aspectPenalty - b.aspectPenalty
    }
    return b.area - a.area
  })
  return candidates[0]?.src ?? null
}

/**
 * 在匹配 pageUrl 的已开标签上读预览图；无匹配 / 注入失败返回 null。
 */
export async function readOgImageUrlFromOpenTab(pageUrl: string): Promise<string | null> {
  const trimmed = pageUrl.trim()
  if (!trimmed) {
    return null
  }
  let tabs: chrome.tabs.Tab[]
  try {
    tabs = await chrome.tabs.query({})
  } catch {
    return null
  }

  let target: chrome.tabs.Tab | undefined
  try {
    const want = new URL(trimmed)
    target = tabs.find(tab => {
      if (!tab.id || !tab.url) {
        return false
      }
      try {
        const u = new URL(tab.url)
        return u.href === want.href || (u.origin === want.origin && u.pathname === want.pathname)
      } catch {
        return tab.url === trimmed
      }
    })
  } catch {
    target = tabs.find(tab => tab.id != null && tab.url === trimmed)
  }
  if (!target?.id) {
    return null
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: target.id },
      func: readBookmarkPreviewImageUrlOnPage
    })
    const raw = results[0]?.result
    if (typeof raw !== 'string') {
      return null
    }
    const content = raw.trim()
    if (!content) {
      return null
    }
    try {
      return new URL(content, trimmed).toString()
    } catch {
      return null
    }
  } catch {
    return null
  }
}
