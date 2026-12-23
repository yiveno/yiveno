/**
 * 远端 media ref 资产 → 本机 refKey / sourceUrl 形态（纯函数）。
 */

import { normalizeMarkdownImageUrl } from '@/core/excerpt-format/extract-markdown-images'
import { sha256HexOfString } from '@/core/excerpt-format/sha256-hex'
import type { UserMediaRefAssetPayload } from '@/infrastructure/messaging/media-sync-api-client'

export async function refKeyFromRemoteMediaAsset(asset: UserMediaRefAssetPayload): Promise<string> {
  const rawUrl = asset.sourceUrl?.trim() || ''
  if (rawUrl) {
    const normalized = normalizeMarkdownImageUrl(rawUrl) || rawUrl
    const urlHash = await sha256HexOfString(normalized)
    return `md${urlHash.slice(0, 16)}`
  }
  return `cl${asset.sha256.slice(0, 16)}`
}

export function sourceUrlFromRemoteMediaAsset(asset: UserMediaRefAssetPayload): string {
  const raw = asset.sourceUrl?.trim() || ''
  if (raw) {
    return normalizeMarkdownImageUrl(raw) || raw
  }
  return `cloud://${asset.sha256.slice(0, 16)}`
}
