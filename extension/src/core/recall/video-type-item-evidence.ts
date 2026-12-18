/**
 * 视频类型 · 条目侧内容证据（闭集平台 host + URL 路径形态）。
 *
 * 用途：Recall 类型软匹配 / 硬门判断「这条是不是视频内容」。
 * **不是** Capture enrichment 的 host→类型写 tag（ADR-005 仍禁）；
 * **不是** 按保存形态（书签 vs 摘录）整类排除。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { normalizeRecallText, stripRecallHostWwwPrefix } from '@/core/recall/keyword-filter'

/**
 * 闭集视频平台 host（去 www 后精确或后缀匹配）。
 * 产品文档「视频站（YouTube / Bilibili 等）」形式证据；扩表须同批改 Normative。
 */
export const VIDEO_PLATFORM_HOST_SUFFIXES = [
  'youtube.com', // YouTube
  'youtu.be', // YouTube 短链
  'bilibili.com', // 哔哩哔哩
  'b23.tv', // B 站短链
  'iqiyi.com', // 爱奇艺
  'youku.com', // 优酷
  'v.qq.com', // 腾讯视频
  'vimeo.com', // Vimeo
  'netflix.com', // Netflix
  'twitch.tv', // Twitch
  'tiktok.com', // TikTok
  'douyin.com' // 抖音
] as const

/**
 * 通用看视频路径形态（不绑站点名）：/watch、/video(s)/、/embed/、youtu.be/。
 * 与平台 host 表互补；单独命中亦算视频内容证据。
 */
const VIDEO_URL_PATH_MORPHOLOGY =
  /(?:^|\/)watch(?:\?|\/|$)|\/videos?(?:\/|$)|\/embed(?:\/|$)|(?:^|\.)youtu\.be(?:\/|$)/i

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

/** host 是否落在闭集视频平台（去 www；支持子域）。 */
export function hostLooksLikeVideoPlatform(host: string): boolean {
  const bare = stripRecallHostWwwPrefix(normalizeRecallText(host.split('/')[0] ?? ''))
  if (!bare) {
    return false
  }
  return VIDEO_PLATFORM_HOST_SUFFIXES.some(suffix => bare === suffix || bare.endsWith(`.${suffix}`))
}

/** URL 路径是否呈视频媒体形态。 */
export function urlPathLooksLikeVideoMedia(url: string): boolean {
  const normalized = normalizeRecallText(url.trim())
  if (!normalized) {
    return false
  }
  try {
    const parsed = new URL(normalized.startsWith('http') ? normalized : `https://${normalized}`)
    const pathAndQuery = `${parsed.pathname}${parsed.search}`
    return (
      VIDEO_URL_PATH_MORPHOLOGY.test(pathAndQuery) || VIDEO_URL_PATH_MORPHOLOGY.test(normalized)
    )
  } catch {
    return VIDEO_URL_PATH_MORPHOLOGY.test(normalized)
  }
}

/**
 * 条目是否有视频平台 / URL 形态的内容类型证据。
 * 书签与摘录同源：只看 URL/domain，不看 MemoryItem.type。
 */
export function itemHasVideoPlatformOrUrlEvidence(item: MemoryItem): boolean {
  const { url, domain } = itemSourceUrlAndDomain(item)
  if (domain && hostLooksLikeVideoPlatform(domain)) {
    return true
  }
  if (!url) {
    return false
  }
  try {
    const parsed = new URL(url)
    if (hostLooksLikeVideoPlatform(parsed.hostname)) {
      return true
    }
  } catch {
    // 非绝对 URL：仍试路径形态 / 裸 host
    if (hostLooksLikeVideoPlatform(url)) {
      return true
    }
  }
  return urlPathLooksLikeVideoMedia(url)
}
