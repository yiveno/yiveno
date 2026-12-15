/**
 * SW 生命周期内：当前 owner 的 Memory URL → 标题 Map。
 * 供 RESOLVE_CLUE_URL_DISPLAY 短路；换号 / 退出须清空。
 */

let vaultTitleCache: Map<string, string> | null = null
let vaultTitleCacheOwnerId: string | null = null

/** 读缓存；owner 不一致则 miss。 */
export function getClueUrlVaultTitleCache(ownerId: string): Map<string, string> | null {
  if (vaultTitleCache && vaultTitleCacheOwnerId === ownerId) {
    return vaultTitleCache
  }
  return null
}

/** 写入当前 owner 的标题 Map。 */
export function setClueUrlVaultTitleCache(ownerId: string, map: Map<string, string>): void {
  vaultTitleCache = map
  vaultTitleCacheOwnerId = ownerId
}

/** 清空库标题缓存（账号级注册表 / 测试）。 */
export function clearClueUrlVaultTitleCache(): void {
  vaultTitleCache = null
  vaultTitleCacheOwnerId = null
}
