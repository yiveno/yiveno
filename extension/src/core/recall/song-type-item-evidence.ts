/**
 * 歌曲类型 · 条目侧内容证据（闭集音乐平台 host + URL 路径形态）。
 *
 * 用途：Recall 类型软匹配 / 硬门判断「这条是不是歌曲内容」。
 * **不是** Capture enrichment 的 host→类型写 tag（ADR-005 仍禁）；
 * 书签与摘录（含 auto_extract）同源：只看 URL/domain。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { normalizeRecallText, stripRecallHostWwwPrefix } from '@/core/recall/keyword-filter'

/**
 * 闭集音乐平台 host（去 www 后精确或后缀匹配）。
 * 扩表须同批改产品文档 Normative。
 */
export const SONG_PLATFORM_HOST_SUFFIXES = [
  'music.163.com', // 网易云音乐
  'y.qq.com', // QQ 音乐
  'open.spotify.com', // Spotify
  'spotify.com', // Spotify
  'music.apple.com', // Apple Music
  'soundcloud.com', // SoundCloud
  'bandcamp.com', // Bandcamp
  'music.youtube.com' // YouTube Music
] as const

/** 通用听歌 / 曲目路径形态。 */
const SONG_URL_PATH_MORPHOLOGY =
  /(?:^|\/)song(?:\?|\/|#|$)|\/track(?:s)?(?:\/|$)|\/album(?:\/|$)|[#&?]id=\d+/i

function itemSourceUrlAndDomain(item: MemoryItem): { url: string; domain: string } {
  if (item.type === 'bookmark') {
    return {
      url: item.payload.url ?? '',
      domain: item.payload.domain ?? item.clues.domain ?? ''
    }
  }
  return {
    url: item.payload.sourceUrl ?? '',
    domain: item.payload.domain ?? item.clues.domain ?? ''
  }
}

/** host 是否落在闭集音乐平台。 */
export function hostLooksLikeSongPlatform(host: string): boolean {
  const bare = stripRecallHostWwwPrefix(normalizeRecallText(host.split('/')[0] ?? ''))
  if (!bare) {
    return false
  }
  return SONG_PLATFORM_HOST_SUFFIXES.some(suffix => bare === suffix || bare.endsWith(`.${suffix}`))
}

/** URL 路径是否呈曲目形态。 */
export function urlPathLooksLikeSongMedia(url: string): boolean {
  const normalized = normalizeRecallText(url.trim())
  if (!normalized) {
    return false
  }
  try {
    const parsed = new URL(normalized.startsWith('http') ? normalized : `https://${normalized}`)
    const pathAndQuery = `${parsed.pathname}${parsed.search}${parsed.hash}`
    return SONG_URL_PATH_MORPHOLOGY.test(pathAndQuery) || SONG_URL_PATH_MORPHOLOGY.test(normalized)
  } catch {
    return SONG_URL_PATH_MORPHOLOGY.test(normalized)
  }
}

/**
 * 条目是否有音乐平台 / 曲目 URL 形态的内容类型证据。
 * 书签与摘录同源：只看 URL/domain，不看 MemoryItem.type。
 */
export function itemHasSongPlatformOrUrlEvidence(item: MemoryItem): boolean {
  const { url, domain } = itemSourceUrlAndDomain(item)
  if (domain && hostLooksLikeSongPlatform(domain)) {
    return true
  }
  if (!url) {
    return false
  }
  try {
    const parsed = new URL(url)
    if (hostLooksLikeSongPlatform(parsed.hostname)) {
      return true
    }
  } catch {
    if (hostLooksLikeSongPlatform(url)) {
      return true
    }
  }
  return urlPathLooksLikeSongMedia(url)
}
